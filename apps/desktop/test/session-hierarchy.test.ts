// Ticket #8 (plan R9, N2): the expandable add and its session-layer history.
// Under N2 addElement auto-creates the scoped child diagram for an expandable
// kind as ONE undoable changeset, so these tests prove the recorded add (element
// + view) undoes, redoes and autosaves as a single unit. Recording is
// unconditional (session.ts, model.worker.ts); these prove the invariants D1
// depends on. The separate expandElement intent now only serves legacy elements
// that predate the auto-create rule, which a session built from addElement
// cannot produce, so the hierarchy history is exercised through the add itself.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, realpath, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DesktopSession, AUTOSAVE_DELAY_MS } from "../src/session";
import { publish, readBound, type SaveRequest } from "../src/files";
import { newModel, applyIntent, childDiagramId, type Intent } from "@archie/model/context";
import { describeIntent } from "@archie/model/history";
import { decodeModel } from "@archie/model/portable";

const addSystem = (id: string, name: string, focal = false): Intent => ({
  type: "addElement",
  diagramId: "context",
  element: { id, name, kind: "system", responsibility: "Delivers a business capability" },
  position: { x: 420, y: 260 },
  focal,
});

// Controllable timer: no case arms a real 1 s autosave timer (same pattern as
// session.test.ts).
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
async function setup() {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "archie-hierarchy-session-"))),
    target = join(folder, "Expansion.yaml");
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
    updated: () => {},
  });
  await s.create("A");
  return { s, folder, target, settings, clock };
}
async function until(check: () => boolean | Promise<boolean>, message = "condition never reached") {
  for (let i = 0; i < 500; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(message);
}

test("an expandable add creates the containers view with the element, bumps the revision and marks the model dirty", async () => {
  const { s } = await setup();
  const before = s.read();
  assert.equal(before.model!.diagrams.length, 1, "a fresh model has only the context view");
  s.edit(s.read(), addSystem("system-a", "System A", true));
  const after = s.read();
  assert.equal(after.model!.diagrams.length, 2, "the expandable add gains the containers view");
  const view = after.model!.diagrams.find((d) => d.id === "containers-system-a")!;
  assert.ok(view, "the deterministic id is containers-<elementId> while free");
  assert.equal(view.kind, "container");
  assert.equal(view.title, "System A containers");
  assert.deepEqual(view.scope, { element: "system-a" });
  assert.deepEqual(view.placements, []);
  assert.deepEqual(view.relationships, []);
  assert.ok(after.revision > before.revision, "the edit bumps the revision");
  assert.equal(after.dirty, true, "the edit marks the model dirty");
  assert.equal(after.model!.elements.length, 1, "the add creates exactly one element");
});

test("the expandable add is recorded as one labelled undo entry", async () => {
  const { s } = await setup();
  s.edit(s.read(), addSystem("system-a", "System A", true));
  assert.equal(s.read().undoLabel, "Add System A");
  assert.equal(s.read().redoLabel, null, "a recorded edit clears the redo branch");
});

test("undo removes the element and its view together and redo restores both", async () => {
  const { s } = await setup();
  const pristine = structuredClone(s.read().model);
  s.edit(s.read(), addSystem("system-a", "System A", true));
  assert.equal(s.read().model!.diagrams.length, 2);
  s.undo();
  assert.deepEqual(s.read().model, pristine, "undo restores the pre-add model exactly");
  assert.equal(s.read().redoLabel, "Add System A");
  s.redo();
  assert.equal(s.read().model!.diagrams.length, 2, "redo restores the element and the view");
  assert.equal(s.read().model!.elements.length, 1);
  assert.equal(s.read().undoLabel, "Add System A");
  assert.equal(s.read().redoLabel, null);
});

test("a new edit after an undone expandable add clears the redo branch: redo is a no-op and the undone state never resurfaces", async () => {
  const { s } = await setup();
  s.edit(s.read(), addSystem("system-a", "System A", true));
  s.undo();
  assert.equal(s.read().redoLabel, "Add System A");
  // A fresh recorded edit clears the redo branch (history.ts), so the
  // pre-add snapshot can never resurface through redo.
  s.edit(s.read(), {
    type: "addElement",
    diagramId: "context",
    element: { id: "auditor", name: "Auditor", kind: "person", responsibility: "Checks the books" },
    position: { x: 125, y: 275 },
    focal: false,
  });
  assert.equal(s.read().redoLabel, null, "the new edit cleared the redo branch");
  const current = structuredClone(s.read().model);
  const revision = s.read().revision;
  s.redo();
  assert.deepEqual(s.read().model, current, "redo is a no-op; nothing resurfaces");
  assert.equal(s.read().revision, revision, "a no-op redo does not bump the revision");
});

test("the expandable add and a later child add undo step by step", async () => {
  const { s } = await setup();
  s.edit(s.read(), addSystem("system-a", "System A", true));
  const viewId = childDiagramId(s.read().model!, "system-a");
  assert.ok(viewId, "the auto-created view resolves by scope");
  s.edit(s.read(), {
    type: "addElement",
    diagramId: viewId!,
    element: {
      id: "application-a",
      name: "Application A",
      kind: "container",
      responsibility: "Serves the API",
    },
    position: { x: 150, y: 200 },
    focal: false,
  });
  // application-a is a container, so its add also auto-created a components view.
  s.undo();
  assert.equal(s.read().model!.elements.length, 1, "the container is gone");
  assert.equal(s.read().model!.diagrams.length, 2, "the system's view remains");
  s.undo();
  assert.equal(s.read().model!.diagrams.length, 1, "the view closes — only the context remains");
  assert.equal(s.read().undoLabel, null, "both entries are undone");
});

test("addArrow and editArrow carry the protocol and an author-chosen id; a blank protocol is omitted", async () => {
  const { s } = await setup();
  s.edit(s.read(), addSystem("system-a", "System A", true));
  s.edit(s.read(), addSystem("system-b", "System B"));
  s.edit(s.read(), {
    type: "addArrow",
    diagramId: "context",
    arrow: {
      id: "relationship-a",
      source: "system-a",
      target: "system-b",
      label: "Writes data",
      protocol: "HTTPS",
    },
  });
  const rel = s.read().model!.relationships.find((r) => r.id === "relationship-a")!;
  assert.equal(rel.protocol, "HTTPS", "the author-chosen id and protocol pass through");
  // editArrow replaces the whole arrow object: a rewrite without the protocol
  // drops it, exactly as the editor's full-object replacement does.
  s.edit(s.read(), {
    type: "editArrow",
    diagramId: "context",
    arrow: {
      id: "relationship-a",
      source: "system-a",
      target: "system-b",
      label: "Writes records",
    },
  });
  const edited = s.read().model!.relationships.find((r) => r.id === "relationship-a")!;
  assert.equal(edited.protocol, undefined, "a replacement without the protocol drops it");
  // Blank protocol is omission, never an empty string: an arrow created
  // without the field carries no protocol key at all.
  s.edit(s.read(), {
    type: "addArrow",
    diagramId: "context",
    arrow: { id: "relationship-b", source: "system-b", target: "system-a", label: "" },
  });
  const plain = s.read().model!.relationships.find((r) => r.id === "relationship-b")!;
  assert.equal("protocol" in plain, false, "a blank protocol is omitted, never empty");
});

test("a bound expandable add re-arms autosave like any recorded edit and persists through it", async () => {
  const { s, target, clock, settings } = await setup();
  s.edit(s.read(), addSystem("system-a", "System A", true));
  assert.ok(await s.save());
  const real = settings.write;
  const written: SaveRequest[] = [];
  settings.write = async (r) => {
    written.push(r);
    return real(r);
  };
  // A subsequent recorded edit re-arms the autosave timer and persists the
  // hierarchy it belongs to.
  const viewId = childDiagramId(s.read().model!, "system-a")!;
  s.edit(s.read(), {
    type: "addElement",
    diagramId: viewId,
    element: {
      id: "application-a",
      name: "Application A",
      kind: "container",
      responsibility: "Serves the API",
    },
    position: { x: 150, y: 200 },
    focal: false,
  });
  const pending = clock.pending();
  assert.ok(pending.length >= 1, "the edit re-arms the autosave timer");
  assert.equal(pending[pending.length - 1].ms, AUTOSAVE_DELAY_MS);
  pending[pending.length - 1].fn();
  await until(async () => written.length === 1, "the autosave never wrote");
  await until(() => s.read().dirty === false, "the autosave never settled");
  const saved = decodeModel(await readFile(target, "utf8"));
  const view = saved.diagrams.find((d) => d.id === "containers-system-a");
  assert.ok(view, "the auto-created view persists through the autosave");
  assert.equal(view.title, "System A containers");
});

test("describeIntent names the expansion from the pre-edit model", () => {
  const model = applyIntent(newModel("A"), addSystem("system-a", "System A", true));
  assert.equal(
    describeIntent(model, { type: "expandElement", diagramId: "context", elementId: "system-a" }),
    "Expand System A",
  );
});
