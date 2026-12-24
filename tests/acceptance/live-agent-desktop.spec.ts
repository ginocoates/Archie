import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { applyIntent } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { card, heading, navigator } from "./support/shared-facts";
import { connect, consent, desktop, inspectModel, tool, type Client } from "./support/local-agent";

async function populatedFixture() {
  let fixture = decodeModel(await readFile(resolve("tests/acceptance/component-systems.yaml")));
  fixture = applyIntent(fixture, {
    type: "setDiagramDetails",
    diagramId: "containers-system-b",
    title: "View A",
    scopeText: "",
  });
  fixture = applyIntent(fixture, {
    type: "moveElement",
    diagramId: "containers-system-b",
    elementId: "application-b",
    position: { x: 10, y: 20 },
  });
  return encodeModel(applyIntent(fixture, { type: "addDeployment", title: "Environment B" }));
}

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

async function navigate(agent: Client, targetDiagramId: string) {
  return tool(agent, "archie_activate_diagram", { ...(await stamp(agent)), targetDiagramId });
}
const undo = (page: Page) =>
  page.evaluate(async () => {
    const native = (
      window as unknown as { archie: { read(): Promise<{ undoLabel: string | null }> } }
    ).archie;
    return (await native.read()).undoLabel;
  });
const agentButton = (page: Page, name: string) =>
  page.locator(".editor-status-bar").getByRole("button", { name, exact: true });
async function diagram(agent: Client, id: string) {
  const scope = await inspectModel(agent);
  const result = await tool(agent, "archie_inspect_diagram", {
    modelId: scope.modelId,
    diagramId: id,
  });
  expect(result.result?.isError).toBeUndefined();
  return result.result!.structuredContent!.diagram!;
}

test("MCP places the first frame and then draws a complete context without human edits", async () => {
  const run = await desktop(false);
  try {
    await expect(run.page.getByRole("button", { name: "Create model", exact: true })).toBeVisible();
    await consent(run.app, 1);
    const agent = run.attach();
    await connect(agent);
    const blank = await inspectModel(agent);
    expect(
      (
        await tool(agent, "archie_create_model", {
          name: "Live drawing",
          inspectionId: blank.inspectionId,
        })
      ).result?.isError,
    ).toBeUndefined();
    await expect(heading(run.page, "System context")).toBeVisible();
    const person = await tool(agent, "archie_add_person", {
      ...(await stamp(agent)),
      name: "Person A",
      x: 40,
      y: 60,
    });
    expect(person.result?.structuredContent).toMatchObject({
      elementId: "person-a",
      presented: true,
      saved: false,
    });
    await expect(card(run.page, "person-a")).toBeVisible();
    await expect(card(run.page, "system-a")).toHaveCount(0);
    expect((await diagram(agent, "context")).placements).toEqual([
      { element: "person-a", x: 40, y: 60 },
    ]);
    const system = await tool(agent, "archie_add_system", {
      ...(await stamp(agent)),
      name: "System A",
      x: 400,
      y: 60,
    });
    expect(system.result?.structuredContent).toMatchObject({
      systemId: "system-a",
      presented: true,
      saved: false,
    });
    const p = await card(run.page, "person-a").boundingBox();
    const s = await card(run.page, "system-a").boundingBox();
    expect(p!.x).toBeLessThan(s!.x);
    const arrow = await tool(agent, "archie_add_arrow", {
      ...(await stamp(agent)),
      source: "person-a",
      target: "system-a",
      label: "Uses the system",
    });
    expect(arrow.result?.structuredContent).toMatchObject({ presented: true, saved: false });
    const arrowId = arrow.result!.structuredContent!.arrowId!;
    await expect(run.page.locator('svg [data-arrow="' + arrowId + '"]')).toBeVisible();
    await expect(run.page.locator('svg [data-arrow-label="' + arrowId + '"]')).toContainText(
      "Uses the system",
    );
    if (process.env.ARCHIE_LIVE_AGENT_SCREENSHOT)
      await run.page.screenshot({ path: process.env.ARCHIE_LIVE_AGENT_SCREENSHOT });
    const actionsBeforeDisconnect = await undo(run.page);
    await agentButton(run.page, "Disconnect Test client").click();
    await agent.exited;
    await expect(card(run.page, "system-a")).toBeVisible();
    expect(await undo(run.page)).toBe(actionsBeforeDisconnect);
    await expect(tool(agent, "archie_add_system", { name: "Not permitted" })).rejects.toThrow(
      /closed|no longer connected/i,
    );
    await run.page.getByRole("button", { name: "Person", exact: true }).click();
    await run.page.locator(".drawing").click({ position: { x: 540, y: 360 } });
    await expect(run.page.locator("svg [data-element]")).toHaveCount(3);
  } finally {
    await run.cleanup();
  }
});

test("an approved connection follows by default; Take over prevents agent navigation", async () => {
  const run = await desktop(true, await populatedFixture());
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await consent(run.app, 1);
    const agent = run.attach();
    await connect(agent);
    await expect(agentButton(run.page, "Take over")).toBeVisible();
    expect((await navigate(agent, "environment-b")).result?.structuredContent).toMatchObject({
      presented: true,
    });
    await expect(heading(run.page, "Environment B")).toBeVisible();
    const create = await tool(agent, "archie_create_sequence", {
      ...(await stamp(agent)),
      title: "View B",
    });
    expect(create.result?.structuredContent).toMatchObject({
      createdDiagramId: "view-b",
      presented: true,
    });
    await expect(heading(run.page, "View B")).toBeVisible();
    await expect(
      navigator(run.page).getByRole("button", { name: "View B", exact: true }),
    ).toBeVisible();
    const undoLabel = await undo(run.page);
    await agentButton(run.page, "Take over").click();
    expect((await navigate(agent, "environment-b")).result?.isError).toBe(true);
    expect(
      (
        await tool(agent, "archie_create_sequence", {
          ...(await stamp(agent)),
          title: "Blocked view",
        })
      ).result?.isError,
    ).toBe(true);
    await expect(heading(run.page, "View B")).toBeVisible();
    await expect(navigator(run.page).getByRole("button", { name: "Blocked view" })).toHaveCount(0);
    expect(await undo(run.page)).toBe(undoLabel);
  } finally {
    await run.cleanup();
  }
});

test("manual navigation rejects old edits without replay; a fresh edit and an explicit one-shot resume still work", async () => {
  const run = await desktop(true, await populatedFixture());
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await consent(run.app, 1);
    const agent = run.attach();
    await connect(agent);
    await expect(agentButton(run.page, "Take over")).toBeVisible();
    const opened = await navigate(agent, "containers-system-b");
    expect(opened.result?.structuredContent).toMatchObject({ presented: true });
    await expect(heading(run.page, "View A")).toBeVisible();
    const before = await stamp(agent);
    const stale = { ...before, elementId: "application-b", x: 100, y: 200 };
    const undoLabel = await undo(run.page);
    await navigator(run.page).getByRole("button", { name: "Environment B", exact: true }).click();
    await expect(heading(run.page, "Environment B")).toBeVisible();
    await expect(agentButton(run.page, "Take over")).toHaveCount(0);
    for (let retry = 0; retry < 2; retry++) {
      expect((await tool(agent, "archie_move_element", stale)).result?.isError).toBe(true);
      expect((await diagram(agent, "containers-system-b")).placements[0]).toMatchObject({
        x: 10,
        y: 20,
      });
    }
    expect(await undo(run.page)).toBe(undoLabel);
    await navigator(run.page).getByRole("button", { name: "System context", exact: true }).click();
    await expect(heading(run.page, "System context")).toBeVisible();
    await card(run.page, "system-b").dblclick();
    await expect(heading(run.page, "View A")).toBeVisible();
    expect((await tool(agent, "archie_move_element", stale)).result?.isError).toBe(true);
    expect((await diagram(agent, "containers-system-b")).placements[0]).toMatchObject({
      x: 10,
      y: 20,
    });
    expect(await undo(run.page)).toBe(undoLabel);

    await navigator(run.page).getByRole("button", { name: "Environment B", exact: true }).click();
    await expect(heading(run.page, "Environment B")).toBeVisible();
    const deniedBeforeResume = { ...(await stamp(agent)), targetDiagramId: "containers-system-b" };
    expect((await tool(agent, "archie_activate_diagram", deniedBeforeResume)).result?.isError).toBe(
      true,
    );
    await agentButton(run.page, "Resume on View A").click();
    expect((await tool(agent, "archie_activate_diagram", deniedBeforeResume)).result?.isError).toBe(
      true,
    );
    expect((await navigate(agent, "context")).result?.isError).toBe(true);
    const resume = await navigate(agent, "containers-system-b");
    expect(resume.result?.structuredContent).toMatchObject({ presented: true });
    await expect(heading(run.page, "View A")).toBeVisible();
    expect((await diagram(agent, "containers-system-b")).placements[0]).toMatchObject({
      x: 10,
      y: 20,
    });
    expect(await undo(run.page)).toBe(undoLabel);
    const fresh = await tool(agent, "archie_move_element", {
      ...(await stamp(agent)),
      elementId: "application-b",
      x: 100,
      y: 200,
    });
    expect(fresh.result?.structuredContent).toMatchObject({ presented: true });
    expect((await diagram(agent, "containers-system-b")).placements[0]).toMatchObject({
      x: 100,
      y: 200,
    });
    expect(await undo(run.page)).toMatch(/move/i);
    expect((await navigate(agent, "environment-b")).result?.isError).toBe(true);
  } finally {
    await run.cleanup();
  }
});

test("a held canvas drag vetoes an agent navigation request", async () => {
  const run = await desktop(true, await populatedFixture());
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await consent(run.app, 1);
    const agent = run.attach();
    await connect(agent);
    await expect(agentButton(run.page, "Take over")).toBeVisible();
    const surface = await card(run.page, "system-a").locator("rect.card").first().boundingBox();
    expect(surface).not.toBeNull();
    const start = { x: surface!.x + 20, y: surface!.y + 35 };
    await run.page.mouse.move(start.x, start.y);
    await run.page.mouse.down();
    try {
      await run.page.mouse.move(start.x + 28, start.y + 12);
      const request = await navigate(agent, "environment-b");
      expect(request.result?.structuredContent).toMatchObject({
        presented: false,
        navigationOnly: true,
      });
      await expect(heading(run.page, "System context")).toBeVisible();
    } finally {
      await run.page.mouse.up();
    }
    await expect(heading(run.page, "System context")).toBeVisible();
    expect((await inspectModel(agent)).activeDrawing?.id).toBe("context");
  } finally {
    await run.cleanup();
  }
});

test("revocation after route proof restores the source zoom, viewport and drawing", async () => {
  const run = await desktop(true, await populatedFixture());
  try {
    run.page.setDefaultTimeout(7000);
    await expect(heading(run.page, "System context")).toBeVisible();
    await consent(run.app, 1);
    const agent = run.attach();
    await connect(agent);
    await expect(agentButton(run.page, "Take over")).toBeVisible();
    await run.page.getByRole("button", { name: "View", exact: true }).click();
    const viewMenu = run.page.getByRole("menu", { name: "View", exact: true });
    await viewMenu.getByRole("menuitem", { name: "Zoom", exact: true }).click();
    for (let i = 0; i < 2; i++)
      await viewMenu.getByRole("menuitem", { name: "Zoom In", exact: true }).click();
    await run.page.keyboard.press("Escape");
    await expect(viewMenu).toBeHidden();
    const box = async () => (await card(run.page, "system-a").boundingBox())!.width;
    const viewport = run.page.getByLabel("Drawing canvas", { exact: true });
    const scrollFrom = await viewport.evaluate((element) => {
      element.scrollLeft = 84;
      element.scrollTop = 90;
      return [element.scrollLeft, element.scrollTop];
    });
    expect(scrollFrom.some((coordinate) => coordinate > 0)).toBe(true);
    const width = await box();
    expect(width).toBeGreaterThan(216);
    await run.app.evaluate(({ ipcMain }) => {
      // Hold only the already-proved renderer report; retain the production
      // trusted-frame check and handler when releasing it.
      type Callback = (...args: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Callback> })
        ._invokeHandlers;
      const original = handlers.get("archie:agent:activate")!;
      const control = globalThis as unknown as { releaseAgentActivation?: () => void };
      ipcMain.removeHandler("archie:agent:activate");
      ipcMain.handle("archie:agent:activate", async (...args) => {
        if (args[3])
          await new Promise<void>((resolve) => {
            control.releaseAgentActivation = resolve;
          });
        return original(...args);
      });
    });
    const navigation = navigate(agent, "environment-b").catch(() => null);
    await expect
      .poll(() =>
        run.app.evaluate(() =>
          Boolean(
            (globalThis as unknown as { releaseAgentActivation?: () => void })
              .releaseAgentActivation,
          ),
        ),
      )
      .toBe(true);
    await agent.stop();
    await expect(agentButton(run.page, "Disconnect Test client")).toHaveCount(0);
    await run.app.evaluate(() => {
      (globalThis as unknown as { releaseAgentActivation?: () => void }).releaseAgentActivation?.();
    });
    await navigation;
    await expect(heading(run.page, "System context")).toBeVisible();
    await expect.poll(box).toBeCloseTo(width, 0);
    await expect
      .poll(() => viewport.evaluate((element) => [element.scrollLeft, element.scrollTop]))
      .toEqual(scrollFrom);
  } finally {
    await run.cleanup();
  }
});
