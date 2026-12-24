import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, heading } from "./support/shared-facts";
import { initialize, connect, tool, inspectModel, consent, desktop } from "./support/local-agent";

test("the launched stdio agent can inspect the chosen model, not the unopened library model", async () => {
  const run = await desktop(true);
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await card(run.page, "system-a").dblclick();
    await expect(heading(run.page, "System A containers")).toBeVisible();
    await consent(run.app, 1);
    const peer = run.attach();
    await connect(peer);
    const initial = await inspectModel(peer);
    expect(initial).toMatchObject({
      name: "Model A",
      activeDrawing: { id: "containers-system-a", title: "System A containers" },
    });
    const inactive = await tool(peer, "archie_inspect_diagram", {
      modelId: initial.modelId,
      diagramId: "containers-system-b",
    });
    expect(inactive.result?.structuredContent).toMatchObject({
      active: false,
      owner: { name: "System B" },
      elements: [{ id: "container-b", name: "Application B" }],
    });
    await expect(heading(run.page, "System A containers")).toBeVisible();
    for (const denied of [
      await tool(peer, "archie_inspect", { modelId: "Model B" }),
      await tool(peer, "archie_inspect_diagram", { modelId: "Model B", diagramId: "context" }),
      await tool(peer, "archie_add_system", {
        modelId: "Model B",
        diagramId: "context",
        name: "Cannot write",
        revision: initial.revision,
        navigationGeneration: initial.navigationGeneration,
        x: 250,
        y: 100,
      }),
    ]) {
      expect(denied.result?.isError).toBe(true);
      expect(JSON.stringify(denied)).not.toContain("System F");
    }
    expect(await readFile(run.modelB)).toEqual(run.modelBBytes);
    expect((await inspectModel(peer)).revision).toBe(initial.revision);
    await expect(run.page.getByRole("button", { name: "Disconnect Test client" })).toBeVisible();
    if (process.env.ARCHIE_AGENT_SCREENSHOT)
      await run.page.screenshot({ path: process.env.ARCHIE_AGENT_SCREENSHOT });
    const up = () =>
      run.page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("button", { name: "System Context", exact: true })
        .click();
    await up();
    await expect(heading(run.page, "System context")).toBeVisible();
    const beforeNavigation = await inspectModel(peer);
    await card(run.page, "system-a").dblclick();
    await expect(heading(run.page, "System A containers")).toBeVisible();
    // This inspection makes the intermediate native display change observable,
    // so the stale write cannot accidentally test a single renderer wake.
    expect((await inspectModel(peer)).activeDrawing?.id).toBe("containers-system-a");
    await up();
    await expect(heading(run.page, "System context")).toBeVisible();
    const afterNavigation = await inspectModel(peer);
    expect(afterNavigation.revision).toBe(beforeNavigation.revision);
    expect(afterNavigation.navigationGeneration!).toBeGreaterThan(
      beforeNavigation.navigationGeneration!,
    );
    const stale = await tool(peer, "archie_add_system", {
      modelId: beforeNavigation.modelId,
      inspectionId: beforeNavigation.inspectionId,
      diagramId: beforeNavigation.activeDrawing!.id,
      revision: beforeNavigation.revision,
      navigationGeneration: beforeNavigation.navigationGeneration,
      name: "Stale system",
      x: 200,
      y: 200,
    });
    expect(stale.result?.isError).toBe(true);
    await expect(card(run.page, "stale-system")).toHaveCount(0);
    await run.page.getByRole("button", { name: "Disconnect Test client" }).click();
    await peer.exited;
    await expect(run.page.getByRole("button", { name: "Disconnect Test client" })).toHaveCount(0);
  } finally {
    await run.cleanup();
  }
});

test("with explicit no-model approval, the agent creates one model and the user chooses its first save path", async () => {
  const run = await desktop(false);
  try {
    await expect(run.page.getByRole("button", { name: "Create model", exact: true })).toBeVisible();
    await consent(run.app, 1);
    const peer = run.attach();
    await connect(peer);
    const blank = await inspectModel(peer);
    expect(blank.model).toBeNull();
    const create = await tool(peer, "archie_create_model", {
      name: "New agent model",
      inspectionId: blank.inspectionId,
    });
    expect(create.result?.structuredContent).toMatchObject({ name: "New agent model" });
    await expect(heading(run.page, "System context")).toBeVisible();
    const svg = run.page.locator("svg.drawing");
    await expect(svg).toHaveAttribute("data-drawing-style", "hand-drawn");
    await expect(svg).toHaveAttribute("data-drawing-font", "draw");
    await expect(svg).toHaveAttribute("data-drawing-font-size", "14");
    expect(
      (await tool(peer, "archie_create_model", { name: "A second model" })).result?.isError,
    ).toBe(true);
    const active = await inspectModel(peer);
    const add = await tool(peer, "archie_add_system", {
      modelId: active.modelId,
      inspectionId: active.inspectionId,
      diagramId: active.activeDrawing!.id,
      revision: active.revision,
      navigationGeneration: active.navigationGeneration,
      name: "System A",
      x: 300,
      y: 185,
    });
    expect(add.result?.isError).toBeUndefined();
    await expect(card(run.page, add.result!.structuredContent!.systemId!)).toBeVisible();
    const destination = join(run.root, "User selected model.archie.yaml");
    await run.app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, destination);
    await run.page.getByRole("button", { name: "File", exact: true }).click();
    await run.page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect(run.page.locator(".editor-status-bar")).toContainText(
      "User selected model.archie.yaml · Saved",
    );
    const model = decodeModel(await readFile(destination));
    expect(model.name).toBe("New agent model");
    expect(model.presentation).toEqual({ style: "hand-drawn", font: "draw", fontSize: 14 });
    expect(model.elements[0].name).toBe("System A");
    expect(model.diagrams[0].placements[0].element).toBe(model.elements[0].id);
    await run.close();
    await peer.exited;
    await expect
      .poll(async () => {
        try {
          await readFile(join(run.profile, "local-agent/endpoint.json"));
          return false;
        } catch {
          return true;
        }
      })
      .toBe(true);
    const gone = run.attach();
    await expect(initialize(gone)).rejects.toThrow(/no longer connected|bridge closed/i);
    await gone.exited;
    expect(gone.process.exitCode).toBe(1);
  } finally {
    await run.cleanup();
  }
});

test("declining a local agent or switching models never leaves the prior model readable", async () => {
  const run = await desktop(true);
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await consent(run.app, 0);
    const denied = run.attach();
    await expect(initialize(denied)).resolves.toMatchObject({ error: { code: -32001 } });
    await denied.exited;
    await consent(run.app, 1);
    const approved = run.attach();
    await connect(approved);
    expect((await inspectModel(approved)).name).toBe("Model A");
    await run.page.evaluate(async (path) => {
      const native = (
        window as unknown as { archie: { library: { open(path: string): Promise<boolean> } } }
      ).archie;
      await native.library.open(path);
    }, run.modelB);
    await expect(heading(run.page, "Model B")).toBeVisible();
    await approved.exited;
    await expect(run.page.getByRole("button", { name: "Disconnect Test client" })).toHaveCount(0);
  } finally {
    await run.cleanup();
  }
});

test("closing the client's stdout during initialize exits cleanly and allows a new connection", async () => {
  const run = await desktop(true);
  try {
    await consent(run.app, 1);
    const abandoned = run.attach();
    abandoned.process.stdout.destroy();
    void initialize(abandoned).catch(() => {});
    await abandoned.exited;
    expect(abandoned.process.exitCode).toBe(0);
    await expect(run.page.getByRole("button", { name: "Disconnect Test client" })).toHaveCount(0);

    const replacement = run.attach();
    await connect(replacement);
    expect((await inspectModel(replacement)).name).toBe("Model A");
  } finally {
    await run.cleanup();
  }
});

test("same-name connections fit in one status control and remain independently manageable", async () => {
  const run = await desktop(true);
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await consent(run.app, 1);
    const footer = run.page.locator(".editor-status-bar");
    const first = run.attach();
    await connect(first);
    await expect(footer.getByRole("button", { name: "Disconnect Test client" })).toBeVisible();
    const second = run.attach();
    await connect(second);
    await expect(footer.getByRole("button", { name: "2 agents" })).toBeVisible();
    const third = run.attach();
    await connect(third);

    const disclosure = footer.getByRole("button", { name: "3 agents" });
    for (const width of [1580, 340]) {
      await run.app.evaluate(({ BrowserWindow }, w) => {
        BrowserWindow.getAllWindows()[0].setContentSize(w, 720);
      }, width);
      await expect(disclosure).toBeVisible({ timeout: 2500 });
      await expect(footer.getByRole("button")).toHaveCount(1);
      const saveStatus = footer.getByRole("status");
      await expect(saveStatus).toContainText("Saved");
      expect(await saveStatus.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
        await saveStatus.evaluate((element) => element.clientWidth),
      );
      expect(await footer.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }

    await disclosure.focus();
    await disclosure.press("Enter");
    const connections = run.page.getByRole("region", { name: "Agent connections" });
    await expect(connections).toBeVisible();
    expect(
      await connections.evaluate((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
      }),
    ).toBe(true);
    const firstRow = connections.getByRole("group", { name: "Test client (1)" });
    const secondRow = connections.getByRole("group", { name: "Test client (2)" });
    const thirdRow = connections.getByRole("group", { name: "Test client (3)" });
    await expect(firstRow.getByText("Following", { exact: true })).toBeVisible();
    await thirdRow.getByRole("button", { name: "Follow" }).click();
    await expect(thirdRow.getByText("Following", { exact: true })).toBeVisible();
    await thirdRow.getByRole("button", { name: "Take over" }).click();
    await expect(thirdRow.getByText("Following", { exact: true })).toHaveCount(0);
    await secondRow.getByRole("button", { name: "Disconnect" }).click();
    await second.exited;

    // The remaining same-name clients retain their own active connections.
    await expect(footer.getByRole("button", { name: "2 agents" })).toBeVisible();
    expect((await inspectModel(first)).name).toBe("Model A");
    expect((await inspectModel(third)).name).toBe("Model A");
    await run.page.keyboard.press("Escape");
    await expect(connections).not.toBeVisible();
    await expect(footer.getByRole("button", { name: "2 agents" })).toBeFocused();

    // An actual process exit should remove only its own session from the UI.
    await third.stop();
    await expect(footer.getByRole("button", { name: "2 agents" })).toHaveCount(0);
    await expect(footer.getByRole("button", { name: "Disconnect Test client" })).toBeVisible();
    expect((await inspectModel(first)).name).toBe("Model A");

    const replacement = run.attach();
    await connect(replacement);
    await expect(footer.getByRole("button", { name: "2 agents" })).toBeVisible();
    expect((await inspectModel(replacement)).name).toBe("Model A");
    expect((await inspectModel(first)).name).toBe("Model A");
  } finally {
    await run.cleanup();
  }
});
