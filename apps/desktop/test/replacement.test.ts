import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rename, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  inspect,
  ChangedBoundFile,
  publish,
  reconcile,
  UncertainSave,
  type Checkpoint,
  type SaveRequest,
} from "../src/files";
import { newModel } from "@archie/model/context";
import { encodeModel, decodeModel } from "@archie/model/portable";
import { recordPublicationEvidence } from "./publication-evidence";
const first = encodeModel(newModel("Verified N"));
const next = encodeModel(newModel("Edited N+1"));
function independentlyRead(path: string) {
  return execFileSync(
    process.execPath,
    ["-e", "process.stdout.write(require('node:fs').readFileSync(process.argv[1]))", path],
    { encoding: "utf8" },
  );
}
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "archie-test-"));
  const target = join(dir, "Drawing Ω.yaml");
  const request: SaveRequest = {
    target,
    locks: join(dir, "locks"),
    bytes: first,
    baseline: null,
    current: () => true,
    onCommit: () => {},
  };
  return { dir, target, request };
}
test("native first publication installs complete authored bytes and an explicit replacement reopens as the next revision", async () => {
  const { target, request } = await fixture();
  const baseline = await publish(request);
  assert.deepEqual(await inspect(target), baseline);
  assert.equal(decodeModel(independentlyRead(target)).name, "Verified N");
  const receipt = await publish({ ...request, baseline, bytes: next });
  assert.equal(decodeModel(independentlyRead(target)).name, "Edited N+1");
  assert.deepEqual(await inspect(target), receipt);
});
for (const mode of ["first", "bound"] as const) {
  for (const fault of [
    "stage",
    "write",
    "flush",
    "before",
    "installed",
    "verified",
    "synced",
  ] as Checkpoint[]) {
    test(mode + " save interrupted at " + fault, async () => {
      const { target, request } = await fixture();
      const baseline = mode === "bound" ? await publish(request) : null;
      const fail: SaveRequest = {
        ...request,
        baseline,
        bytes: next,
        checkpoint: async (at) => {
          if (at === fault) throw Error("injected failure");
        },
      };
      let failure: unknown;
      try {
        await publish(fail);
      } catch (e) {
        failure = e;
      }
      assert.ok(failure instanceof Error);
      if (failure instanceof UncertainSave) {
        assert.ok(["installed", "verified", "synced"].includes(fault));
        assert.equal(decodeModel(independentlyRead(target)).name, "Edited N+1");
        if (baseline) {
          assert.deepEqual(await inspect(failure.backup), baseline);
          assert.equal(decodeModel(independentlyRead(failure.backup)).name, "Verified N");
        }
        assert.deepEqual(await reconcile(failure), await inspect(target));
      } else {
        assert.deepEqual(await inspect(target), baseline);
        if (baseline) assert.equal(independentlyRead(target), first);
        const receipt = await publish({ ...request, baseline, bytes: next });
        assert.deepEqual(await inspect(target), receipt);
      }
    });
  }
}
test("exchange preserves the actual external file displaced between preflight and replacement", async () => {
  const { dir, target, request } = await fixture();
  const baseline = await publish(request);
  const foreign = join(dir, "external.yaml");
  await writeFile(foreign, "Another program's bytes");
  const externalIdentity = await inspect(foreign);
  let uncertainty: unknown;
  try {
    await publish({
      ...request,
      baseline,
      bytes: next,
      checkpoint: async (point) => {
        if (point === "before") await rename(foreign, target);
      },
    });
  } catch (e) {
    uncertainty = e;
  }
  assert.ok(uncertainty instanceof UncertainSave);
  assert.deepEqual(await inspect(uncertainty.backup), externalIdentity);
  assert.equal(independentlyRead(uncertainty.backup), "Another program's bytes");
  await assert.rejects(reconcile(uncertainty));
  assert.equal(independentlyRead(target), next);
  await recordPublicationEvidence({
    scenario: "external writer replaced bound target during exchange",
    checkpoint: "before native exchange",
    prior: baseline,
    installed: await inspect(target),
    displaced: await inspect(uncertainty.backup),
    workingState: "unresolved; installed and displaced bytes retained",
  });
});

test("competing bound saves take the same native lock and the stale baseline cannot overwrite the winner", async () => {
  const { target, request } = await fixture();
  const baseline = await publish(request);
  let staged!: () => void;
  let release!: () => void;
  const stageReached = new Promise<void>((resolve) => {
    staged = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const winning = publish({
    ...request,
    baseline,
    bytes: next,
    checkpoint: async (point) => {
      if (point === "before") {
        staged();
        await released;
      }
    },
  });
  await stageReached;
  const stale = assert.rejects(
    publish({ ...request, baseline, bytes: encodeModel(newModel("Stale writer")) }),
    ChangedBoundFile,
  );
  release();
  await winning;
  await stale;
  assert.equal(decodeModel(independentlyRead(target)).name, "Edited N+1");
});

test("an external winner created after first-save preflight is not replaced", async () => {
  const { target, request } = await fixture();
  let external: Awaited<ReturnType<typeof inspect>> = null;
  await assert.rejects(
    publish({
      ...request,
      checkpoint: async (point) => {
        if (point !== "before") return;
        await writeFile(target, next, { flag: "wx" });
        external = await inspect(target);
      },
    }),
    /another file occupies/i,
  );
  assert.ok(external);
  assert.deepEqual(await inspect(target), external);
  assert.equal(independentlyRead(target), next);
  await recordPublicationEvidence({
    scenario: "external writer won after first-save preflight",
    checkpoint: "before native create",
    prior: null,
    installed: await inspect(target),
    displaced: null,
    workingState: "direct native create refused; competing bytes unchanged",
  });
});
