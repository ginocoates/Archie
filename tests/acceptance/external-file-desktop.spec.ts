import { _electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { inspect } from "../../apps/desktop/src/files";
import { recordPublicationEvidence } from "../../apps/desktop/test/publication-evidence";
import { card, heading, properties } from "./support/shared-facts";

const electronPath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const nameOfSystem = (bytes: Uint8Array) =>
  decodeModel(bytes).elements.find((item) => item.id === "system-a")?.name;
const status = (page: Page) => page.locator(".editor-status-bar").getByRole("status");
const conflict = (page: Page) => page.getByRole("alertdialog", { name: "File changed on disk" });
const label = (page: Page) => card(page, "system-a").locator(".card-name");
const fileMenu = (page: Page) => page.getByRole("button", { name: "File", exact: true });

const scratchFor = async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-external-"));
  const authorityDir = join(dir, "files");
  await mkdir(authorityDir);
  const original = join(authorityDir, "Model A.archie.yaml");
  const bytes = await readFile(resolve("tests/acceptance/shared-facts.yaml"));
  await writeFile(original, bytes);
  const apps: ElectronApplication[] = [];
  return {
    dir,
    original,
    async directoryAlias() {
      const alias = join(dir, "alias");
      await symlink(authorityDir, alias, process.platform === "win32" ? "junction" : "dir");
      return join(alias, "Model A.archie.yaml");
    },
    async launch(label: string, file = original) {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] =>
            entry[0] !== "ELECTRON_RUN_AS_NODE" && entry[1] !== undefined,
        ),
      );
      const app = await _electron.launch({
        executablePath: electronPath,
        args: ["--headless", "--user-data-dir=" + join(dir, label), main, file],
        env,
        timeout: 30000,
      });
      apps.push(app);
      const page = await app.firstWindow();
      page.setDefaultTimeout(7000);
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0].setContentSize(1600, 900);
      });
      await expect(heading(page, "System context")).toBeVisible({ timeout: 20000 });
      return { app, page };
    },
    async externalReplacement() {
      const stage = join(dir, "foreign candidate.yaml");
      const model = decodeModel(bytes);
      model.elements.find((item) => item.id === "system-a")!.name = "Renamed System A";
      const replacement = Buffer.from(encodeModel(model));
      await writeFile(stage, replacement);
      await rename(stage, original);
      return replacement;
    },
    async cleanup() {
      try {
        for (const app of apps.reverse()) {
          await app
            .evaluate(() => {
              const { dialog } = process.mainModule!.require("electron");
              dialog.showMessageBox = async (_window: unknown, options: { buttons: string[] }) => ({
                response: options.buttons.indexOf("Discard"),
                checkboxChecked: false,
              });
            })
            .catch(() => {});
          const child = app.process();
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              app.close(),
              new Promise<void>((finish) => {
                timer = setTimeout(finish, 5000);
                timer.unref();
              }),
            ]);
          } finally {
            if (timer) clearTimeout(timer);
            if (child.exitCode === null) child.kill("SIGKILL");
          }
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
};

test("an idle external replacement pauses saves and explicitly loads the disk version", async () => {
  const scratch = await scratchFor();
  try {
    const { page } = await scratch.launch("primary");
    await expect(label(page)).toHaveText("System A");
    await expect(status(page)).toContainText("Saved");
    const external = await scratch.externalReplacement();
    await expect(conflict(page)).toBeVisible();
    await expect(conflict(page).getByRole("alert")).toContainText("Autosave is paused");
    await expect(status(page)).toContainText("Autosave paused");
    await expect(label(page)).toHaveText("System A");
    expect(await readFile(scratch.original)).toEqual(external);
    if (process.env.ARCHIE_EXTERNAL_SCREENSHOT)
      await page.screenshot({ path: process.env.ARCHIE_EXTERNAL_SCREENSHOT });
    await conflict(page).getByRole("button", { name: "Load disk version" }).click();
    await expect(label(page)).toHaveText("Renamed System A");
    await expect(status(page)).toContainText("Saved");
    expect(await readFile(scratch.original)).toEqual(external);
  } finally {
    await scratch.cleanup();
  }
});

test("Save As preserves the working diagram as a separate native file and does not clobber", async () => {
  const scratch = await scratchFor();
  try {
    const { page, app } = await scratch.launch("primary");
    const external = await scratch.externalReplacement();
    await expect(conflict(page)).toBeVisible();
    await app.evaluate((_electron, dest) => {
      const { dialog } = process.mainModule!.require("electron");
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest });
    }, scratch.original);
    await conflict(page).getByRole("button", { name: "Save As…" }).click();
    await expect(conflict(page)).toContainText("Choose a different file");
    expect(await readFile(scratch.original)).toEqual(external);
    const copy = join(scratch.dir, "Kept drawing.archie.yaml");
    await app.evaluate((_electron, dest) => {
      const { dialog } = process.mainModule!.require("electron");
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest });
    }, copy);
    await conflict(page).getByRole("button", { name: "Save As…" }).click();
    await expect(status(page)).toContainText("Kept drawing.archie.yaml · Saved");
    expect(nameOfSystem(await readFile(copy))).toBe("System A");
    expect(nameOfSystem(await readFile(scratch.original))).toBe("Renamed System A");
    expect(await readFile(scratch.original)).toEqual(external);
    const { page: reopened } = await scratch.launch("reopened", copy);
    await expect(label(reopened)).toHaveText("System A");
  } finally {
    await scratch.cleanup();
  }
});

async function renameSystem(page: Page, name: string) {
  await card(page, "system-a").click();
  const pane = properties(page);
  await pane.getByLabel("Name", { exact: true }).fill(name);
  await pane.getByLabel("Name", { exact: true }).press("Tab");
  await expect(label(page)).toHaveText(name);
}

test("two desktop writers preserve the winner while a stale author keeps and edits their own drawing", async () => {
  test.setTimeout(60000);
  const scratch = await scratchFor();
  try {
    const { page: first } = await scratch.launch("first");
    // Different launch paths through a parent symlink must share a canonical
    // file authority. This is not a hard-link/secondary-identity claim.
    const alias = await scratch.directoryAlias();
    const prior = await inspect(scratch.original);
    const { page: second } = await scratch.launch("second", alias);
    expect(await realpath(alias)).toBe(await realpath(scratch.original));
    for (const page of [first, second]) {
      const revealedPath = await page.evaluate(async () => {
        const local = (window as unknown as { archie: { read(): Promise<{ path: string }> } })
          .archie;
        return (await local.read()).path;
      });
      expect(revealedPath).toBe(await realpath(scratch.original));
    }
    await renameSystem(second, "Second System");
    await expect(status(second)).toContainText("Saved");
    await expect(conflict(second)).toHaveCount(0);
    const winner = await readFile(scratch.original);
    expect(nameOfSystem(winner)).toBe("Second System");
    await expect(conflict(first)).toBeVisible();
    await conflict(first).getByRole("button", { name: "Return to drawing" }).click();
    await label(first).waitFor();
    await renameSystem(first, "First System");
    await expect(conflict(first)).toHaveCount(0);
    await fileMenu(first).click();
    await expect(first.getByRole("menuitem", { name: "Save", exact: true })).toBeDisabled();
    await first.keyboard.press("Escape");
    // The authority rejects Save even if invoked outside the disabled menu.
    await first.evaluate(async () => {
      const local = (
        window as typeof window & {
          archie: { files: { save(): Promise<void> } };
        }
      ).archie;
      await local.files.save();
    });
    await expect(status(first)).toContainText("Autosave paused");
    expect(await readFile(scratch.original)).toEqual(winner);
    await recordPublicationEvidence({
      scenario: "two desktop writers opened canonical path through directory alias",
      checkpoint: "winner saved; stale editor rejected ordinary Save",
      prior,
      installed: await inspect(scratch.original),
      displaced: null,
      workingState: "losing editor kept its accepted edit and displayed Autosave paused",
    });
    await fileMenu(first).click();
    await first.getByRole("menuitem", { name: "Resolve file change…" }).click();
    await expect(conflict(first)).toBeVisible();
    if (process.env.ARCHIE_ALIAS_SCREENSHOT)
      await first.screenshot({ path: process.env.ARCHIE_ALIAS_SCREENSHOT });
  } finally {
    await scratch.cleanup();
  }
});

test("a focused Properties edit is committed on blur and protected during disk recovery", async () => {
  const scratch = await scratchFor();
  try {
    const { page, app } = await scratch.launch("draft");
    await card(page, "system-a").click();
    const pane = properties(page);
    const name = pane.getByLabel("Name", { exact: true });
    await name.fill("Open edit");
    const external = await scratch.externalReplacement();
    await expect(conflict(page)).toBeVisible();
    // The file alert takes focus. Properties now commits on blur; the native
    // reload guard must see that accepted edit rather than a stale clean model.
    await expect(label(page)).toHaveText("Open edit");
    await expect(conflict(page).getByRole("button", { name: "Load disk version" })).toBeEnabled();
    await app.evaluate(({ dialog }) => {
      Reflect.set(globalThis, "archieReloadDecision", "");
      dialog.showMessageBox = async (
        _window: Electron.BaseWindow | Electron.MessageBoxOptions,
        options?: Electron.MessageBoxOptions,
      ) => {
        Reflect.set(globalThis, "archieReloadDecision", options?.buttons?.join("/") ?? "");
        return { response: 0, checkboxChecked: false };
      };
    });
    await conflict(page).getByRole("button", { name: "Load disk version" }).click();
    await expect
      .poll(() => app.evaluate(() => Reflect.get(globalThis, "archieReloadDecision")))
      .toBe("Return to drawing/Discard and load");
    await expect(conflict(page).getByRole("button", { name: "Load disk version" })).toBeEnabled();
    await expect(label(page)).toHaveText("Open edit");
    expect(await readFile(scratch.original)).toEqual(external);
  } finally {
    await scratch.cleanup();
  }
});
