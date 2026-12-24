import { _electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { card, heading } from "./support/shared-facts";
import { brokenFiles } from "./support/portable-open-cases";

const executablePath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const entry = resolve("apps/desktop/dist/main.cjs");
async function launch(profile: string, file?: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => key !== "ELECTRON_RUN_AS_NODE" && value !== undefined,
    ),
  ) as Record<string, string>;
  const app = await _electron.launch({
    executablePath,
    env,
    args: ["--headless", "--user-data-dir=" + profile, entry, ...(file ? [file] : [])],
  });
  const page = await app.firstWindow();
  await app.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  return { app, page };
}
async function close(app: ElectronApplication) {
  const process = app.process();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      app.close(),
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, 5000);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
    if (process.exitCode === null) process.kill("SIGKILL");
  }
}
async function fileMenu(page: Page, label: string) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
}
const failure = (page: Page) => page.getByRole("alertdialog", { name: "Could not open file" });
async function pick(app: ElectronApplication, candidate: string) {
  await app.evaluate((_electron, candidate) => {
    const { dialog } = process.mainModule!.require("electron");
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [candidate] });
  }, candidate);
}
async function create(page: Page) {
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create model" });
  await dialog.getByRole("textbox", { name: "Model name" }).fill("Untitled native work");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, "system")).toBeVisible();
}

test("an earlier supported file opens with its container and is not rewritten", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-45-earlier-"));
  let running: ElectronApplication | undefined;
  try {
    const bytes = await readFile(resolve("tests/acceptance/portable-older-v1.yaml"));
    const input = join(scratch, "Earlier model.archie.yaml");
    await writeFile(input, bytes);
    const { app, page } = await launch(join(scratch, "profile"));
    running = app;
    await pick(app, input);
    await fileMenu(page, "Open…");
    await expect(heading(page, "System context")).toBeVisible();
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await expect(card(page, "application-c")).toContainText("Application C");
    expect(await readFile(input)).toEqual(bytes);
  } finally {
    if (running) await close(running);
    await rm(scratch, { recursive: true, force: true });
  }
});

test("bad native inputs leave View A and both source files unchanged with autosave enabled", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-45-invalid-"));
  let running: ElectronApplication | undefined;
  try {
    const original = await readFile(resolve("tests/acceptance/portable-handoff.yaml"), "utf8");
    const current = join(scratch, "Model A.archie.yaml");
    await writeFile(current, original);
    const { app, page } = await launch(join(scratch, "profile"), current);
    running = app;
    await expect(heading(page, "System context")).toBeVisible();
    await card(page, "system-b").dblclick();
    await expect(heading(page, "View A")).toBeVisible();

    for (const { name, contents, reason } of brokenFiles(original)) {
      const candidate = join(scratch, name);
      await writeFile(candidate, contents);
      await pick(app, candidate);
      await fileMenu(page, "Open…");
      await expect(failure(page).getByRole("alert")).toContainText(reason);
      await failure(page).getByRole("button", { name: "Return to drawing", exact: true }).click();
      await expect(heading(page, "View A")).toBeVisible();
      await expect(card(page, "container-b")).toContainText("Application B");
      expect(await readFile(current, "utf8")).toBe(original);
      expect(await readFile(candidate, "utf8")).toBe(contents);
    }
    if (process.env.ARCHIE_45_SCREENSHOT)
      await page.screenshot({ path: process.env.ARCHIE_45_SCREENSHOT });
  } finally {
    if (running) await close(running);
    await rm(scratch, { recursive: true, force: true });
  }
});

type HoldState = { deciding: boolean; choosing: boolean; release?: () => void };
for (const stage of ["decision", "save-picker"] as const) {
  test(`a native candidate changed during the ${stage} cannot write untitled work`, async () => {
    const scratch = await mkdtemp(join(tmpdir(), "archie-45-race-"));
    let running: ElectronApplication | undefined;
    try {
      const original = await readFile(resolve("tests/acceptance/portable-older-v1.yaml"), "utf8");
      const candidate = join(scratch, "Candidate.yaml");
      const target = join(scratch, "Should not be written.yaml");
      await writeFile(candidate, original);
      const { app, page } = await launch(join(scratch, "profile"));
      running = app;
      await create(page);
      await pick(app, candidate);
      await app.evaluate(
        (_electron, { stage, target }) => {
          const { dialog } = process.mainModule!.require("electron");
          const state: HoldState = { deciding: false, choosing: false };
          Object.assign(globalThis, { archie45Hold: state });
          dialog.showMessageBox = () => {
            state.deciding = true;
            if (stage !== "decision") return Promise.resolve({ response: 1 });
            return new Promise((resolve) => {
              state.release = () => resolve({ response: 1 });
            });
          };
          dialog.showSaveDialog = () => {
            state.choosing = true;
            const result = { canceled: false, filePath: target };
            if (stage !== "save-picker") return Promise.resolve(result);
            return new Promise((resolve) => {
              state.release = () => resolve(result);
            });
          };
        },
        { stage, target },
      );
      await fileMenu(page, "Open…");
      await expect
        .poll(() =>
          app.evaluate(() => {
            const state = (globalThis as unknown as { archie45Hold: HoldState }).archie45Hold;
            return !!state.release;
          }),
        )
        .toBe(true);
      await writeFile(candidate, 'format: "not closed');
      await app.evaluate(() => {
        const state = (globalThis as unknown as { archie45Hold: HoldState }).archie45Hold;
        state.release?.();
      });

      await expect(failure(page).getByRole("alert")).toContainText(
        "The file changed before opening",
      );
      await expect(card(page, "system")).toBeVisible();
      const choosing = await app.evaluate(() => {
        const state = (globalThis as unknown as { archie45Hold: HoldState }).archie45Hold;
        return state.choosing;
      });
      expect(choosing).toBe(stage === "save-picker");
      expect(
        await readFile(target, "utf8").catch((error: NodeJS.ErrnoException) => error.code),
      ).toBe("ENOENT");
      expect(await readFile(candidate, "utf8")).toBe('format: "not closed');
    } finally {
      if (running) await close(running);
      await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
}
