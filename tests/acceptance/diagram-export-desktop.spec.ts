import { openFileExport } from "./support/open-file-export";
import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { card, heading } from "./support/shared-facts";

const electronPath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");

async function launch(file: string, profile: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => key !== "ELECTRON_RUN_AS_NODE" && value !== undefined,
    ),
  ) as Record<string, string>;
  const application = await _electron.launch({
    executablePath: electronPath,
    args: ["--headless", "--user-data-dir=" + profile, main, file],
    env,
    timeout: 30000,
  });
  const page = await application.firstWindow();
  page.setDefaultTimeout(10000);
  await application.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1760, 900);
  });
  return { application, page };
}

async function closeTestApp(app: ElectronApplication) {
  const child = app.process();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      app.close(),
      new Promise<void>((done) => {
        timer = setTimeout(done, 5000);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (child?.exitCode === null) child.kill("SIGKILL");
  }
}

test("native writes SVG, tiled PNG and PDF and refuses to overwrite an existing SVG", async () => {
  test.setTimeout(160000);
  const scratch = await mkdtemp(join(tmpdir(), "archie-29-desktop-"));
  const file = join(scratch, "Model.archie.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/diagram-export.yaml"), file);
    const modelBefore = await readFile(file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "Order context")).toBeVisible({ timeout: 20000 });
    await card(page, "system-a").dblclick();
    await expect(heading(page, "View A")).toBeFocused();
    const protectedFile = join(scratch, "existing.svg");
    await writeFile(protectedFile, "previous output");
    await selectOutput(first, protectedFile);
    const form = await prepare(page, "svg");
    await form.getByRole("button", { name: "Save export…", exact: true }).click();
    await expect(form.getByRole("alert")).toContainText(/already exists/i);
    expect(await readFile(protectedFile, "utf8")).toBe("previous output");
    for (const format of ["svg", "png", "pdf"] as const) {
      const dest = join(scratch, "View A." + format);
      await selectOutput(first, dest);
      const current = format === "svg" ? form : await prepare(page, format);
      await current.getByRole("button", { name: "Save export…", exact: true }).click();
      await expect(current).toBeHidden({ timeout: 20000 });
      const bytes = await readFile(dest);
      if (format === "svg") {
        const svg = bytes.toString();
        for (const text of ["View A", "Order storage", "Reviewed", "東京", "data:font/ttf;base64,"])
          expect(svg).toContain(text);
      } else if (format === "png") {
        expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        expect(bytes.readUInt32BE(16)).toBeGreaterThan(2048);
      } else {
        const pdf = bytes.toString("latin1");
        expect(pdf).toMatch(/^%PDF-/);
        expect(pdf).toContain("/FontFile2");
      }
    }
    expect(await readFile(file)).toEqual(modelBefore);
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});

async function selectOutput(app: ElectronApplication, path: string) {
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async (_window, options?: Electron.SaveDialogOptions) => {
      if (target.endsWith(".pdf") && !options?.properties?.includes("showOverwriteConfirmation"))
        throw Error("PDF exports must request native overwrite confirmation.");
      return { canceled: false, filePath: target };
    };
  }, path);
}
type BrowserPage = Awaited<ReturnType<typeof launch>>["page"];
async function prepare(page: BrowserPage, format: "svg" | "png" | "pdf") {
  const exports = await openFileExport(page);
  await exports.getByRole("menuitem", { name: "Diagram…", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Export diagram", exact: true });
  await dlg.getByRole("combobox", { name: "Format", exact: true }).selectOption(format);
  await dlg.getByRole("button", { name: "Prepare export", exact: true }).click();
  await expect(dlg.getByRole("button", { name: "Save export…", exact: true })).toBeEnabled({
    timeout: 60000,
  });
  return dlg;
}

test("whole-model PDF skips blank drawings and replaces a previous export after cancellation", async () => {
  test.setTimeout(120000);
  const scratch = await mkdtemp(join(tmpdir(), "archie-model-pdf-"));
  const file = join(scratch, "Model.archie.yaml");
  const dest = join(scratch, "Model.pdf");
  const modelBefore =
    (await readFile(resolve("tests/acceptance/diagram-export.yaml"), "utf8")) +
    "  - { id: blank, kind: landscape, title: Blank landscape, placements: [], relationships: [] }\n";
  await writeFile(file, modelBefore);
  const { application, page } = await launch(file, join(scratch, "profile"));
  try {
    await expect(heading(page, "Order context")).toBeVisible();
    await page.getByRole("button", { name: "Blank landscape", exact: true }).click();
    await expect(heading(page, "Blank landscape")).toBeVisible();
    const exports = await openFileExport(page);
    await expect(exports.getByRole("menuitem", { name: "Diagram…", exact: true })).toBeDisabled();
    const recent = page.getByRole("menu", { name: "Open Recent", exact: true });
    await page.getByRole("menuitem", { name: "Open Recent", exact: true }).click();
    await expect(recent).toBeVisible();
    await expect(exports).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Export", exact: true }).click();
    await expect(recent).toHaveCount(0);
    await exports.getByRole("menuitem", { name: "Model PDF…", exact: true }).click();
    const dlg = page.getByRole("dialog", { name: "Export model as PDF", exact: true });
    await expect(dlg.getByText("3 drawings · one page per drawing")).toBeVisible();
    await expect(dlg.getByRole("combobox", { name: "Paper" })).toHaveValue("auto");
    await expect(dlg.getByRole("combobox", { name: "Appearance" })).toHaveValue("print");
    await dlg.getByRole("combobox", { name: "Paper" }).selectOption("portrait");
    await dlg.getByRole("checkbox", { name: "Greyscale" }).check();
    await dlg.getByRole("button", { name: "Prepare export", exact: true }).click();
    const save = dlg.getByRole("button", { name: "Save export…", exact: true });
    await expect(save).toBeFocused({ timeout: 60000 });
    const previous = "previous PDF export";
    await writeFile(dest, previous);
    await application.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => ({ canceled: true, filePath: "" });
    });
    await save.click();
    await expect(dlg).toBeVisible();
    await expect(save).toBeEnabled();
    expect(await readFile(dest, "utf8")).toBe(previous);
    await selectOutput(application, dest);
    await save.click();
    await expect(dlg).toBeHidden({ timeout: 20000 });
    const pdf = (await readFile(dest)).toString("latin1");
    expect(pdf).toMatch(/^%PDF-/);
    expect(pdf).toMatch(/\/Count 3\b/u);
    expect(pdf).toContain("/Outlines");
    expect(pdf).toContain("/FontFile2");
    expect(await readFile(file, "utf8")).toBe(modelBefore);
    await expect(heading(page, "Blank landscape")).toBeVisible();
  } finally {
    await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
