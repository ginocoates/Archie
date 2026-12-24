import test from "node:test";
import assert from "node:assert/strict";
import { fork, execFileSync, type ChildProcess } from "node:child_process";
import { mkdtemp, readdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { decodeModel } from "@archie/model/portable";
import { inspect } from "../src/files";
import { recordPublicationEvidence } from "./publication-evidence";
function start(...args: string[]) {
  return fork(join(__dirname, "publisher-child.ts"), args, {
    execArgv: ["--import", "tsx"],
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
}
async function exitOf(child: ChildProcess) {
  const [code] = await once(child, "exit");
  return code;
}
function independent(path: string) {
  return decodeModel(
    execFileSync(process.execPath, [
      "-e",
      "process.stdout.write(require('node:fs').readFileSync(process.argv[1]))",
      path,
    ]),
  );
}
for (const mode of ["first", "bound"])
  for (const checkpoint of ["stage", "write", "flush", "before", "installed", "verified", "synced"])
    test(mode + " process killed at " + checkpoint, { timeout: 15000 }, async () => {
      const dir = await mkdtemp(join(tmpdir(), "archie-kill-")),
        locks = join(dir, "locks"),
        target = join(dir, "Context Ω.yaml");
      if (mode === "bound")
        assert.equal(await exitOf(start(target, locks, "first", "none", "N")), 0);
      const prior = await inspect(target);
      const child = start(target, locks, mode, checkpoint, "N+1");
      const done = once(child, "exit");
      const [report] = await Promise.race([
        once(child, "message"),
        done.then(() => {
          throw Error("Publisher stopped before barrier");
        }),
      ]);
      assert.equal(report.checkpoint, checkpoint);
      assert.match(report.expectedDigest, /^[a-f0-9]{64}$/);
      child.kill("SIGKILL");
      await done;
      const crossedInstall = ["installed", "verified", "synced"].includes(checkpoint);
      const installed = await inspect(target);
      let displaced = null;
      if (crossedInstall) {
        assert.ok(installed);
        assert.notDeepEqual(installed, prior);
        assert.equal(
          installed.digest,
          report.expectedDigest,
          "every published byte matches the killed writer's payload",
        );
        const model = independent(target);
        assert.equal(model.name, "N+1");
        assert.equal(model.diagrams[0].placements[0].x, 308);
        if (prior) {
          const recovery = (await readdir(dir)).find((p) => p.startsWith(".archie-save-"))!;
          const backup = join(
            dir,
            recovery,
            process.platform === "win32" ? "previous.yaml" : "candidate.yaml",
          );
          displaced = await inspect(backup);
          assert.deepEqual(displaced, prior);
          assert.equal(independent(backup).name, "N");
        }
      } else {
        assert.deepEqual(installed, prior);
        if (prior) assert.equal(independent(target).name, "N");
      }
      assert.equal(
        await exitOf(
          start(target, locks, (await inspect(target)) ? "bound" : "first", "none", "Retry"),
        ),
        0,
      );
      assert.equal(independent(target).name, "Retry");
      await recordPublicationEvidence({
        scenario: mode + " process killed",
        checkpoint,
        prior,
        installed,
        displaced,
        workingState: "publisher terminated; retry verified",
        retry: await inspect(target),
      });
    });
test(
  "competing first saves through equivalent parent paths choose one complete winner",
  { timeout: 10000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "archie-race-"));
    const alias = dir + "-alias";
    await symlink(dir, alias, process.platform === "win32" ? "junction" : "dir");
    const names = ["A", "B"];
    const results = await Promise.all(
      [dir, alias].map((path, i) =>
        exitOf(start(join(path, "Model.yaml"), join(dir, "locks"), "first", "none", names[i])),
      ),
    );
    assert.deepEqual([...results].sort(), [0, 1]);
    assert.equal(independent(join(dir, "Model.yaml")).name, names[results.indexOf(0)]);
  },
);
