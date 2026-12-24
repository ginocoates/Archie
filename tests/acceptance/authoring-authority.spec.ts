import { test } from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { Worker as Thread } from "node:worker_threads";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { createElement } from "react";
import { newModel, applyIntent, type Model } from "@archie/model/context";
import { encodeModel, decodeModel } from "@archie/model/portable";
import { ContextEditor } from "@archie/editor/context";
import type { EditorPort, View } from "@archie/editor/authority";
import { BrowserAuthority } from "../../apps/web/src/client";
import { desktopPort } from "../../apps/desktop/src/bridge";
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost",
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "HTMLInputElement",
  "MutationObserver",
  "requestAnimationFrame",
] as const)
  Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
Object.defineProperty(globalThis, "matchMedia", {
  value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
});
Object.defineProperty(globalThis, "CSS", {
  configurable: true,
  value: {
    escape: (value: string) =>
      Array.from(value, (character) => "\\" + character.codePointAt(0)!.toString(16) + " ").join(
        "",
      ),
  },
});
dom.window.Element.prototype.scrollIntoView = () => undefined;
dom.window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
dom.window.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
async function harness(kind: "desktop" | "web", dir: string) {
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
  const saveCalls: string[] = [];
  const port = desktopPort(
    (name, ...args) =>
      new Promise((ok, bad) => {
        const id = ++next;
        pending.set(id, { ok, bad });
        if (name === "archie:save") saveCalls.push(JSON.stringify(args));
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
    saveCalls,
    load: async (m: Model) => {
      await writeFile(join(dir, "Fixture.yaml"), encodeModel(m));
      await port.files!.open();
    },
    close: () => host.kill(),
  };
}
for (const kind of ["desktop", "web"] as const)
  test(kind + " authoring through shared controls and the edition's authority", async (t) => {
    const ui = await import("@testing-library/react"),
      dir = await mkdtemp(join(tmpdir(), "Archie-authoring-")),
      h = await harness(kind, dir);
    t.after(() => {
      ui.cleanup();
      h.close();
    });
    const screen = ui.render(createElement(ContextEditor, { port: h.port }));
    const click = (label: string) =>
      ui.fireEvent.click(screen.getByRole("button", { name: label }));
    const field = (label: string, value: string) =>
      ui.fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
    const wait = ui.waitFor;
    const card = (id: string) => {
      const el = document.querySelector<HTMLElement>('[data-element="' + id + '"]');
      if (!el) throw Error("Missing card " + id);
      return el;
    };
    // Click-to-add (archie #8, N1): the palette click commits the element
    // immediately with its kind default and auto-generated id; the real name,
    // responsibility and position are then set directly in Properties. Returns the new element's id (suggestedId, not a name slug).
    async function add(tool: string, name: string, description: string, x: number) {
      const before = new Set((await h.port.read()).model!.elements.map((e) => e.id));
      click(tool);
      await screen.findByLabelText("Name", { exact: true });
      field("Name", name);
      field("Responsibility", description);
      field("X", String(x));
      field("Y", "215");
      ui.fireEvent.blur(screen.getByLabelText("Y", { exact: true }));
      // The last field blur commits the draft; wait for the accepted write.
      // The check throws a plain Error instead of asserting on the DOM node:
      // node:assert would diff the element through React's fiber expandos
      // (depth-1000 inspect → O(N²) Myers diff), which OOM-kills the run.
      await wait(() => {
        if (
          screen.getByLabelText("Y", { exact: true }).closest("form")?.getAttribute("aria-busy") !==
          "false"
        )
          throw Error("draft still open");
      });
      const added = (await h.port.read()).model!.elements.filter((e) => !before.has(e.id));
      assert.equal(added.length, 1);
      return added[0].id;
    }
    // Select the source before arming the Arrow tool, then commit at the
    // target and set the label through Properties.
    async function arrow(from: string, to: string, label: string) {
      const before = document.querySelectorAll("path[marker-end]").length;
      ui.fireEvent.click(card(from));
      click("Arrow");
      ui.fireEvent.click(card(to));
      await wait(() => assert.ok(document.querySelectorAll("path[marker-end]").length > before));
      await screen.findByLabelText("Label", { exact: true });
      field("Label", label);
      ui.fireEvent.blur(screen.getByLabelText("Label", { exact: true }));
      await wait(() => {
        assert.ok(
          [...document.querySelectorAll("[data-arrow]")].some((n) =>
            n.getAttribute("aria-label")?.endsWith(label),
          ),
        );
        assert.equal(
          screen.getByLabelText("Label", { exact: true }).closest("form")?.ariaBusy,
          "false",
        );
      });
    }
    await screen.findByRole("button", { name: "Create model" });
    click("Create model");
    click("Create");
    await screen.findByText("Enter a model name.");
    field("Model name", "Model A");
    click("Create");
    await screen.findByText("Add a person or software system");
    assert.equal(document.querySelectorAll("[data-element]").length, 0);
    const personId = await add("Person", "Person A", "Submits requests", 150);
    const systemAId = await add("Software system", "System A", "Handles requests", 500);
    const systemBId = await add("Software system", "System B", "Provides a service", 850);
    await arrow(personId, systemAId, "Uses the system");
    await arrow(systemAId, systemBId, "Requests a service");
    const accepted = await h.port.read();
    assert.deepEqual(
      accepted.model!.diagrams[0].placements.map((p) => p.x),
      [150, 500, 850],
    );
    assert.equal(accepted.model!.focalSystem, systemAId);
    assert.equal(document.querySelectorAll("path[marker-end]").length, 2);
    if (kind === "desktop") {
      // Write an explicit portable handoff via the native File menu.
      // The selected arrow has a queued paint/focus handoff. Let that handoff
      // finish before focusing File, so it cannot dismiss the new menu.
      await ui.act(async () => {
        await new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        );
      });
      await ui.act(async () => {
        screen.getByRole("button", { name: "File" }).focus();
        click("File");
      });
      const save = await screen.findByRole("menuitem", { name: "Save As…" });
      await wait(() => assert.equal((save as HTMLButtonElement).disabled, false));
      await ui.act(async () => {
        save.focus();
        ui.fireEvent.click(save);
        await h.port.read();
      });
      assert.deepEqual(h.saveCalls, ["[true]"]);
      await wait(
        async () => {
          const saved = await h.port.read();
          assert.equal(saved.fileResult?.outcome, "saved", saved.message);
          assert.equal(saved.dirty, false);
        },
        { timeout: 5000 },
      );
      const bytes = await readFile(join(dir, "Authored Ω.archie.yaml"));
      assert.deepEqual(decodeModel(bytes), accepted.model);
      const web = await harness("web", dir);
      try {
        await (web.port as BrowserAuthority).importPortable(bytes);
        assert.deepEqual((await web.port.read()).model, accepted.model);
      } finally {
        web.close();
      }
    }
    const seed = applyIntent(newModel("Model A"), {
      type: "addElement",
      diagramId: "context",
      element: {
        id: "system-a",
        name: "System A",
        kind: "system",
        responsibility: "Handles requests",
      },
      position: { x: 320, y: 200 },
      focal: true,
    });
    seed.diagrams.push({
      id: "second",
      title: "Second drawing",
      kind: "landscape",
      placements: [],
      relationships: [],
    });
    await ui.act(async () => {
      await h.load(seed);
    });
    function openPlacement(id: string) {
      const row = document.querySelector<HTMLButtonElement>(`button[data-nav-element="${id}"]`)!;
      row.focus();
      ui.fireEvent.keyDown(row, { key: "F10", shiftKey: true });
      return row;
    }
    function choosePlacement(label: string) {
      ui.fireEvent.click(screen.getByRole("menuitem", { name: label }));
    }
    const systemDId = await add("Software system", "System D", "", 760);
    click("Second drawing");
    for (const [id, x] of [
      ["system-a", 310],
      [systemDId, 680],
    ] as [string, number][]) {
      openPlacement(id);
      choosePlacement("Add to this drawing");
      // The menu places centrally; Properties can author separate positions.
      await wait(() => assert.equal(document.activeElement?.getAttribute("data-element"), id));
      field("X", String(x));
      field("Y", "340");
      ui.fireEvent.blur(screen.getByLabelText("Y", { exact: true }));
      await wait(() => {
        if (
          screen.getByLabelText("Y", { exact: true }).closest("form")?.getAttribute("aria-busy") !==
          "false"
        )
          throw Error("draft still open");
      });
    }
    const final = (await h.port.read()).model!;
    assert.deepEqual(
      final.elements.map((e) => e.id),
      ["system-a", systemDId],
    );
    assert.deepEqual(
      final.diagrams.find((d) => d.id === "context")!.placements.map((p) => p.x),
      [320, 760],
    );
    // Resolved by id, not index: the seed's addElement also created system-a's
    // scoped containers view (N2), which sits between context and second.
    assert.deepEqual(
      final.diagrams.find((d) => d.id === "second")!.placements.map((p) => p.x),
      [310, 680],
    );
    const systemRow = document.querySelector<HTMLButtonElement>(
      'button[data-nav-element="system-a"]',
    )!;
    ui.fireEvent.click(systemRow);
    await wait(() =>
      assert.equal(
        document.querySelector('[data-element="system-a"]')?.getAttribute("aria-pressed"),
        "true",
      ),
    );
    field("Identifier", systemDId);
    const rejectedId = screen.getByLabelText("Identifier", { exact: true }) as HTMLInputElement;
    ui.fireEvent.blur(rejectedId);
    assert.ok((await screen.findAllByText("That identifier is already used.")).length > 0);
    assert.equal(rejectedId.value, "system-a");
    assert.deepEqual((await h.port.read()).model, final);
    const row = openPlacement("system-a");
    ui.fireEvent.keyDown(screen.getByRole("menu", { name: "Element System A" }), {
      key: "Escape",
    });
    await wait(() =>
      assert.equal(
        document.activeElement?.getAttribute("data-nav-element"),
        row.dataset.navElement,
      ),
    );
  });
