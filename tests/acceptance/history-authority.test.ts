import { test } from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { Worker as Thread } from "node:worker_threads";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { newModel, applyIntent, type Model } from "@archie/model/context";
import { encodeModel } from "@archie/model/portable";
import type { EditorPort, View } from "@archie/editor/authority";
import { BrowserAuthority } from "../../apps/web/src/client";
import { desktopPort } from "../../apps/desktop/src/bridge";

// Port-level history suite for ticket #7 (plan R3, Task 7): exercises the
// web worker and desktop IPC authority surfaces with undoLabel/redoLabel and
// undo()/redo(), reusing the harness shape from authoring-authority.spec.ts. The editor
// is not rendered here, so no DOM setup is needed.

type Harness = {
  port: EditorPort;
  load: (m: Model) => Promise<void>;
  close: () => void;
};

function seed(): Model {
  return applyIntent(newModel("Model A"), {
    type: "addElement",
    diagramId: "context",
    element: { id: "shop", name: "Shop platform", kind: "system", responsibility: "Sells goods" },
    position: { x: 100, y: 100 },
    focal: true,
  });
}
function move(x: number, y: number) {
  return {
    type: "moveElement" as const,
    diagramId: "context",
    elementId: "shop",
    position: { x, y },
  };
}
function shopPosition(m: Model) {
  const p = m.diagrams[0].placements.find((pl) => pl.element === "shop");
  return p ? { x: p.x, y: p.y } : null;
}

async function harness(kind: "desktop" | "web", dir: string): Promise<Harness> {
  if (kind === "web") {
    const workerFile = join(dir, "model-worker.cjs");
    await build({
      entryPoints: ["apps/web/src/model.worker.ts"],
      bundle: true,
      platform: "browser",
      format: "iife",
      outfile: workerFile,
    });
    const node = new Thread(resolve("tests/acceptance/worker-adapter.cjs"), {
      workerData: workerFile,
    });
    const adapter = {
      postMessage: (v: unknown) => node.postMessage(v),
      terminate: () => node.terminate(),
      onmessage: undefined as undefined | ((e: { data: unknown }) => void),
      onerror: undefined as undefined | (() => void),
    };
    node.on("message", (data) => adapter.onmessage?.({ data }));
    node.on("error", () => adapter.onerror?.());
    const client = new BrowserAuthority(adapter as unknown as Worker);
    return {
      port: client as EditorPort,
      load: (m: Model) => client.importPortable(new TextEncoder().encode(encodeModel(m))),
      close: () => client.close(),
    };
  }
  const host = fork(resolve("tests/acceptance/desktop-host.ts"), [dir], {
    execArgv: ["--import", "tsx"],
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  let next = 0;
  const pending = new Map<number, { ok: (value: unknown) => void; bad: (error: Error) => void }>(),
    listeners = new Set<(v: View) => void>();
  host.on("message", (m: { id?: number; value?: unknown; error?: string; view?: View }) => {
    if (m.view) {
      for (const l of listeners) l(m.view);
    } else if (m.id) {
      const p = pending.get(m.id)!;
      pending.delete(m.id);
      if (m.error) p.bad(Error(m.error));
      else p.ok(m.value);
    }
  });
  const port = desktopPort(
    (name, ...args) =>
      new Promise((ok, bad) => {
        const id = ++next;
        pending.set(id, { ok, bad });
        host.send({ id, name, args });
      }),
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  );
  return {
    port,
    load: async (m: Model) => {
      await writeFile(join(dir, "Fixture.yaml"), encodeModel(m));
      await port.files!.open();
    },
    close: () => host.kill(),
  };
}

// The full labelled-history sequence, run against either authority surface.
async function steps(h: Harness) {
  await h.load(seed());
  let view = await h.port.read();
  assert.deepEqual(shopPosition(view.model!), { x: 100, y: 100 });
  assert.equal(view.undoLabel, null, "a freshly opened model offers no undo");
  assert.equal(view.redoLabel, null);
  // One completed move becomes one labelled undo entry (scenario 3).
  await h.port.edit(view, move(300, 200));
  view = await h.port.read();
  assert.deepEqual(shopPosition(view.model!), { x: 300, y: 200 });
  assert.equal(view.undoLabel, "Move Shop platform");
  assert.equal(view.redoLabel, null);
  // Undo restores the prior placement, names it for redo, and bumps the revision.
  const revised = view.revision;
  await h.port.undo();
  view = await h.port.read();
  assert.deepEqual(shopPosition(view.model!), { x: 100, y: 100 });
  assert.ok(view.revision > revised, "undo bumps the revision");
  assert.equal(view.undoLabel, null);
  assert.equal(view.redoLabel, "Move Shop platform");
  // Redo reapplies the same move and clears the redo stack again.
  await h.port.redo();
  view = await h.port.read();
  assert.deepEqual(shopPosition(view.model!), { x: 300, y: 200 });
  assert.equal(view.undoLabel, "Move Shop platform");
  assert.equal(view.redoLabel, null);
  // A fresh edit after an undo clears the redo branch (scenario 28).
  await h.port.undo();
  await h.port.edit(await h.port.read(), move(500, 400));
  view = await h.port.read();
  assert.deepEqual(shopPosition(view.model!), { x: 500, y: 400 });
  assert.equal(view.redoLabel, null, "a new edit clears the redo branch");
  // Opening another model resets both histories even though entries existed.
  await h.load(newModel("Model B"));
  view = await h.port.read();
  assert.equal(view.model!.name, "Model B");
  assert.equal(view.undoLabel, null, "the new model starts with fresh histories");
  assert.equal(view.redoLabel, null);
}

test("web: the worker port steps the labelled history", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "Archie-history-worker-")),
    h = await harness("web", dir);
  t.after(() => h.close());
  // With no model open, history commands reject with an explanatory error.
  await assert.rejects(h.port.undo(), /No model is open\./);
  await assert.rejects(h.port.redo(), /No model is open\./);
  await steps(h);
});

test("desktop: the IPC port steps the same labelled history", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "Archie-history-desktop-")),
    h = await harness("desktop", dir);
  t.after(() => h.close());
  await steps(h);
});

test("desktop: undo with no model rejects with an explanatory error", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "Archie-history-nomodel-")),
    h = await harness("desktop", dir);
  t.after(() => h.close());
  await assert.rejects(h.port.undo(), /No model is open\./);
  await assert.rejects(h.port.redo(), /No model is open\./);
});
