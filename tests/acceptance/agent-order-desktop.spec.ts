import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { applyIntent, newModel, type Intent } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";
import type { EditorPort, View } from "@archie/editor/authority";
import { card, heading, properties } from "./support/shared-facts";
import { connect, consent, desktop, inspectModel, tool, type Client } from "./support/local-agent";

const container = "containers-system-a";
const appB: Intent = {
  type: "addElement",
  diagramId: container,
  element: { id: "application-b", kind: "container", name: "Application B", responsibility: "" },
  position: { x: 110, y: 135 },
  focal: false,
};
function fixture(withApplication: boolean) {
  let model = newModel("Shared history");
  for (const [id, title, x] of [
    ["system-a", "System A", 220],
    ["system-b", "System B", 620],
  ] as const)
    model = applyIntent(model, {
      type: "addElement",
      diagramId: "context",
      element: { id, name: title, kind: "system", responsibility: "The original responsibility" },
      position: { x, y: 155 },
      focal: id === "system-a",
    });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: container,
    element: {
      id: "data-store-b",
      name: "Data Store B",
      kind: "container",
      shape: "cylinder",
      technology: "PostgreSQL",
      responsibility: "",
    },
    position: { x: 470, y: 200 },
    focal: false,
  });
  if (withApplication) model = applyIntent(model, appB);
  return encodeModel(model);
}
const read = (page: Page) =>
  page.evaluate(async () =>
    (window as unknown as { archie: { read(): Promise<View> } }).archie.read(),
  );
async function stamp(agent: Client) {
  const scope = await inspectModel(agent);
  return {
    modelId: scope.modelId,
    inspectionId: scope.inspectionId,
    diagramId: scope.activeDrawing!.id,
    revision: scope.revision,
    navigationGeneration: scope.navigationGeneration,
  };
}
async function menuEdit(page: Page, label: string | RegExp) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("menu", { name: "Edit" })
    .getByRole("menuitem", { name: label, exact: typeof label === "string" })
    .click();
}
async function structural(page: Page) {
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
}
const arrows = (page: Page) => page.locator("svg [data-arrow]");
const savedLabel = (page: Page) => page.locator(".editor-status-bar").getByRole("status");
async function connectReady(run: Awaited<ReturnType<typeof desktop>>) {
  await consent(run.app, 1);
  const agent = run.attach();
  await connect(agent);
  return agent;
}

test("one accepted agent arrow follows the human placement in Undo and identical retry creates no second entry", async () => {
  const run = await desktop(true, fixture(false));
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await structural(run.page);
    // Use the same trusted canvas IPC entry point as a named placement;
    // this authors one human undo transaction rather than a default+rename.
    await run.page.evaluate(async (intent) => {
      const port = (window as unknown as { archie: EditorPort }).archie;
      await port.edit(await port.read(), intent);
    }, appB);
    await expect(card(run.page, "application-b")).toBeVisible();
    const agent = await connectReady(run);
    const args = {
      ...(await stamp(agent)),
      requestId: "writes-001",
      source: "application-b",
      target: "data-store-b",
      label: "Writes",
    };
    const result = await tool(agent, "archie_add_arrow", args);
    expect(result.result?.structuredContent).toMatchObject({ presented: true });
    expect((await tool(agent, "archie_add_arrow", args)).result).toEqual(result.result);
    expect(
      (await tool(agent, "archie_add_arrow", { ...args, label: "Must not apply" })).result?.isError,
    ).toBe(true);
    await expect(arrows(run.page)).toHaveCount(1);
    const beforeRead = await read(run.page);
    await inspectModel(agent);
    expect((await read(run.page)).undoLabel).toBe(beforeRead.undoLabel);
    await menuEdit(run.page, /Undo Connect Application B to Data Store B/);
    await expect(arrows(run.page)).toHaveCount(0);
    await expect(card(run.page, "application-b")).toBeVisible();
    expect((await read(run.page)).undoLabel).toBe("Add Application B");
  } finally {
    await run.cleanup();
  }
});

test("separate MCP calls undo and redo separately without moving existing cards", async () => {
  const run = await desktop(true, fixture(false));
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await structural(run.page);
    const agent = await connectReady(run);
    const placed = await tool(agent, "archie_add_container", {
      ...(await stamp(agent)),
      requestId: "add-app",
      name: "Application B",
      x: 110,
      y: 135,
    });
    expect(placed.result?.structuredContent).toMatchObject({ presented: true });
    const arrow = await tool(agent, "archie_add_arrow", {
      ...(await stamp(agent)),
      requestId: "add-writes",
      source: "application-b",
      target: "data-store-b",
      label: "Writes",
    });
    expect(arrow.result?.structuredContent).toMatchObject({ presented: true });
    await menuEdit(run.page, /Undo Connect Application B to Data Store B/);
    await expect(arrows(run.page)).toHaveCount(0);
    await expect(card(run.page, "application-b")).toBeVisible();
    await expect(card(run.page, "data-store-b")).toBeVisible();
    const undoState = await read(run.page);
    const noOpArgs = {
      ...(await stamp(agent)),
      requestId: "same-name",
      elementId: "application-b",
      name: "Application B",
    };
    const noOp = await tool(agent, "archie_rename_element", noOpArgs);
    expect(noOp.result?.isError).toBe(true);
    expect((await tool(agent, "archie_rename_element", noOpArgs)).result).toEqual(noOp.result);
    expect((await read(run.page)).revision).toBe(undoState.revision);
    expect((await read(run.page)).redoLabel).toBe(undoState.redoLabel);
    await menuEdit(run.page, /Redo Connect Application B to Data Store B/);
    await expect(arrows(run.page)).toHaveCount(1);
    expect((await read(run.page)).undoLabel).toBe("Connect Application B to Data Store B");
    const restored = (await read(run.page)).model!.relationships.find(
      (relation) => relation.id === "writes",
    );
    expect(restored).toMatchObject({
      source: "application-b",
      target: "data-store-b",
      label: "Writes",
    });
    if (process.env.ARCHIE_ORDER_SCREENSHOT)
      await run.page.screenshot({ path: process.env.ARCHIE_ORDER_SCREENSHOT });
  } finally {
    await run.cleanup();
  }
});

test("a stale rename of another element fails; fresh inspection retries and an offline agent write autosaves", async () => {
  const run = await desktop(true, fixture(false));
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await run.app.evaluate(({ session }) => {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ["http://*/*", "https://*/*"] },
        (_details, callback) => callback({ cancel: true }),
      );
    });
    const agent = await connectReady(run);
    const stale = {
      ...(await stamp(agent)),
      requestId: "old-rename",
      elementId: "system-b",
      name: "System D",
    };
    await card(run.page, "system-a").press("Enter");
    const pane = properties(run.page);
    await pane.getByLabel("Name", { exact: true }).fill("Renamed System A");
    await pane.getByLabel("Name", { exact: true }).press("Tab");
    await expect.poll(async () => (await read(run.page)).undoLabel).toBe("Edit Renamed System A");
    const rejected = await tool(agent, "archie_rename_element", stale);
    expect(rejected.result?.isError).toBe(true);
    expect(JSON.stringify(rejected)).toContain("Model revision conflict");
    expect((await tool(agent, "archie_rename_element", stale)).result).toEqual(rejected.result);
    expect(
      (await read(run.page)).model?.elements.find((element) => element.id === "system-b")?.name,
    ).toBe("System B");
    expect((await read(run.page)).undoLabel).toBe("Edit Renamed System A");

    const accepted = await tool(agent, "archie_rename_element", {
      ...stale,
      ...(await stamp(agent)),
      requestId: "fresh-rename",
    });
    expect(accepted.result?.structuredContent).toMatchObject({ presented: true });
    await expect(card(run.page, "system-b").locator(".card-name")).toHaveText("System D");
    const additions = await tool(agent, "archie_add_system", {
      ...(await stamp(agent)),
      requestId: "readd-system-b",
      name: "System B",
      x: 420,
      y: 360,
    });
    expect(additions.result?.structuredContent).toMatchObject({ presented: true });
    await expect(savedLabel(run.page)).toContainText("Saved");
    const names = decodeModel(await readFile(run.modelA)).elements.map((element) => element.name);
    expect(names).toEqual(expect.arrayContaining(["Renamed System A", "System D", "System B"]));
    expect((await read(run.page)).undoLabel).toBe("Add System B");
    await inspectModel(agent);
    expect((await read(run.page)).undoLabel).toBe("Add System B");
  } finally {
    await run.cleanup();
  }
});

test("a whole stale canvas alignment loses to the already accepted MCP edit", async () => {
  const run = await desktop(true, fixture(true));
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    const agent = await connectReady(run);
    await structural(run.page);
    await card(run.page, "application-b").press("Enter");
    await card(run.page, "data-store-b").press("Shift+Enter");
    const snapshot = (await read(run.page)).model!.diagrams.find(
      (d) => d.id === container,
    )!.placements;
    await run.app.evaluate(({ ipcMain }) => {
      type Handler = (...args: unknown[]) => unknown;
      const original = (
        ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
      )._invokeHandlers.get("archie:edit")!;
      const control = globalThis as unknown as { releaseLayout?: () => void };
      ipcMain.removeHandler("archie:edit");
      ipcMain.handle("archie:edit", async (...args) => {
        if ((args[2] as { type?: string })?.type === "layoutSelection")
          await new Promise<void>((resolve) => {
            control.releaseLayout = resolve;
          });
        return original(...args);
      });
    });
    await menuEdit(run.page, "Align Left");
    await expect
      .poll(() =>
        run.app.evaluate(() =>
          Boolean((globalThis as unknown as { releaseLayout?: () => void }).releaseLayout),
        ),
      )
      .toBe(true);
    await run.page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("button", { name: "System Context", exact: true })
      .click();
    await expect(heading(run.page, "System context")).toBeVisible();
    await run.page
      .locator(".editor-status-bar")
      .getByRole("button", { name: "Follow", exact: true })
      .click();
    const added = await tool(agent, "archie_add_system", {
      ...(await stamp(agent)),
      requestId: "next-system",
      name: "System C",
      x: 625,
      y: 360,
    });
    expect(added.result?.structuredContent).toMatchObject({ presented: true });
    await structural(run.page);
    await run.app.evaluate(() =>
      (globalThis as unknown as { releaseLayout?: () => void }).releaseLayout?.(),
    );
    await expect(run.page.getByText(/drawing changed/i)).toBeAttached();
    const current = await read(run.page);
    expect(current.model?.elements.some((element) => element.name === "System C")).toBe(true);
    expect(current.model?.diagrams.find((d) => d.id === container)?.placements).toEqual(snapshot);
    expect(current.undoLabel).toBe("Add System C");
  } finally {
    await run.cleanup();
  }
});
