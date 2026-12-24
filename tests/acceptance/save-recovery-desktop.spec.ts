import { _electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { DesktopFileResult, View } from "@archie/editor/authority";
import { newModel, applyIntent } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { card, heading, properties } from "./support/shared-facts";

const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const alert = (page: Page) => page.getByRole("alertdialog", { name: "Could not save file" });
const status = (page: Page) => page.locator(".editor-status-bar").getByRole("status");
const nameList = (bytes: Uint8Array) => decodeModel(bytes).elements.map((element) => element.name);
const read = (page: Page) =>
  page.evaluate(async () => {
    return (window as unknown as { archie: { read(): Promise<View> } }).archie.read();
  });

async function fixture() {
  const scratch = await mkdtemp(join(tmpdir(), "archie-31-"));
  const bound = join(scratch, "primary");
  const original = join(bound, "Model A.archie.yaml");
  const copy = join(scratch, "Recovered.archie.yaml");
  const originalBytes = Buffer.from(
    encodeModel(
      applyIntent(newModel("Model A"), {
        type: "addElement",
        diagramId: "context",
        element: { id: "system-a", name: "System A", kind: "system", responsibility: "" },
        position: { x: 100, y: 100 },
        focal: false,
      }),
    ),
  );
  await mkdir(bound);
  await writeFile(original, originalBytes);
  let app: ElectronApplication | undefined;
  try {
    app = await _electron.launch({
      executablePath: electron,
      args: ["--headless", "--user-data-dir=" + join(scratch, "profile"), main, original],
      env: Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] =>
            entry[0] !== "ELECTRON_RUN_AS_NODE" && entry[1] !== undefined,
        ),
      ),
      timeout: 30000,
    });
    const child = app.process();
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    const page = await app.firstWindow();
    page.setDefaultTimeout(7000);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(1600, 900),
    );
    await expect(heading(page, "System context")).toBeVisible();
    const result = {
      app,
      page,
      original,
      originalBytes,
      copy,
      async makeWritable() {
        await chmod(bound, 0o700);
      },
      async beginFailure() {
        await chmod(bound, 0o500);
        await page.getByRole("button", { name: "Software system", exact: true }).click();
        await page.locator(".drawing").click({ position: { x: 430, y: 240 } });
        await expect.poll(async () => (await read(page)).model!.elements.length).toBe(2);
        const last = (await read(page)).model!.elements.find(
          (element) => element.id !== "system-a",
        );
        expect(last, "the canvas added a second system").toBeDefined();
        await card(page, last!.id).click();
        const pane = properties(page);
        await pane.getByLabel("Name", { exact: true }).fill("System B");
        await pane.getByLabel("Name", { exact: true }).press("Tab");
        await expect(card(page, last!.id).locator(".card-name")).toHaveText("System B");
        await expect(alert(page)).toBeVisible();
        await expect(status(page)).toContainText("Unsaved changes");
        expect(await readFile(original)).toEqual(originalBytes);
        expect((await read(page)).fileResult).toMatchObject({
          operation: "autosave",
          outcome: "failed",
        });
      },
      async cleanup() {
        await chmod(bound, 0o700);
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await exited;
        await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 60 });
      },
    };
    return result;
  } catch (error) {
    app?.process().kill("SIGKILL");
    await rm(scratch, { recursive: true, force: true });
    throw error;
  }
}

async function closeChoice(app: ElectronApplication, choice: 0 | 1 | 2) {
  await app.evaluate(({ dialog }, response) => {
    dialog.showMessageBox = async (
      _window: Electron.BaseWindow | Electron.MessageBoxOptions,
      options?: Electron.MessageBoxOptions,
    ) => {
      if (options?.buttons?.join("/") !== "Return to drawing/Save/Discard")
        throw new Error("Wrong close decision");
      return { response, checkboxChecked: false };
    };
  }, choice);
  // Native window close enters the before-quit/close guard in main. A
  // successful choice destroys the page; the evaluation may exit with it.
  await app
    .evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].close();
    })
    .catch(() => {});
}
async function expectResult(page: Page, result: Partial<DesktopFileResult>) {
  await expect.poll(async () => (await read(page)).fileResult).toMatchObject(result);
}

test("a failed autosave leaves the original readable and Retry saves the latest revision", async () => {
  const run = await fixture();
  try {
    await run.beginFailure();
    if (process.env.ARCHIE_RECOVERY_SCREENSHOT)
      await run.page.screenshot({ path: process.env.ARCHIE_RECOVERY_SCREENSHOT });
    await run.makeWritable();
    await alert(run.page).getByRole("button", { name: "Retry save" }).click();
    await expect(alert(run.page)).toHaveCount(0);
    await expect(status(run.page)).toContainText("Saved");
    expect(nameList(await readFile(run.original))).toEqual(["System A", "System B"]);
    await expectResult(run.page, {
      operation: "retry",
      outcome: "saved",
      savedRevision: (await read(run.page)).revision,
    });
  } finally {
    await run.cleanup();
  }
});

test("Save As recovers while the original directory remains unwritable", async () => {
  const run = await fixture();
  try {
    await run.beginFailure();
    await run.app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, run.copy);
    await alert(run.page).getByRole("button", { name: "Save As…" }).click();
    await expect(status(run.page)).toContainText("Recovered.archie.yaml · Saved");
    expect(nameList(await readFile(run.copy))).toEqual(["System A", "System B"]);
    expect(await readFile(run.original)).toEqual(run.originalBytes);
    await expectResult(run.page, { operation: "save-as", outcome: "saved" });
  } finally {
    await run.cleanup();
  }
});

test("Return and an attempted close-save while still blocked both keep the drawing open", async () => {
  const run = await fixture();
  try {
    await run.beginFailure();
    await closeChoice(run.app, 0);
    await expectResult(run.page, { operation: "close", outcome: "returned" });
    await expect(status(run.page)).toContainText("Unsaved changes");
    await closeChoice(run.app, 1);
    await expectResult(run.page, { operation: "close", outcome: "failed" });
    await expect(status(run.page)).toContainText("Unsaved changes");
    expect((await read(run.page)).model?.elements.map((element) => element.name)).toEqual([
      "System A",
      "System B",
    ]);
    expect(await readFile(run.original)).toEqual(run.originalBytes);
  } finally {
    await run.cleanup();
  }
});

for (const choice of ["save", "discard"] as const) {
  test("Close with " + choice + " preserves the expected version on disk", async () => {
    const run = await fixture();
    try {
      await run.beginFailure();
      if (choice === "save") await run.makeWritable();
      await closeChoice(run.app, choice === "save" ? 1 : 2);
      await expect.poll(() => run.page.isClosed()).toBe(true);
      if (choice === "save")
        expect(nameList(await readFile(run.original))).toEqual(["System A", "System B"]);
      else expect(await readFile(run.original)).toEqual(run.originalBytes);
    } finally {
      await run.cleanup();
    }
  });
}

test("failed Save As can retry the separate destination, never the original save", async () => {
  const run = await fixture();
  try {
    await run.beginFailure();
    await run.makeWritable();
    const occupied = run.copy + "-occupied.yaml";
    await writeFile(occupied, "File belonging to another writer");
    await run.app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, occupied);
    await alert(run.page).getByRole("button", { name: "Save As…" }).click();
    await expectResult(run.page, { operation: "save-as", outcome: "failed" });
    await expect(alert(run.page).getByRole("button", { name: "Retry save" })).toHaveCount(0);
    await run.page.evaluate(async () => {
      const native = (window as unknown as { archie: { files: { retrySave(): Promise<void> } } })
        .archie;
      await native.files.retrySave();
    });
    expect(await readFile(run.original)).toEqual(run.originalBytes);
    expect(await readFile(occupied, "utf8")).toBe("File belonging to another writer");
    await run.app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, run.copy);
    await alert(run.page).getByRole("button", { name: "Save As…" }).click();
    await expectResult(run.page, { operation: "save-as", outcome: "saved" });
    expect(nameList(await readFile(run.copy))).toEqual(["System A", "System B"]);
    expect(await readFile(run.original)).toEqual(run.originalBytes);
  } finally {
    await run.cleanup();
  }
});
