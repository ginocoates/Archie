import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { decodeModel } from "@archie/model/portable";

const launch = promisify(execFile);
const electron: string = createRequire(import.meta.url)("electron");
const fixture = resolve("tests/acceptance/desktop-quit-fixture.cjs");
const cases = {
  clean: "a single quit after a verified save exits with the drawing intact",
  interrupted: "a nested quit cannot leave a live editor authorised to lose subsequent edits",
  save: "dirty quit saves before exiting",
  discard: "dirty quit with confirmed discard exits without saving",
  "window-close": "closing the window also requires a dirty decision",
  return: "Return keeps the drawing editable and a later quit saves newer edits",
  cancel: "cancelling the quit save keeps edits and a later quit checks again",
  failed: "a failed quit save protects occupied bytes and a later quit checks again",
} as const;

for (const [scenario, title] of Object.entries(cases)) {
  test(title, async () => {
    const folder = await mkdtemp(join(tmpdir(), "archie-quit-"));
    try {
      const occupied = join(folder, "occupied.yaml");
      await writeFile(occupied, "other author's file");
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      await launch(
        electron,
        ["--headless", "--user-data-dir=" + folder, fixture, folder, scenario],
        {
          env,
          timeout: 20000,
        },
      );
      const result = JSON.parse(await readFile(join(folder, "quit.json"), "utf8"));
      const retry = ["return", "cancel", "failed"].includes(scenario);
      assert.deepEqual(result, {
        finalQuit: true,
        closed: true,
        returnedToWelcome: false,
        prompted: ["clean", "interrupted"].includes(scenario) ? 0 : retry ? 2 : 1,
        decisions: [],
        destinations: [],
      });
      assert.equal(await readFile(occupied, "utf8"), "other author's file");
      const saved = readFile(join(folder, "Quit Ω.archie.yaml"));
      if (scenario === "discard" || scenario === "window-close") {
        await assert.rejects(saved, { code: "ENOENT" });
      } else {
        const model = decodeModel(await saved);
        assert.equal(model.name, "Quit probe");
        assert.deepEqual(
          model.elements.map((e) => e.id),
          retry ? ["before-quit", "after-return"] : ["before-quit"],
        );
      }
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
}
