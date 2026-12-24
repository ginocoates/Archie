import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rename, realpath, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DesktopSession, AUTOSAVE_DELAY_MS } from "../src/session";
import { inspect, publish, readBound, UncertainSave, type SaveRequest } from "../src/files";
import { recordPublicationEvidence } from "./publication-evidence";
import { createLibraryStore, type LibraryStore } from "../src/library";
import { newModel, type Intent } from "@archie/model/context";
import { encodeModel, decodeModel } from "@archie/model/portable";
const add = (id: string): Intent => ({
  type: "addElement",
  diagramId: "context",
  element: { id, name: id, kind: "person", responsibility: "Submits requests" },
  position: { x: 125, y: 275 },
  focal: false,
});
function barrier() {
  let release!: () => void;
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { until, release };
}
// Controllable timer: every test gets one so no existing case can arm a real
// 1 s autosave timer (plan R3, Task 2).
function fakeTimer() {
  const armed: { ms: number; fn: () => void; cancelled: boolean }[] = [];
  return {
    armed,
    pending: () => armed.filter((t) => !t.cancelled),
    after(ms: number, fn: () => void) {
      const entry: { ms: number; fn: () => void; cancelled: boolean } = {
        ms,
        cancelled: false,
        // A fired timer is spent, exactly like the real setTimeout one, so
        // pending() never reports a stale fire as awaiting.
        fn: () => {
          entry.cancelled = true;
          fn();
        },
      };
      armed.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
  };
}
async function setup(
  extra: {
    library?: Pick<LibraryStore, "remember">;
    watchBound?: ConstructorParameters<typeof DesktopSession>[0]["watchBound"];
    discardForReload?: () => Promise<boolean>;
    updated?: ConstructorParameters<typeof DesktopSession>[0]["updated"];
  } = {},
) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "archie-session-"))),
    target = join(folder, "試験 A.yaml"),
    b = join(folder, "B.yaml"),
    c = join(folder, "C.yaml");
  await writeFile(b, encodeModel(newModel("B")));
  await writeFile(c, encodeModel(newModel("C")));
  const settings = {
    choose: async (): Promise<string | null> => target,
    open: async (): Promise<string | null> => null,
    decision: async (): Promise<"save" | "discard" | "return"> => "return",
    write: publish,
    read: readBound,
  };
  const clock = fakeTimer();
  const s = new DesktopSession({
    locks: join(folder, "locks"),
    chooseOpen: () => settings.open(),
    chooseSave: () => settings.choose(),
    decision: () => settings.decision(),
    write: (r) => settings.write(r),
    read: (p) => settings.read(p),
    timer: clock,
    library: extra.library,
    watchBound: extra.watchBound,
    discardForReload: extra.discardForReload,
    updated: extra.updated ?? (() => {}),
  });
  await s.create("A");
  return { s, folder, b, c, target, settings, clock };
}
async function until(check: () => boolean | Promise<boolean>, message = "condition never reached") {
  for (let i = 0; i < 500; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(message);
}
// An UncertainSave whose stage never existed drives resolvePending into the
// unresolved branch, which is the state the autosave guards must respect.
function unresolvedWrite(target: string, folder: string): (r: SaveRequest) => Promise<never> {
  return async (r) => {
    const stage = join(folder, "missing-stage.yaml");
    throw new UncertainSave(
      target,
      folder,
      { identity: "absent", digest: "absent" },
      r.baseline,
      stage,
      stage,
    );
  };
}
test("cancel, close-save cancel, return and retry preserve exact edits", async () => {
  const { s, target, settings } = await setup();
  s.edit(s.read(), add("one"));
  settings.choose = async () => null;
  assert.equal(await s.save(), false);
  settings.decision = async () => "save";
  assert.equal(await s.close(() => assert.fail("The drawing must stay open")), false);
  assert.equal(s.read().path, null);
  assert.equal(s.read().model!.elements[0].id, "one");
  s.edit(s.read(), add("two"));
  settings.choose = async () => target;
  assert.ok(await s.save());
  assert.equal(s.read().dirty, false);
  assert.equal(decodeModel(await readFile(target)).elements.length, 2);
});
test("newer edit survives a delayed verified save and stale renderer stamp is refused", async () => {
  const { s, target, settings } = await setup();
  const paused = barrier(),
    resume = barrier();
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed") {
          paused.release();
          await resume.until;
        }
      },
    });
  const n = s.read();
  const receipt = s.save();
  await paused.until;
  s.edit(n, add("one"));
  assert.throws(() => s.edit(n, add("old")));
  assert.equal(await s.save(), false);
  resume.release();
  assert.ok(await receipt);
  assert.equal(s.read().dirty, true);
  assert.equal(decodeModel(await readFile(target)).elements.length, 0);
  assert.ok(await s.save());
  assert.equal(decodeModel(await readFile(target)).elements[0].id, "one");
});
for (const side of ["before", "installed"] as const)
  test("switch fences an active publication " + side, async () => {
    const { s, target, settings, b } = await setup(),
      paused = barrier(),
      resume = barrier();
    settings.write = (r) =>
      publish({
        ...r,
        checkpoint: async (p) => {
          if (p === side) {
            paused.release();
            await resume.until;
          }
        },
      });
    settings.decision = async () => "discard";
    const original = s.read(),
      receipt = s.save();
    await paused.until;
    const sw = s.create("Replacement");
    assert.equal(s.read().switching, true);
    assert.throws(() => s.edit(original, add("late")));
    resume.release();
    assert.equal(await receipt, side === "installed");
    assert.ok(await sw);
    assert.equal(s.read().model!.name, "Replacement");
    assert.notEqual(s.read().session, original.session);
    assert.equal(s.read().path, null);
    if (side === "installed") assert.equal(decodeModel(await readFile(target)).name, "A");
    else await assert.rejects(readFile(target), { code: "ENOENT" });
    assert.ok(await s.open(b));
  });
test("successful save-and-switch, discard-and-switch and reopening same path use new sessions", async () => {
  const { s, b, c, target, settings } = await setup();
  s.edit(s.read(), add("changed"));
  settings.decision = async () => "save";
  assert.ok(await s.open(b));
  assert.equal(decodeModel(await readFile(target)).elements[0].id, "changed");
  const epoch = s.read().session;
  assert.ok(await s.open(b));
  assert.notEqual(s.read().session, epoch);
  s.edit(s.read(), add("transient"));
  settings.decision = async () => "discard";
  assert.ok(await s.open(c));
  assert.equal(decodeModel(await readFile(b)).elements.length, 0);
});
test("cancellation, invalid data, newer edit and superseding open leave valid work active", async () => {
  const { s, settings, b, c, folder } = await setup();
  settings.decision = async () => "discard";
  assert.equal(await s.open(), false);
  const invalid = join(folder, "invalid.yaml");
  await writeFile(invalid, "version: wrong");
  assert.equal(await s.open(invalid), false);
  for (const supersede of [false, true]) {
    const paused = barrier(),
      resume = barrier();
    settings.read = async (p) => {
      const file = await readBound(p);
      if (p === b) {
        paused.release();
        await resume.until;
      }
      return file;
    };
    const opening = s.open(b);
    await paused.until;
    if (supersede) assert.ok(await s.open(c));
    else s.edit(s.read(), add("newer"));
    resume.release();
    assert.equal(await opening, false);
    assert.equal(s.read().model!.name, supersede ? "C" : "A");
  }
});
test("external replacement during discard prompt keeps current edits", async () => {
  const { s, b, folder, settings } = await setup();
  const external = join(folder, "external.yaml");
  await writeFile(external, encodeModel(newModel("other")));
  settings.decision = async () => {
    await rename(external, b);
    return "discard";
  };
  assert.equal(await s.open(b), false);
  assert.equal(s.read().model!.name, "A");
  assert.ok(s.read().dirty);
});
test("external variant after an uncertain bound save fences writes and save-and-switch", async () => {
  const { s, b, target, folder, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("new"));
  const old = (await readBound(target)).fingerprint;
  let uncertain: UncertainSave | undefined;
  settings.write = async (r) => {
    try {
      return await publish({
        ...r,
        checkpoint: async (p) => {
          if (p === "installed") {
            await writeFile(target, "external");
            throw Error("Lost receipt");
          }
        },
      });
    } catch (e) {
      if (e instanceof UncertainSave) uncertain = e;
      throw e;
    }
  };
  settings.decision = async () => "save";
  assert.equal(await s.open(b), false);
  assert.equal(s.read().model!.name, "A");
  assert.equal(s.read().phase, "unresolved");
  assert.equal(await s.save(), false);
  assert.equal(await s.open(b), false);
  assert.equal(await s.check(), false);
  assert.ok(uncertain);
  assert.deepEqual((await readBound(uncertain.backup)).fingerprint, old);
  assert.equal(decodeModel(await readFile(uncertain.backup)).name, "A");
  settings.write = publish;
  settings.choose = async () => join(folder, "rescued.yaml");
  assert.ok(await s.save(true));
  assert.equal(await readFile(target, "utf8"), "external");
  assert.equal(s.read().dirty, false);
});
test("unpublished native replacement remains dirty, verifies N and can retry", async () => {
  const { s, b, target, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("new"));
  const original = await readBound(target);
  settings.write = async (r: SaveRequest) => {
    const stage = target + ".candidate";
    await writeFile(stage, r.bytes);
    throw new UncertainSave(
      target,
      target + ".recovery",
      (await readBound(stage)).fingerprint,
      r.baseline,
      stage,
      stage,
    );
  };
  settings.decision = async () => "save";
  assert.equal(await s.open(b), false);
  assert.equal(s.read().phase, "ready");
  assert.ok(s.read().dirty);
  assert.deepEqual(await readBound(target), original);
  settings.write = publish;
  assert.ok(await s.open(b));
  assert.equal(decodeModel(await readFile(target)).elements[0].id, "new");
});
for (const action of ["open", "quit"] as const)
  test(`partial native replacement retains the verified file and blocks ${action} until recovery`, async () => {
    const { s, b, target, folder, settings } = await setup();
    s.edit(s.read(), add("original"));
    assert.ok(await s.save());
    const prior = await readBound(target);
    s.edit(s.read(), add("latest"));
    const backup = join(folder, "displaced.yaml"),
      stage = join(folder, "candidate.yaml");
    settings.write = async (r) => {
      await writeFile(stage, r.bytes);
      await rename(target, backup);
      throw new UncertainSave(
        target,
        folder,
        (await readBound(stage)).fingerprint,
        r.baseline,
        stage,
        backup,
      );
    };
    settings.decision = async () => "save";
    const refused = () => assert.fail("Uncertain save must keep the drawing open");
    assert.equal(await (action === "quit" ? s.close(refused) : s.open(b)), false);
    assert.equal(s.read().phase, "unresolved");
    assert.equal(s.read().dirty, true);
    assert.equal(s.read().model!.elements.length, 2);
    assert.equal(await s.save(), false);
    assert.equal(await s.close(() => assert.fail("The drawing must stay open")), false);
    await assert.rejects(readBound(target), { code: "ENOENT" });
    const recovered = await readBound(backup);
    assert.deepEqual(recovered.fingerprint, prior.fingerprint);
    assert.deepEqual(decodeModel(recovered.bytes).diagrams[0].placements, [
      { element: "original", x: 125, y: 275 },
    ]);
    assert.equal(decodeModel(await readFile(stage)).elements.length, 2);
    const rescued = join(folder, "rescued.yaml");
    settings.choose = async () => rescued;
    settings.write = publish;
    assert.ok(await s.save(true));
    let closed = false;
    assert.ok(
      await s.close(() => {
        closed = true;
      }),
    );
    assert.ok(closed);
    assert.deepEqual(
      decodeModel(await readFile(rescued)).elements.map((e) => e.id),
      ["original", "latest"],
    );
  });

// --- Task 2: debounced autosave (plan R3) ---

test("a bound edit schedules one autosave at the configured delay and fires it at the binding", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  const bound = (await readBound(target)).fingerprint;
  const written: SaveRequest[] = [];
  const real = settings.write;
  settings.write = async (r) => {
    written.push(r);
    return real(r);
  };
  s.edit(s.read(), add("auto"));
  assert.equal(clock.armed.length, 1);
  assert.equal(clock.armed[0].ms, AUTOSAVE_DELAY_MS);
  clock.armed[0].fn();
  await until(async () => written.length === 1, "the autosave never wrote");
  assert.equal(written[0].target, target);
  assert.deepEqual(written[0].baseline, bound);
  await until(() => s.read().dirty === false, "the autosave never settled");
  assert.equal(decodeModel(await readFile(target)).elements[0].id, "auto");
});

test("two edits before the timer fires coalesce into one pending save", async () => {
  const { s, clock } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("one"));
  s.edit(s.read(), add("two"));
  assert.equal(clock.armed.length, 2);
  assert.equal(clock.armed[0].cancelled, true);
  assert.equal(clock.pending().length, 1);
});

test("no autosave is scheduled while unbound, not ready, or pending-unresolved", async () => {
  const { s, target, folder, clock, settings } = await setup();
  s.edit(s.read(), add("unbound"));
  assert.equal(clock.armed.length, 0);
  assert.ok(await s.save());
  // phase !== "ready": the edit lands while a manual save is in flight.
  const paused = barrier(),
    resume = barrier();
  const real = settings.write;
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed") {
          paused.release();
          await resume.until;
        }
      },
    });
  const receipt = s.save();
  await paused.until;
  s.edit(s.read(), add("during-save"));
  assert.equal(clock.armed.length, 0, "an edit during a save must not schedule autosave");
  resume.release();
  assert.ok(await receipt);
  // G2: the edit accepted during the save re-armed autosave once it settled.
  assert.equal(clock.armed.length, 1);
  // pending-unresolved: the edit lands while the previous save is unresolved.
  settings.write = unresolvedWrite(target, folder);
  assert.equal(await s.save(), false);
  assert.equal(s.read().phase, "unresolved");
  s.edit(s.read(), add("while-pending"));
  assert.equal(clock.armed.length, 1, "an edit while pending must not schedule autosave");
});

test("autosave fire is a no-op when a manual save is in flight (Review Focus 2)", async () => {
  const { s, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("one"));
  const fire = clock.armed[0].fn;
  const paused = barrier(),
    resume = barrier();
  const written: SaveRequest[] = [];
  const real = settings.write;
  settings.write = (r) => {
    written.push(r);
    return publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed") {
          paused.release();
          await resume.until;
        }
      },
    });
  };
  const receipt = s.save();
  await paused.until;
  fire();
  resume.release();
  assert.ok(await receipt);
  assert.equal(written.length, 1);
  assert.equal(s.read().dirty, false);
});

test("autosave fire is a no-op while the Save As picker is open (Review Focus 2)", async () => {
  const { s, folder, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("one"));
  const fire = clock.armed[0].fn;
  const paused = barrier(),
    resume = barrier();
  const copy = join(folder, "copy.yaml");
  settings.choose = async () => {
    paused.release();
    await resume.until;
    return copy;
  };
  const written: SaveRequest[] = [];
  const real = settings.write;
  settings.write = async (r) => {
    written.push(r);
    return real(r);
  };
  const receipt = s.save(true);
  await paused.until;
  fire();
  resume.release();
  assert.ok(await receipt);
  assert.equal(s.read().path, copy);
  assert.equal(written.length, 1);
});

test("autosave fire is a no-op while a save is pending-unresolved (Review Focus 2)", async () => {
  const { s, target, folder, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("one"));
  const fire = clock.armed[0].fn;
  settings.write = unresolvedWrite(target, folder);
  assert.equal(await s.save(), false);
  assert.equal(s.read().phase, "unresolved");
  fire();
  assert.equal(s.read().phase, "unresolved");
});

test("a post-save fire writes nothing: the binding fingerprint is refreshed and work is clean", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("one"));
  const fire = clock.armed[0].fn;
  const written: SaveRequest[] = [];
  const real = settings.write;
  settings.write = async (r) => {
    written.push(r);
    return real(r);
  };
  assert.ok(await s.save());
  fire();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(written.length, 1);
  assert.equal(s.read().dirty, false);
  assert.equal(decodeModel(await readFile(target)).elements[0].id, "one");
});

test("transition and close cancel a pending autosave timer with no write", async () => {
  const { s, b, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("one"));
  settings.decision = async () => "discard";
  assert.ok(await s.open(b));
  assert.equal(clock.armed[0].cancelled, true);
  clock.armed[0].fn();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(decodeModel(await readFile(b)).elements.length, 0);
  assert.ok(await s.open(b));
  s.edit(s.read(), add("transient"));
  let closed = false;
  settings.decision = async () => "discard";
  assert.ok(
    await s.close(() => {
      closed = true;
    }),
  );
  assert.ok(closed);
  assert.equal(clock.pending().length, 0);
});

test("autosave onto an externally changed file reports a save problem and keeps the work", async () => {
  const { s, target, folder, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("one"));
  const external = join(folder, "external.yaml");
  await writeFile(external, "not an archie file");
  await rename(target, external);
  await writeFile(target, encodeModel(newModel("intruder")));
  clock.armed[0].fn();
  await until(() => s.read().problem === "save", "the fingerprint guard never fired");
  assert.equal(s.read().dirty, true);
  assert.equal(s.read().model!.elements[0].id, "one");
  assert.equal(decodeModel(await readFile(target)).name, "intruder");
  // R5: the conflict suspends automatic writes. Another edit alone cannot
  // silently retry, and ordinary Save cannot overwrite the conflicting version.
  s.edit(s.read(), add("another"));
  assert.equal(clock.pending().length, 0, "a suspended drawing must not re-arm autosave");
  assert.equal(await s.save(), false);
  assert.equal(s.read().problem, "save");
  assert.equal(s.read().fileConflict, true);
  assert.equal(s.read().dirty, true);
});

test("an autosave UncertainSave routes into the existing pending flow unchanged", async () => {
  const { s, target, folder, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("one"));
  const fire = clock.armed[0].fn;
  settings.write = unresolvedWrite(target, folder);
  fire();
  await until(() => {
    const phase = s.read().phase;
    return phase !== "saving" && phase !== "checking";
  }, "the uncertain autosave never settled");
  assert.equal(s.read().phase, "unresolved");
  assert.equal(s.read().problem, "save");
  assert.equal(s.read().dirty, true);
});

// --- Task 3: Save As first-class behaviour (plan R3) ---

test("Save As writes an independent copy and later edits autosave to the copy only", async () => {
  const { s, target, folder, clock, settings } = await setup();
  assert.ok(await s.save());
  const original = await readFile(target, "utf8");
  const copy = join(folder, "copy.yaml");
  settings.choose = async () => copy;
  assert.ok(await s.save(true));
  assert.equal(s.read().path, copy);
  assert.equal(await readFile(target, "utf8"), original);
  s.edit(s.read(), add("copy-only"));
  clock.pending()[0].fn();
  await until(
    async () => decodeModel(await readFile(copy)).elements.some((e) => e.id === "copy-only"),
    "the copy never received the autosaved edit",
  );
  assert.equal(await readFile(target, "utf8"), original);
});

// R5 outcome matrix: an occupied destination keeps the original binding and
// working bytes and suspends automatic writes; only an explicit user retry or
// Save As revalidates and clears the suspension. The pre-R5 expectation of an
// automatic fallback write to the old path was the reproduced failure "an
// occupied Save As lets a pending timer rewrite the original".
test("Save As onto an occupied path keeps the binding, suspends autosave and explicit Save recovers", async () => {
  const { s, target, b, clock, settings } = await setup();
  assert.ok(await s.save());
  const original = await readFile(target, "utf8");
  const bound = (await readBound(target)).fingerprint;
  // The edit arms the debounce timer before the failed Save As, mirroring the
  // reproduced failure "an occupied Save As lets a pending timer rewrite the
  // original and clear the error".
  s.edit(s.read(), add("still-bound"));
  const pendingTimer = clock.pending();
  assert.equal(pendingTimer.length, 1);
  settings.choose = async () => b;
  assert.equal(await s.save(true), false);
  assert.equal(s.read().problem, "save");
  assert.equal(s.read().path, target);
  assert.equal(await readFile(target, "utf8"), original);
  // The failed attempt left the bound file byte-identical.
  assert.deepEqual((await readBound(target)).fingerprint, bound);
  // No automatic fallback: the pending timer may not write to the old path
  // and the save error survives.
  pendingTimer[0].fn();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(await readFile(target, "utf8"), original, "the timer rewrote the original");
  assert.equal(s.read().problem, "save");
  assert.equal(s.read().dirty, true);
  // An explicit Save revalidates the latest revision and baseline; success
  // clears the suspension and writes the working edit to the original.
  assert.ok(await s.save());
  assert.equal(s.read().problem, null);
  assert.equal(s.read().dirty, false);
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "still-bound"));
  // With the suspension cleared, autosave works again.
  s.edit(s.read(), add("after-recovery"));
  const rearm = clock.pending();
  rearm[rearm.length - 1].fn();
  await until(() => s.read().dirty === false, "the recovered autosave never settled");
  assert.equal(s.read().path, target);
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "after-recovery"));
});

// --- R5 scheduling contract (plan R5, lines 40–55) ---
// Deterministic counterparts of the four reproduced timing/destination
// failures: prompt ownership of the autosave dispatch, suspension across
// failures and benign cancellations, and verified-completion re-arm.

test("R5: an Open picker holds the autosave dispatch and cancellation restores the eligible write", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("pending"));
  const originalTimer = clock.pending()[0];
  const paused = barrier(),
    resume = barrier();
  settings.open = async () => {
    paused.release();
    await resume.until;
    return null;
  };
  const opening = s.open();
  await paused.until;
  // The armed timer may not write while the picker owns the session.
  originalTimer.fn();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(decodeModel(await readFile(target)).elements.length, 0);
  resume.release();
  assert.equal(await opening, false);
  // A benign cancellation restored exactly one eligible write to the original.
  const rearm = clock.pending();
  assert.equal(rearm.length, 1, "the cancelled Open never restored autosave");
  rearm[0].fn();
  await until(() => s.read().dirty === false, "the restored autosave never settled");
  assert.equal(s.read().path, target);
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "pending"));
});

test("R5: a Save As picker cancellation after the debounce re-arms one write to the original", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("after-cancel"));
  const originalTimer = clock.pending()[0];
  const paused = barrier(),
    resume = barrier();
  settings.choose = async () => {
    paused.release();
    await resume.until;
    return null;
  };
  const saving = s.save(true);
  await paused.until;
  originalTimer.fn();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(decodeModel(await readFile(target)).elements.length, 0);
  resume.release();
  assert.equal(await saving, false);
  const rearm = clock.pending();
  assert.equal(rearm.length, 1, "the cancelled Save As never restored autosave");
  rearm[0].fn();
  await until(() => s.read().dirty === false, "the restored autosave never settled");
  assert.equal(s.read().path, target);
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "after-cancel"));
});

test("R5: an explicit Save during an Open picker is a busy refusal that leaves the transition valid", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("pending"));
  const originalTimer = clock.pending()[0];
  const paused = barrier(),
    resume = barrier();
  settings.open = async () => {
    paused.release();
    await resume.until;
    return null;
  };
  const opening = s.open();
  await paused.until;
  // Busy refusal: the picker owns the session, so an explicit Save changes
  // nothing and the existing transition stays valid.
  assert.equal(await s.save(), false);
  assert.equal(await s.save(true), false);
  assert.equal(s.read().problem, null);
  assert.equal(s.read().dirty, true);
  resume.release();
  assert.equal(await opening, false);
  const rearm = clock.pending();
  assert.equal(rearm.length, 1);
  rearm[0].fn();
  await until(() => s.read().dirty === false, "the restored autosave never settled");
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "pending"));
});

test("R5: a reconciled bound write schedules exactly one follow-up write for a newer edit", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  let lost = true;
  const paused = barrier(),
    resume = barrier();
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed" && lost) {
          lost = false;
          paused.release();
          await resume.until;
          throw Error("Lost receipt");
        }
      },
    });
  s.edit(s.read(), add("first"));
  clock.pending()[0].fn();
  await paused.until;
  // A newer edit is accepted while the first write is at its commit point.
  s.edit(s.read(), add("second"));
  resume.release();
  // Reconciliation proves the first write and schedules exactly one follow-up.
  await until(
    () => s.read().phase === "ready" && s.read().dirty,
    "the reconciled save never settled",
  );
  const rearm = clock.pending();
  assert.equal(rearm.length, 1, "the reconciled write never scheduled the follow-up");
  rearm[0].fn();
  await until(() => s.read().dirty === false, "the follow-up write never settled");
  assert.equal(s.read().path, target);
  assert.deepEqual(
    decodeModel(await readFile(target)).elements.map((e) => e.id),
    ["first", "second"],
  );
});

test("R5: a later Check completing a bound write schedules the follow-up once", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("first"));
  const hidden = target + ".hidden";
  let lost = true;
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed" && lost) {
          lost = false;
          // The installed bytes are not visible yet, so the immediate
          // reconciliation is inconclusive and the operation stays pending.
          // Renaming (not rewriting) preserves the inode for the later Check.
          await rename(target, hidden);
          throw Error("Lost receipt");
        }
      },
    });
  clock.pending()[0].fn();
  await until(() => s.read().phase === "unresolved", "the lost receipt never settled");
  // A newer edit is accepted while the operation is still unresolved.
  s.edit(s.read(), add("second"));
  assert.equal(clock.armed.length, 1, "an edit while unresolved must not schedule");
  // The install becomes visible; a later Check verifies the original write.
  await rename(hidden, target);
  assert.ok(await s.check());
  assert.equal(s.read().phase, "ready");
  const rearm = clock.pending();
  assert.equal(rearm.length, 1, "the later Check never scheduled the follow-up");
  rearm[0].fn();
  await until(() => s.read().dirty === false, "the follow-up write never settled");
  assert.deepEqual(
    decodeModel(await readFile(target)).elements.map((e) => e.id),
    ["first", "second"],
  );
});

test("R5: a cancelled rescue preserves recovery and a verified rescue adopts the copy", async () => {
  const { s, target, b, folder, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("first"));
  const hidden = target + ".hidden";
  let lost = true;
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed" && lost) {
          lost = false;
          // The installed bytes are not visible yet, so the immediate
          // reconciliation is inconclusive and the operation stays pending.
          await rename(target, hidden);
          throw Error("Lost receipt");
        }
      },
    });
  clock.pending()[0].fn();
  await until(() => s.read().phase === "unresolved", "the lost receipt never settled");
  const initialRecovery = s.read();
  settings.choose = async () => null;
  assert.equal(await s.save(true), false);
  assert.equal(s.read().message, initialRecovery.message);
  assert.equal(s.read().problem, "save");

  settings.write = publish;
  settings.choose = async () => b;
  assert.equal(await s.save(true), false);
  assert.equal(s.read().phase, "unresolved");

  const copy = join(folder, "rescue.yaml");
  settings.choose = async () => copy;
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed") throw Error("Lost copy receipt");
      },
    });
  assert.ok(await s.save(true));
  assert.equal(s.read().path, copy);
  assert.equal(s.read().phase, "ready");
  assert.equal(s.read().dirty, false);
  assert.equal(await s.check(), false);
  assert.deepEqual(await readFile(copy), await readFile(hidden));
});

// --- Task 4: library wiring (plan R3) ---

test("remember records the path and name after first save, Save As rebind and open-with-path", async () => {
  const calls: { path: string; name: string }[] = [];
  const { s, target, folder, b, settings } = await setup({
    library: {
      remember: async (path: string, name: string) => {
        calls.push({ path, name });
        return [];
      },
    },
  });
  assert.ok(await s.save());
  assert.deepEqual(calls, [{ path: target, name: "A" }]);
  const copy = join(folder, "copy.yaml");
  settings.choose = async () => copy;
  assert.ok(await s.save(true));
  assert.deepEqual(calls[1], { path: copy, name: "A" });
  assert.ok(await s.open(b));
  assert.deepEqual(calls[2], { path: b, name: "B" });
});

test("a rejecting library store never fails the save or the binding (Review Focus 7)", async () => {
  const logged: unknown[][] = [];
  const realError = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  try {
    const { s, target } = await setup({
      library: {
        remember: async () => {
          throw Error("ENOSPC: no space left on device");
        },
      },
    });
    assert.ok(await s.save());
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(s.read().path, target);
    assert.equal(s.read().dirty, false);
    assert.ok((await readBound(target)).fingerprint);
    assert.equal(logged.length, 1, "the rejection must be caught and logged, not rethrown");
  } finally {
    console.error = realError;
  }
});

test("forgetting the open model's path removes the entry and does not unbind", async () => {
  const { s, target, folder, clock } = await setup();
  const library = createLibraryStore(join(folder, "library.json"));
  assert.ok(await s.save());
  await library.remember(target, "A");
  assert.equal((await library.list()).length, 1);
  assert.equal((await library.forget(target)).length, 0);
  assert.equal(s.read().path, target);
  s.edit(s.read(), add("after-forget"));
  clock.pending()[0].fn();
  await until(() => s.read().dirty === false, "autosave after forget never settled");
  assert.equal(s.read().path, target);
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "after-forget"));
});

// --- R4 regressions: G1-G4 (plan R4, Task 1) ---

test("G1: a forgotten path stays forgotten across autosave", async () => {
  let store!: LibraryStore;
  const { s, target, folder, clock } = await setup({
    library: { remember: (path, name) => store.remember(path, name) },
  });
  store = createLibraryStore(join(folder, "library.json"));
  assert.ok(await s.save());
  assert.equal((await store.list()).length, 1);
  await store.forget(target);
  assert.equal((await store.list()).length, 0);
  s.edit(s.read(), add("after-forget"));
  clock.pending()[0].fn();
  await until(() => s.read().dirty === false, "the autosave never settled");
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "after-forget"));
  assert.equal((await store.list()).length, 0, "autosave re-registered the forgotten path");
});

test("G2: an edit accepted during an in-flight autosave write re-arms and reaches disk", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  const paused = barrier(),
    resume = barrier();
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed") {
          paused.release();
          await resume.until;
        }
      },
    });
  s.edit(s.read(), add("first"));
  clock.armed[0].fn();
  await paused.until;
  s.edit(s.read(), add("second"));
  assert.equal(clock.armed.length, 1, "a mid-write edit must not arm while the write is in flight");
  resume.release();
  await until(() => clock.armed.length === 2, "the settled write never re-armed autosave");
  clock.armed[1].fn();
  await until(async () => {
    const ids = decodeModel(await readFile(target)).elements.map((e) => e.id);
    return ids.includes("first") && ids.includes("second");
  }, "the second edit never reached disk");
});

test("G3: a cancelled close re-arms autosave so pending edits reach disk", async () => {
  const { s, target, clock, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("pending"));
  settings.decision = async () => "return";
  assert.equal(await s.close(() => assert.fail("The drawing must stay open")), false);
  assert.equal(s.read().dirty, true);
  const rearm = clock.pending();
  assert.equal(rearm.length, 1, "the cancelled close never re-armed autosave");
  rearm[0].fn();
  await until(() => s.read().dirty === false, "the re-armed autosave never settled");
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "pending"));
});

test("G4: a save confirmed by reconciliation is remembered", async () => {
  const calls: { path: string; name: string }[] = [];
  const { s, target, settings } = await setup({
    library: {
      remember: async (path: string, name: string) => {
        calls.push({ path, name });
        return [];
      },
    },
  });
  // The publication installs the bytes but the receipt is lost, so the save
  // resolves through reconcile() instead of the direct success path.
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed") throw Error("Lost receipt");
      },
    });
  assert.equal(await s.save(), true);
  assert.equal(s.read().phase, "ready");
  assert.equal(s.read().path, target);
  assert.equal(s.read().dirty, false);
  assert.deepEqual(calls, [{ path: target, name: "A" }]);
});

// Lost-receipt recovery must respect the registration intent captured at
// operation start (plan R5, Task 1; QA finding hwq11ojhujs41ps7b11ihfr4).
test("R5: a reconciled ordinary autosave never re-registers a forgotten path", async () => {
  let store!: LibraryStore;
  const { s, target, folder, clock, settings } = await setup({
    library: { remember: (path, name) => store.remember(path, name) },
  });
  store = createLibraryStore(join(folder, "library.json"));
  assert.ok(await s.save());
  await store.remember(join(folder, "B.yaml"), "B");
  await store.forget(target);
  assert.deepEqual(
    (await store.list()).map((e) => e.name),
    ["B"],
  );
  // The ordinary bound autosave installs its bytes but loses the receipt, so
  // reconciliation confirms the write instead of the direct success path.
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed") throw Error("Lost receipt");
      },
    });
  s.edit(s.read(), add("after-forget"));
  clock.pending()[0].fn();
  await until(
    () => s.read().phase === "ready" && !s.read().dirty,
    "the reconciled save never settled",
  );
  assert.ok(decodeModel(await readFile(target)).elements.some((e) => e.id === "after-forget"));
  assert.deepEqual(
    (await store.list()).map((e) => e.name),
    ["B"],
    "a reconciled ordinary save re-registered the forgotten path",
  );
});

test("R5: ordinary saves preserve entry order and a repeated Check registers once", async () => {
  const calls: { path: string; name: string }[] = [];
  const { s, target, folder, settings } = await setup({
    library: {
      remember: async (path: string, name: string) => {
        calls.push({ path, name });
        return [];
      },
    },
  });
  assert.ok(await s.save());
  settings.choose = async () => join(folder, "copy.yaml");
  assert.ok(await s.save(true));
  assert.deepEqual(
    calls.map((c) => c.name),
    ["A", "A"],
  );
  // Ordinary saves of the bound copy never register, direct or reconciled.
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (p) => {
        if (p === "installed") throw Error("Lost receipt");
      },
    });
  s.edit(s.read(), add("on-the-copy"));
  assert.ok(await s.save());
  assert.equal(calls.length, 2, "an ordinary save registered through reconciliation");
  // A completed registration is consumed once: Check finds nothing pending.
  assert.equal(await s.check(), false);
  assert.equal(calls.length, 2);
});

test("R5: an unresolved first save never registers and leaves the index untouched", async () => {
  const calls: string[] = [];
  const { s, target, folder, settings } = await setup({
    library: {
      remember: async (path: string) => {
        calls.push(path);
        return [];
      },
    },
  });
  settings.write = unresolvedWrite(target, folder);
  assert.equal(await s.save(), false);
  assert.equal(s.read().phase, "unresolved");
  assert.equal(await s.check(), false);
  assert.equal(s.read().phase, "unresolved");
  assert.deepEqual(calls, [], "an unresolved save must not register");
});

test("library open of a deleted file reports an open problem and keeps the model active", async () => {
  const { s, target, folder } = await setup();
  assert.ok(await s.save());
  const library = createLibraryStore(join(folder, "library.json"));
  const gone = join(folder, "gone.yaml");
  await writeFile(gone, encodeModel(newModel("Gone")));
  await library.remember(gone, "Gone");
  await library.forget(gone);
  await unlink(gone);
  // The channel calls session.open(path); the missing file must surface as
  // problem: "open" without disturbing the currently bound model.
  assert.equal(await s.open(gone), false);
  assert.equal(s.read().problem, "open");
  assert.equal(s.read().path, target);
  assert.equal(s.read().model!.name, "A");
});

// Plan R5, Task 2 missing-file recovery distinctions: cancellation and
// superseded reads stay quiet (covered above), while invalid content and a
// busy session are reported — and the busy refusal never disturbs the
// transition it interrupts.
test("R5: invalid file content reports the attempted path and keeps the model active", async () => {
  const { s, target, folder } = await setup();
  assert.ok(await s.save());
  const invalid = join(folder, "invalid-content.yaml");
  await writeFile(invalid, "version: wrong");
  await assert.rejects(s.open(invalid, true), /invalid-content\.yaml/);
  assert.equal(s.read().problem, "open");
  assert.ok(s.read().message!.includes(invalid));
  assert.equal(s.read().path, target);
  assert.equal(s.read().model!.name, "A");
});

test("R5: a library open during a switching session is refused and leaves the transition valid", async () => {
  const { s, b, c, settings } = await setup();
  s.edit(s.read(), add("pending"));
  const paused = barrier(),
    resume = barrier();
  settings.decision = async () => {
    paused.release();
    await resume.until;
    return "discard";
  };
  const switching = s.open(b);
  await paused.until;
  assert.equal(s.read().switching, true);
  // The busy refusal names the busy session and changes nothing.
  await assert.rejects(s.open(c, true), /The model is switching/);
  assert.equal(s.read().problem, null);
  assert.equal(s.read().switching, true);
  assert.equal(s.read().dirty, true);
  // The existing transition stays valid and completes.
  resume.release();
  assert.ok(await switching);
  assert.equal(s.read().model!.name, "B");
  // And the refused library open succeeds as a plain retry afterwards.
  assert.ok(await s.open(c, true));
  assert.equal(s.read().model!.name, "C");
});

test("returning from close after fencing a pre-commit write saves the accepted edit", async () => {
  const { s, target, settings, clock } = await setup();
  assert.ok(await s.save());
  const paused = barrier(),
    resume = barrier();
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (point) => {
        if (point === "before") {
          paused.release();
          await resume.until;
        }
      },
    });
  s.edit(s.read(), add("accepted"));
  clock.pending()[0].fn();
  await paused.until;
  const closing = s.close(() => assert.fail("unexpected close"));
  resume.release();
  assert.equal(await closing, false);
  assert.equal(clock.pending().length, 1);
  clock.pending()[0].fn();
  await until(() => !s.read().dirty);
  assert.equal(decodeModel(await readFile(target)).elements[0].id, "accepted");
});

test("obsolete autosave callbacks cannot consume a newly dirty drawing's timer", async () => {
  const { s, b, settings, clock } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("outgoing"));
  const obsolete = clock.pending()[0];
  settings.decision = async () => "discard";
  assert.ok(await s.open(b));
  s.edit(s.read(), add("incoming"));
  const current = clock.pending()[0];
  let writes = 0;
  settings.write = (r) => {
    writes++;
    return publish(r);
  };
  obsolete.fn();
  assert.equal(s.read().phase, "ready");
  assert.equal(writes, 0);
  assert.deepEqual(clock.pending(), [current]);
  current.fn();
  await until(() => !s.read().dirty);
  assert.equal(writes, 1);
});

test("a slow superseded failure returns quietly, and a missing parent names the full drawing", async () => {
  const { s, b, c, folder, settings } = await setup();
  assert.ok(await s.save());
  const entered = barrier(),
    resume = barrier();
  settings.read = async (path) => {
    if (path === b) {
      entered.release();
      await resume.until;
      throw Error("obsolete read");
    }
    return readBound(path);
  };
  const old = s.open(b, true);
  await entered.until;
  assert.ok(await s.open(c, true));
  resume.release();
  assert.equal(await old, false);
  const missing = join(folder, "removed", "Missing.yaml");
  await assert.rejects(s.open(missing, true), { message: "File not found: " + missing });
  assert.equal(s.read().path, c);
});

test("bound Save As refuses edits while the picker owns the drawing", async () => {
  const { s, settings } = await setup();
  assert.ok(await s.save());
  const picker = barrier();
  settings.choose = async () => {
    await picker.until;
    return null;
  };
  const saving = s.save(true);
  assert.throws(() => s.edit(s.read(), add("wrong-target")));
  picker.release();
  assert.equal(await saving, false);
  s.edit(s.read(), add("after-cancel"));
});

test("Check registers the original Save As when a later rescue provably did not install", async () => {
  const registered: string[] = [];
  const { s, folder, settings } = await setup({
    library: {
      remember: async (path) => {
        registered.push(path);
        return [];
      },
    },
  });
  assert.ok(await s.save());
  const copy = join(folder, "first-copy.yaml");
  const hidden = copy + ".hidden";
  settings.choose = async () => copy;
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (phase) => {
        if (phase === "installed") {
          await rename(copy, hidden);
          await writeFile(copy, "external change");
          throw Error("Lost copy receipt");
        }
      },
    });
  assert.equal(await s.save(true), false);
  assert.equal(s.read().phase, "unresolved");
  const rescue = join(folder, "other-copy.yaml");
  settings.choose = async () => rescue;
  settings.write = async (r) => {
    const stage = rescue + ".stage";
    await writeFile(stage, r.bytes);
    throw new UncertainSave(
      rescue,
      folder,
      (await readBound(stage)).fingerprint,
      null,
      stage,
      stage,
    );
  };
  assert.equal(await s.save(true), false);
  assert.equal(s.read().phase, "unresolved");
  await rename(hidden, copy);
  assert.ok(await s.check());
  assert.equal(s.read().path, copy);
  assert.equal(registered.filter((path) => path === copy).length, 1);
  assert.equal(registered.includes(rescue), false);
});

test("Return during first-save verification remembers the installed file and saves later edits", async () => {
  const calls: string[] = [];
  const { s, target, settings, clock } = await setup({
    library: {
      remember: async (path) => {
        calls.push(path);
        return [];
      },
    },
  });
  const installed = barrier(),
    finish = barrier();
  settings.write = (r) =>
    publish({
      ...r,
      checkpoint: async (phase) => {
        if (phase === "installed") {
          installed.release();
          await finish.until;
        }
      },
    });
  const first = s.save();
  await installed.until;
  s.edit(s.read(), add("after-install"));
  const closing = s.close(() => assert.fail("unexpected close"));
  finish.release();
  assert.ok(await first);
  assert.equal(await closing, false);
  assert.deepEqual(calls, [target]);
  clock.pending()[0].fn();
  await until(() => !s.read().dirty);
  assert.deepEqual(
    decodeModel(await readFile(target)).elements.map((e) => e.id),
    ["after-install"],
  );
  assert.deepEqual(calls, [target]);
});

test("a slow recent-file read allows discard before the outgoing edit reaches disk", async () => {
  const { s, b, target, settings, clock } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("discard-this"));
  const timer = clock.pending()[0];
  const entered = barrier(),
    finish = barrier();
  settings.read = async (path) => {
    entered.release();
    await finish.until;
    return readBound(path);
  };
  let decisions = 0;
  settings.decision = async () => {
    decisions++;
    return "discard";
  };
  const opening = s.open(b, true);
  await entered.until;
  timer.fn();
  await new Promise((r) => setTimeout(r, 50));
  finish.release();
  assert.ok(await opening);
  assert.equal(decisions, 1);
  assert.deepEqual(decodeModel(await readFile(target)).elements, []);
});

test("failed Open and overlapping cancelled pickers each restore one eligible autosave", async () => {
  const { s, settings, folder, target, clock } = await setup();
  assert.ok(await s.save());
  const invalid = join(folder, "invalid.yaml");
  await writeFile(invalid, "not a drawing");
  s.edit(s.read(), add("after-invalid"));
  settings.open = async () => invalid;
  assert.equal(await s.open(), false);
  assert.equal(s.read().problem, "open");
  assert.equal(clock.pending().length, 1);
  clock.pending()[0].fn();
  await until(() => !s.read().dirty);
  assert.deepEqual(
    decodeModel(await readFile(target)).elements.map((e) => e.id),
    ["after-invalid"],
  );

  s.edit(s.read(), add("after-cancel"));
  const old = barrier(),
    newer = barrier();
  settings.open = async () => {
    await old.until;
    return null;
  };
  const first = s.open();
  settings.open = async () => {
    await newer.until;
    return null;
  };
  const second = s.open();
  newer.release();
  assert.equal(await second, false);
  assert.equal(clock.pending().length, 0);
  old.release();
  assert.equal(await first, false);
  assert.equal(clock.pending().length, 1);
  clock.pending()[0].fn();
  await until(() => !s.read().dirty);
  assert.deepEqual(
    decodeModel(await readFile(target)).elements.map((e) => e.id),
    ["after-invalid", "after-cancel"],
  );
});

// --- Ticket #7: undo/redo history wiring (plan R3, Task 3) ---

test("one completed edit is one labelled undo entry; undo and redo step through it (scenario 28)", async () => {
  const { s } = await setup();
  const pristine = structuredClone(s.read().model);
  s.edit(s.read(), add("one"));
  assert.equal(s.read().undoLabel, "Add one");
  assert.equal(s.read().redoLabel, null);
  const revised = s.read().revision;
  s.undo();
  assert.deepEqual(s.read().model, pristine, "undo restores the prior model exactly");
  assert.ok(s.read().revision > revised, "undo bumps the revision");
  assert.ok(s.read().dirty);
  assert.equal(s.read().undoLabel, null);
  assert.equal(s.read().redoLabel, "Add one");
  s.redo();
  assert.equal(s.read().model!.elements.length, 1);
  assert.equal(s.read().undoLabel, "Add one");
  assert.equal(s.read().redoLabel, null);
  // A fresh edit clears the redo branch (scenario 28 at session level).
  s.undo();
  assert.equal(s.read().redoLabel, "Add one");
  s.edit(s.read(), add("two"));
  assert.equal(s.read().redoLabel, null, "a new edit clears the redo branch");
  assert.equal(s.read().undoLabel, "Add two");
});

test("undo on a bound model re-arms autosave so the undone state lands on disk (Review Focus 3)", async () => {
  const { s, target, clock } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("moved"));
  const revisionAfterEdit = s.read().revision;
  s.undo();
  assert.ok(s.read().revision > revisionAfterEdit);
  assert.ok(s.read().dirty);
  const rearm = clock.pending();
  assert.equal(rearm.length, 1, "undo must re-arm exactly one autosave");
  rearm[0].fn();
  await until(() => !s.read().dirty, "the undone state never settled");
  assert.deepEqual(
    decodeModel(await readFile(target)).elements,
    [],
    "the undone state is what lands on disk",
  );
});

test("undo and redo with empty stacks are no-ops (Review Focus 4)", async () => {
  const { s, clock } = await setup();
  const revision = s.read().revision;
  s.undo();
  s.redo();
  s.undo();
  assert.equal(s.read().revision, revision, "empty-stack steps change nothing");
  assert.equal(clock.armed.length, 0);
  assert.equal(s.read().undoLabel, null);
  assert.equal(s.read().redoLabel, null);
});

test("undo with no active model is refused with an explanatory error (Review Focus 2)", async () => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "archie-session-")));
  const s = new DesktopSession({
    locks: join(folder, "locks"),
    chooseOpen: async () => null,
    chooseSave: async () => null,
    decision: async () => "return",
    write: publish,
    read: readBound,
    timer: fakeTimer(),
    updated: () => {},
  });
  assert.throws(() => s.undo(), /No model is open\./);
  assert.throws(() => s.redo(), /No model is open\./);
});

test("undo and redo during a switch are refused and change nothing (Review Focus 2)", async () => {
  const { s, b, settings } = await setup();
  s.edit(s.read(), add("pending"));
  const paused = barrier(),
    resume = barrier();
  settings.decision = async () => {
    paused.release();
    await resume.until;
    return "discard";
  };
  const opening = s.open(b);
  await paused.until;
  assert.equal(s.read().switching, true);
  const revision = s.read().revision;
  assert.throws(() => s.undo(), /The model is switching\./);
  assert.throws(() => s.redo(), /The model is switching\./);
  assert.equal(s.read().revision, revision);
  resume.release();
  assert.ok(await opening);
});

test("a stamp captured before an undo fails its post-undo apply as stale and writes nothing (Review Focus 1)", async () => {
  const { s } = await setup();
  const captured = s.read();
  s.edit(s.read(), add("one"));
  s.undo();
  assert.throws(
    () => s.edit(captured, add("two")),
    /The drawing changed\. Review the current drawing and try again\./,
  );
  assert.equal(s.read().model!.elements.length, 0, "the stale apply wrote nothing");
});

test("switching files starts fresh histories even though the first file had entries (scenario 38)", async () => {
  const { s, b, settings } = await setup();
  s.edit(s.read(), add("first"));
  assert.equal(s.read().undoLabel, "Add first");
  settings.decision = async () => "discard";
  assert.ok(await s.open(b));
  assert.equal(s.read().model!.name, "B");
  assert.equal(s.read().undoLabel, null, "model B offers no undo of model A's edit");
  assert.equal(s.read().redoLabel, null);
  const revision = s.read().revision;
  s.undo();
  s.redo();
  assert.equal(s.read().revision, revision, "the fresh histories step nowhere");
});

test("reopening a saved model starts with fresh histories while the edit persists (scenario 44)", async () => {
  const { s, target, b, settings } = await setup();
  s.edit(s.read(), add("moved"));
  assert.ok(await s.save());
  settings.decision = async () => "discard";
  assert.ok(await s.open(b));
  assert.ok(await s.open(target));
  assert.deepEqual(
    decodeModel(await readFile(target)).elements.map((e) => e.id),
    ["moved"],
    "the saved edit persists across the reopen",
  );
  assert.equal(s.read().undoLabel, null, "the reopened model starts with fresh histories");
  assert.equal(s.read().redoLabel, null);
});

test("a dirty reload cannot discard open work if disk changes while asking, but can load a separately reviewed version", async () => {
  let noticed = () => {};
  let prompted = 0;
  let expected: () => Promise<boolean> = async () => false;
  const diskThreeStates: boolean[] = [];
  const { s, target, folder, clock } = await setup({
    updated: (view) => {
      if (view.model?.name === "Disk Three") diskThreeStates.push(view.switching);
    },
    watchBound: (_path, changed) => {
      noticed = changed;
      return () => {};
    },
    discardForReload: () => {
      prompted++;
      return expected();
    },
  });
  const replace = async (name: string) => {
    const file = join(folder, "external replacement");
    await writeFile(file, encodeModel(newModel(name)));
    await rename(file, target);
  };
  assert.ok(await s.save());
  const session = s.read().session;
  s.edit(s.read(), add("retained"));
  await replace("Disk One");
  noticed();
  await until(() => s.read().fileConflict === true);
  assert.equal(clock.pending().length, 0);
  assert.equal(await s.loadDisk(), false);
  assert.equal(prompted, 1);
  assert.equal(s.read().model!.elements[0].id, "retained");
  expected = async () => {
    await replace("Disk Two");
    return true;
  };
  assert.equal(await s.loadDisk(), false);
  assert.equal(s.read().session, session);
  assert.equal(s.read().model!.elements[0].id, "retained");
  assert.equal(decodeModel(await readFile(target)).name, "Disk Two");
  await writeFile(target, "not a valid Archie drawing");
  assert.equal(await s.loadDisk(), false);
  assert.equal(prompted, 2, "invalid bytes must not reach the discard confirmation");
  assert.equal(s.read().model!.elements[0].id, "retained");
  await replace("Disk Three");
  expected = async () => true;
  assert.equal(await s.loadDisk(), true);
  assert.notEqual(s.read().session, session);
  assert.equal(s.read().fileConflict, false);
  assert.deepEqual(
    diskThreeStates,
    [true, false],
    "new session stays fenced until adoption settles",
  );
  assert.equal(s.read().model!.name, "Disk Three");
  assert.equal(s.read().undoLabel, null);
  assert.equal(s.read().dirty, false);
});

test("checks the settled baseline even if a second writer wins before receipt adoption", async () => {
  let installed = false;
  const { s, target, settings, folder } = await setup({
    watchBound: () => () => {}, // no notification for either write
  });
  assert.ok(await s.save());
  s.edit(s.read(), add("owned edit"));
  settings.write = async (request) => {
    const receipt = await publish(request);
    const foreign = join(folder, "foreign version");
    await writeFile(foreign, encodeModel(newModel("Foreign winner")));
    await rename(foreign, target);
    installed = true;
    return receipt;
  };
  assert.ok(await s.save());
  assert.ok(installed);
  await until(() => s.read().fileConflict === true);
  assert.equal(s.read().model!.elements[0].id, "owned edit");
  assert.equal(await s.save(), false);
  assert.equal(decodeModel(await readFile(target)).name, "Foreign winner");
});

test("a closed watch cannot mark a new active binding as changed", async () => {
  const callbacks: (() => void)[] = [];
  let detached = 0;
  const { s, target, b, settings } = await setup({
    watchBound: (_path, changed) => {
      callbacks.push(changed);
      return () => {
        detached++;
      };
    },
  });
  assert.ok(await s.save());
  await s.open(b);
  assert.equal(detached, 1);
  assert.equal(callbacks.length, 2);
  await writeFile(target, "an external edit to the old binding");
  callbacks[0]();
  s.edit(s.read(), add("working"));
  settings.choose = async () => b;
  assert.equal(await s.save(), true);
  assert.notEqual(s.read().fileConflict, true);
  assert.equal(decodeModel(await readFile(b)).elements[0].id, "working");
});

test("autosave failure and Retry record separate file receipts without repeating the latest accepted edit", async () => {
  const { s, target, settings, clock } = await setup();
  assert.ok(await s.save());
  const initial = await readFile(target);
  const session = s.read().session;
  assert.deepEqual(s.read().fileResult, {
    operation: "save",
    outcome: "saved",
    session,
    revision: 0,
    path: target,
    savedRevision: 0,
  });
  settings.write = async () => {
    throw Error("Original directory is read-only");
  };
  s.edit(s.read(), add("accepted first"));
  clock.pending()[0].fn();
  await until(() => s.read().fileResult?.outcome === "failed");
  assert.deepEqual(s.read().fileResult, {
    operation: "autosave",
    outcome: "failed",
    session,
    revision: 1,
    path: target,
  });
  assert.equal(s.read().dirty, true);
  assert.deepEqual(await readFile(target), initial);
  s.edit(s.read(), add("accepted later"));
  const beforeRetry = s.read();
  assert.equal(beforeRetry.fileResult?.revision, 1);
  settings.write = publish;
  assert.equal(await s.save(false, true), true);
  const saved = s.read();
  assert.deepEqual(saved.fileResult, {
    operation: "retry",
    outcome: "saved",
    session,
    revision: 2,
    path: target,
    savedRevision: 2,
  });
  assert.equal(saved.revision, beforeRetry.revision);
  assert.equal(saved.undoLabel, beforeRetry.undoLabel);
  assert.deepEqual(
    decodeModel(await readFile(target)).elements.map((part) => part.id),
    ["accepted first", "accepted later"],
  );
  s.undo();
  assert.deepEqual(
    s.read().model?.elements.map((part) => part.id),
    ["accepted first"],
  );
});

test("a queued writer's receipt reports its own verified revision, not a later accepted edit or model", async () => {
  const { s, target, b, settings } = await setup();
  assert.ok(await s.save());
  const entered = barrier(),
    finish = barrier();
  settings.write = async (request) => {
    entered.release();
    await finish.until;
    return publish(request);
  };
  s.edit(s.read(), add("first"));
  const active = s.save();
  await entered.until;
  s.edit(s.read(), add("next"));
  finish.release();
  assert.equal(await active, true);
  assert.equal(s.read().fileResult?.savedRevision, 1);
  assert.equal(s.read().revision, 2);
  assert.equal(s.read().dirty, true);
  assert.deepEqual(
    decodeModel(await readFile(target)).elements.map((part) => part.id),
    ["first"],
  );
  settings.decision = async () => "discard";
  assert.equal(await s.open(b), true);
  assert.equal(s.read().fileResult, null);
  assert.equal(s.read().model?.name, "B");
});

test("Save As cancellation and success have their own receipts and destination", async () => {
  const { s, target, folder, settings } = await setup();
  assert.ok(await s.save());
  s.edit(s.read(), add("keep this"));
  settings.choose = async () => null;
  assert.equal(await s.save(true), false);
  assert.equal(s.read().fileResult?.operation, "save-as");
  assert.equal(s.read().fileResult?.outcome, "cancelled");
  assert.equal(s.read().fileResult?.savedRevision, undefined);
  assert.equal(s.read().path, target);
  const dest = join(folder, "Recovered.archie.yaml");
  settings.choose = async () => dest;
  assert.equal(await s.save(true), true);
  assert.equal(s.read().fileResult?.operation, "save-as");
  assert.equal(s.read().fileResult?.outcome, "saved");
  assert.equal(s.read().fileResult?.path, dest);
  assert.equal(s.read().fileResult?.savedRevision, 1);
  assert.equal(decodeModel(await readFile(target)).elements.length, 0);
  assert.equal(decodeModel(await readFile(dest)).elements[0].id, "keep this");
});

test("Close records Return, failed save, successful save, and discard before the native callback", async () => {
  for (const choice of ["return", "fail", "save", "discard"] as const) {
    const { s, target, settings } = await setup();
    assert.ok(await s.save());
    const original = await readFile(target);
    s.edit(s.read(), add("working"));
    settings.decision = async () => (choice === "fail" ? "save" : choice);
    if (choice === "fail")
      settings.write = async () => {
        throw Error("Cannot save here");
      };
    let invoked = false;
    const expected = { return: "returned", fail: "failed", save: "saved", discard: "discarded" }[
      choice
    ];
    const closed = await s.close(() => {
      invoked = true;
      assert.equal(s.read().fileResult?.operation, "close");
      assert.equal(s.read().fileResult?.outcome, expected);
    });
    assert.equal(s.read().fileResult?.outcome, expected);
    assert.equal(closed, choice === "save" || choice === "discard");
    assert.equal(invoked, closed);
    assert.equal(s.read().fileResult?.savedRevision, choice === "save" ? 1 : undefined);
    if (choice === "save")
      assert.equal(decodeModel(await readFile(target)).elements[0].id, "working");
    else assert.deepEqual(await readFile(target), original);
  }
});

test("a first-save destination claimed after the picker preserves the existing bytes and unsaved drawing", async () => {
  const { s, target, folder, settings } = await setup();
  const competitor = encodeModel(newModel("Another writer"));
  const rescue = join(folder, "first-rescue.yaml");
  s.edit(s.read(), add("working"));
  let chosen = false;
  settings.choose = async () => {
    chosen = true;
    return target;
  };
  settings.write = async (request) => {
    assert.ok(chosen, "the native picker has already returned");
    await writeFile(target, competitor, { flag: "wx" });
    return publish(request);
  };
  assert.equal(await s.save(), false);
  assert.equal(s.read().path, null);
  assert.equal(s.read().dirty, true);
  assert.equal(s.read().fileResult?.outcome, "failed");
  assert.equal(await readFile(target, "utf8"), competitor);
  const installed = await inspect(target);
  settings.choose = async () => rescue;
  settings.write = publish;
  assert.equal(await s.save(true), true);
  assert.equal(s.read().fileResult?.operation, "save-as");
  assert.equal(decodeModel(await readFile(rescue)).elements[0].id, "working");
  assert.deepEqual(await inspect(target), installed);
  await recordPublicationEvidence({
    scenario: "foreign destination appeared after first-save chooser",
    checkpoint: "after picker, before native preflight",
    prior: null,
    installed,
    displaced: null,
    workingState: "unsaved until independent recovery save",
    retry: await inspect(rescue),
  });
});

test("after a bound write installs, busy and failed Save As cannot change its verified binding or drop a later edit", async () => {
  const { s, target, folder, settings } = await setup();
  assert.ok(await s.save());
  const original = await inspect(target);
  const occupied = join(folder, "occupied.yaml");
  const occupant = encodeModel(newModel("Pre-existing file"));
  await writeFile(occupied, occupant);
  const afterInstall = barrier(),
    finish = barrier();
  settings.write = (request) =>
    publish({
      ...request,
      checkpoint: async (point) => {
        if (point === "installed") {
          afterInstall.release();
          await finish.until;
        }
      },
    });
  let chooserCalls = 0;
  settings.choose = async () => {
    chooserCalls++;
    return occupied;
  };
  s.edit(s.read(), add("verified"));
  const writes = s.save();
  await afterInstall.until;
  const installed = await inspect(target);
  assert.ok(installed);
  assert.notDeepEqual(installed, original);
  s.edit(s.read(), add("still working"));
  assert.equal(
    await s.save(true),
    false,
    "a committed writer must settle before another target is picked",
  );
  assert.equal(chooserCalls, 0);
  finish.release();
  assert.equal(await writes, true);
  assert.equal(s.read().fileResult?.savedRevision, 1);
  assert.equal(s.read().dirty, true);
  settings.write = publish;
  assert.equal(await s.save(true), false, "the user tried Save As on the occupied target");
  assert.equal(chooserCalls, 1);
  const failedCopy = s.read();
  assert.equal(failedCopy.path, target);
  assert.equal(failedCopy.dirty, true);
  assert.equal(failedCopy.fileRecovery, "save-as");
  assert.equal(failedCopy.fileResult?.outcome, "failed");
  assert.equal(failedCopy.fileResult?.savedRevision, undefined);
  assert.equal(failedCopy.revision, 2);
  assert.deepEqual(await inspect(target), installed);
  assert.equal(await readFile(occupied, "utf8"), occupant);
  const rescue = join(folder, "kept-working.yaml");
  settings.choose = async () => rescue;
  assert.equal(await s.save(true), true);
  assert.equal(s.read().revision, failedCopy.revision);
  assert.equal(s.read().undoLabel, failedCopy.undoLabel);
  assert.equal(s.read().fileResult?.savedRevision, failedCopy.revision);
  assert.deepEqual(await inspect(target), installed);
  assert.deepEqual(
    decodeModel(await readFile(rescue)).elements.map((item) => item.id),
    ["verified", "still working"],
  );
  await recordPublicationEvidence({
    scenario: "failed Save As after old bound writer installed",
    checkpoint: "after native install",
    prior: original,
    installed,
    displaced: null,
    workingState: "later revision stayed dirty; fresh Save As verified without a second edit",
    retry: await inspect(rescue),
  });
});

test("an open candidate that becomes invalid at native install cannot write the working source", async () => {
  const { s, target, b, settings } = await setup();
  assert.ok(await s.save());
  const previous = await readFile(target);
  s.edit(s.read(), add("keep-unsaved"));
  const before = barrier(),
    proceed = barrier();
  settings.decision = async () => "save";
  settings.write = (request) =>
    publish({
      ...request,
      checkpoint: async (point) => {
        if (point === "before") {
          before.release();
          await proceed.until;
        }
      },
    });
  const opened = s.open(b);
  await before.until;
  try {
    await writeFile(b, 'format: "incomplete');
  } finally {
    proceed.release();
  }
  assert.equal(await opened, false);
  assert.equal(s.read().model?.name, "A");
  assert.equal(s.read().model?.elements[0].id, "keep-unsaved");
  assert.equal(s.read().dirty, true);
  assert.equal(s.read().problem, "open");
  assert.match(s.read().message, /file changed before opening/i);
  assert.deepEqual(await readFile(target), previous);
  assert.equal(await readFile(b, "utf8"), 'format: "incomplete');
});

test("disposing a window revokes an outstanding Save As before it can publish a file", async () => {
  const { s, target, settings } = await setup();
  const picker = barrier();
  settings.choose = async () => {
    await picker.until;
    return target;
  };
  const saving = s.save(true);
  s.dispose();
  picker.release();

  assert.equal(await saving, false);
  assert.equal(await inspect(target), null);
  assert.equal(s.read().path, null);
});

test("a completed native publication cannot rebind a disposed window", async () => {
  let watched = 0;
  const { s, target, settings } = await setup({
    watchBound: () => {
      watched++;
      return () => {};
    },
  });
  const installed = barrier();
  const receipt = barrier();
  settings.write = async (request) => {
    const fingerprint = await publish(request);
    installed.release();
    await receipt.until;
    return fingerprint;
  };
  const saving = s.save();
  await installed.until;
  s.dispose();
  receipt.release();

  assert.equal(await saving, false);
  assert.ok(await inspect(target), "do not roll back a file already safely installed");
  assert.equal(watched, 0);
  assert.equal(s.read().path, null);
});

test("disposing a window revokes an Open picker before it can replace the model", async () => {
  const { s, b, settings } = await setup();
  const picker = barrier();
  settings.open = async () => {
    await picker.until;
    return b;
  };
  settings.decision = async () => "discard";
  const opening = s.open();
  s.dispose();
  picker.release();

  assert.equal(await opening, false);
  assert.equal(s.read().model?.name, "A");
});
