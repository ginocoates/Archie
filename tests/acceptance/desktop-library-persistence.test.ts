import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { encodeModel, decodeModel } from "@archie/model/portable";
import type { Model } from "@archie/model/context";

const launch = promisify(execFile);
const electron: string = createRequire(import.meta.url)("electron");
const fixture = resolve("tests/acceptance/desktop-files-fixture.cjs");
const model: Model = {
  format: "archie-model",
  version: 1,
  theme: "archie-light-1",
  name: "Model A",
  focalSystem: null,
  elements: [
    { id: "system-a", kind: "system", name: "System A", responsibility: "Hosts the shop" },
    { id: "app-a", kind: "container", name: "Application A", responsibility: "Runs the shop flow" },
  ],
  relationships: [],
  diagrams: [
    {
      id: "context",
      kind: "context",
      title: "System context",
      scope: null,
      placements: [{ element: "system-a", x: 80, y: 100 }],
      relationships: [],
    },
    {
      // The scoped view G6 drills into: reopening must reveal Application A
      // inside System A (feature desktop-files.feature:42).
      id: "app-a-view",
      kind: "container",
      title: "System A applications",
      scope: { element: "system-a" },
      placements: [{ element: "app-a", x: 80, y: 100 }],
      relationships: [],
    },
  ],
};
const cases = {
  autosave: {
    name: "an autosave of a completed canvas edit lands at the original project file",
    feature: "desktop-files.feature:15",
  },
  saveas: {
    name: "Save As writes the authored model to a new path and keeps the original",
    feature: "desktop-files.feature:25",
  },
  independent: {
    name: "Save As leaves an independent original while edits autosave to the copy",
    feature: "desktop-files.feature:31",
  },
  forget: {
    name: "forget removes the library entry only and leaves the file on disk",
    feature: "desktop-files.feature:36",
  },
  reopen: {
    name: "the library reopens an owned desktop file after a clean close",
    feature: "desktop-files.feature:42",
  },
  storefaults: {
    name: "real store read and remove failures report, keep entries and recover",
    feature: "desktop-files.feature:36 store faults (ticket #6 review)",
  },
  pair: {
    name: "Save As produces an original/copy pair with the same model name and distinguishing paths",
    feature: "desktop-files.feature:25 pair deliverable (ticket #6 review)",
  },
} as const;

// Each scenario runs the shipped desktop entry in a headless Electron process
// against real files inside a fresh tmp user-data dir; the fixture writes the
// evidence JSON on exit. Requires the native helper from pretest:desktop-files.
for (const [key, scenario] of Object.entries(cases)) {
  test(scenario.name, async () => {
    const folder = await mkdtemp(join(tmpdir(), "archie-6-files-"));
    const modelPath = join(folder, "Model A.yaml");
    const copyPath = join(folder, "Model A Copy.yaml");
    const yaml = encodeModel(model);
    const originalBytes = key === "independent" ? yaml : null;
    try {
      await writeFile(modelPath, yaml);
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      await launch(electron, ["--headless", "--user-data-dir=" + folder, fixture, folder, key], {
        env,
        timeout: 30_000,
      });
      const evidence = JSON.parse(await readFile(join(folder, "files.json"), "utf8"));
      assert.equal(
        evidence.error,
        undefined,
        `Desktop fixture failed while checking ${scenario.feature}`,
      );
      if (key === "autosave") {
        assert.equal(evidence.dirty, false);
        assert.equal(evidence.phase, "ready");
        const saved = decodeModel(await readFile(modelPath, "utf8"));
        assert.ok(saved.elements.some((e) => e.name === "Renamed System A"));
        assert.ok(!saved.elements.some((e) => e.name === "System A"));
      } else if (key === "saveas") {
        const original = decodeModel(yaml);
        assert.deepEqual(decodeModel(await readFile(copyPath, "utf8")), original);
        // Save As leaves the original untouched.
        assert.deepEqual(decodeModel(await readFile(modelPath, "utf8")), original);
        // Review addition: an occupied destination is reported without moving
        // the binding, and an explicit Save As retry elsewhere recovers.
        assert.match(evidence.occupied.message, /already exists/);
        assert.ok(evidence.occupied.path.endsWith("Model A Copy.yaml"));
        assert.ok(evidence.recovered.endsWith("Model A Fresh.yaml"));
        const fresh = decodeModel(await readFile(join(folder, "Model A Fresh.yaml"), "utf8"));
        assert.deepEqual(fresh, original);
      } else if (key === "storefaults") {
        assert.equal(evidence.readFault, "Couldn't load recent drawings");
        assert.deepEqual(evidence.recovered, ["Model A"]);
        assert.match(evidence.removeFault, /the entry was kept/);
        assert.deepEqual(evidence.afterRemove, []);
        // The model file itself is untouched by store faults.
        assert.deepEqual(decodeModel(await readFile(modelPath, "utf8")), decodeModel(yaml));
      } else if (key === "pair") {
        assert.deepEqual(evidence.listed.map((e: { name: string }) => e.name).sort(), [
          "Model A",
          "Model A",
        ]);
        const paths = evidence.listed.map((e: { path: string }) => e.path).sort();
        assert.ok(paths.some((p: string) => p.endsWith("/Model A.yaml")));
        assert.ok(paths.some((p: string) => p.endsWith("/Model A Copy.yaml")));
        // Review deliverable: the original/copy pair screenshots outlive the
        // tmp profile.
        await mkdir(resolve(".scratch/archie-6-shots/pair"), { recursive: true });
        for (const shot of ["pair-saved", "pair-recent"])
          await copyFile(
            join(folder, shot + ".png"),
            join(resolve(".scratch/archie-6-shots/pair"), shot + ".png"),
          );
      } else if (key === "independent") {
        assert.equal(await readFile(modelPath, "utf8"), originalBytes);
        const copy = decodeModel(await readFile(copyPath, "utf8"));
        assert.ok(copy.elements.some((e) => e.name === "Renamed System A"));
        assert.ok(!copy.elements.some((e) => e.name === "System A"));
        assert.ok(decodeModel(await readFile(modelPath, "utf8")).elements[0].name === "System A");
      } else if (key === "forget") {
        assert.deepEqual(
          evidence.before.map((e: { name: string }) => e.name),
          ["Model A"],
        );
        assert.deepEqual(evidence.after, []);
        // G1 regression: a subsequent autosave of the bound model must not
        // re-remember the forgotten path.
        assert.deepEqual(evidence.afterAutosave, []);
        const canonical = await realpath(modelPath);
        const stored: { path: string }[] = JSON.parse(
          await readFile(join(folder, "library.json"), "utf8"),
        );
        assert.ok(!stored.some((e) => e.path === canonical));
        const saved = decodeModel(await readFile(modelPath, "utf8"));
        assert.ok(saved.elements.some((e) => e.name === "Renamed System A"));
        assert.deepEqual(
          saved.diagrams.map((d) => d.id),
          ["context", "app-a-view"],
        );
      } else if (key === "reopen") {
        assert.deepEqual(
          evidence.listed.map((e: { name: string }) => e.name),
          ["Blank", "Model A"],
        );
        assert.equal(evidence.name, "Model A");
        // G6: the reopen evidence drills into System A and finds the saved
        // Application A on its scoped view.
        assert.deepEqual(evidence.drilled, { owner: "System A", reveals: ["Application A"] });
      }
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
}

// R5 Task 3 journeys: two independent shipped-process runs share one private
// profile, with the external network blocked. Each process writes its evidence
// JSON on exit; screenshots are preserved in .scratch before the profile goes.
async function runElectron(folder: string, scenario: string) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  await launch(electron, ["--headless", "--user-data-dir=" + folder, fixture, folder, scenario], {
    env,
    timeout: 45_000,
  });
  const evidence = JSON.parse(await readFile(join(folder, "files.json"), "utf8"));
  assert.equal(evidence.error, undefined, scenario + " failed: " + evidence.error);
  assert.deepEqual(evidence.blocked, [], scenario + " used the external network");
  return evidence;
}

const shotsDir = resolve(".scratch/archie-6-shots/cold");

test("a second offline process reopens a remembered drawing through Open Recent", async () => {
  const folder = await mkdtemp(join(tmpdir(), "archie-6-cold-"));
  const modelPath = join(folder, "Model A.yaml");
  try {
    await writeFile(modelPath, encodeModel(model));
    await mkdir(shotsDir, { recursive: true });
    // Process 1: normal file flow leaves durable history, then quits fully.
    const first = await runElectron(folder, "cold-save");
    assert.equal(first.opened, true);
    const canonical = await realpath(modelPath);
    const stored: { path: string }[] = JSON.parse(
      await readFile(join(folder, "library.json"), "utf8"),
    );
    assert.ok(
      stored.some((e) => e.path === canonical),
      "history was not durable",
    );
    // Process 2: same profile, no model path, network blocked.
    const second = await runElectron(folder, "cold-reopen");
    assert.deepEqual(second.initial, { model: true, path: null, dirty: false });
    assert.ok(second.listed.includes("Model A"));
    assert.equal(second.name, "Model A");
    assert.equal(second.path, canonical);
    assert.deepEqual(second.placement, { element: "system-a", x: 80, y: 100 });
    assert.deepEqual(second.drilled, { owner: "System A", reveals: ["Application A"] });
    for (const shot of ["launch", "menu", "recent", "child"])
      await copyFile(
        join(folder, `cold-reopen-${shot}.png`),
        join(shotsDir, `cold-reopen-${shot}.png`),
      );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a forgotten drawing stays forgotten across a cold offline relaunch", async () => {
  const folder = await mkdtemp(join(tmpdir(), "archie-6-cold-"));
  const modelPath = join(folder, "Model A.yaml");
  try {
    await writeFile(modelPath, encodeModel(model));
    await mkdir(shotsDir, { recursive: true });
    // Process 1: open A, remove the active entry through the menu, edit and
    // let the original file autosave, then quit.
    const first = await runElectron(folder, "forget-open");
    assert.deepEqual(first.afterRemove, []);
    assert.deepEqual(first.afterAutosave, []);
    const canonical = await realpath(modelPath);
    const stored: { path: string }[] = JSON.parse(
      await readFile(join(folder, "library.json"), "utf8"),
    );
    assert.ok(!stored.some((e) => e.path === canonical), "the removal did not persist");
    const saved = decodeModel(await readFile(modelPath, "utf8"));
    assert.ok(saved.elements.some((e) => e.name === "Renamed System A"));
    // Process 2: relaunch offline with the same profile and no path.
    const second = await runElectron(folder, "forget-cold");
    assert.deepEqual(second.initial, { model: true, path: null, dirty: false });
    // Before opening any file the removed drawing is absent in the real menu.
    assert.equal(second.emptyItem, "No recent drawings");
    // The explicit native Open may register A again; the file and drawing
    // survive and drill into the saved content (process 1 renamed the system).
    assert.equal(second.name, "Model A");
    assert.equal(second.path, canonical);
    assert.deepEqual(second.placement, { element: "system-a", x: 80, y: 100 });
    assert.deepEqual(second.drilled, {
      owner: "Renamed System A",
      reveals: ["Application A"],
    });
    for (const shot of ["launch", "empty", "child"])
      await copyFile(
        join(folder, `forget-cold-${shot}.png`),
        join(shotsDir, `forget-cold-${shot}.png`),
      );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
