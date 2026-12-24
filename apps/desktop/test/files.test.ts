import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publish, inspect } from "../src/files";
test("first save preserves a destination created after the picker closed", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "archie-sentinel-"));
  const target = join(folder, "Model A.yaml");
  await writeFile(target, "Owned by the other writer");
  const original = await inspect(target);
  await assert.rejects(
    publish({
      target,
      bytes: "My model",
      baseline: null,
      locks: folder,
      current: () => true,
      onCommit: () => {},
    }),
  );
  assert.deepEqual(await inspect(target), original);
  assert.equal(await readFile(target, "utf8"), "Owned by the other writer");
});
