import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { launchPath } from "../src/launch";
test("desktop resolves local file-open arguments and ignores flags and unrelated documents", () => {
  const cwd = process.cwd();
  assert.equal(
    launchPath(["Archie", "--trace", "Group Ω.archie.yaml"], cwd),
    resolve(cwd, "Group Ω.archie.yaml"),
  );
  assert.equal(launchPath(["Archie", "--flag.yaml", "README.md"], cwd), undefined);
});
