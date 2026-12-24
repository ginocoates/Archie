import { addNoteFromPalette } from "./support/inline-note";
import { openFileExport } from "./support/open-file-export";
import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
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

test("desktop Write and reopen retains the exact supplied theme and local overrides", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-26-desktop-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/appearance.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("menuitem", { name: "Theme", exact: true }).press("Enter");
    await page.getByRole("menuitemradio", { name: "Paper & Plum", exact: true }).press("Enter");
    await expect(page.locator(".workspace")).toHaveAttribute("data-theme", "paper-plum");
    await page.keyboard.press("Escape");
    const openShapeAppearance = async (id: string) => {
      await card(page, id).locator(".card-name").first().click();
      const appearance = page.locator(".properties .shape-appearance");
      await expect(
        appearance.getByRole("heading", { name: "Appearance", exact: true }),
      ).toBeVisible();
      return appearance.getByRole("group", { name: "Shape appearance" });
    };
    const system = await openShapeAppearance("system-c");
    await system.getByRole("combobox", { name: "Border", exact: true }).selectOption("dashed");
    await expect(card(page, "system-c").locator(".card").first()).toHaveCSS(
      "stroke-dasharray",
      "8px, 5px",
    );
    await system.getByRole("button", { name: "Icon: No icon", exact: true }).click();
    await system.getByRole("searchbox", { name: "Search icons" }).fill("Database backup");
    await system.getByRole("button", { name: "Database backup", exact: true }).click();
    await expect(
      card(page, "system-c").locator('[data-depiction-icon="database-backup"]'),
    ).toBeVisible();
    await card(page, "system-b").dblclick();
    await expect(heading(page, "System B containers")).toBeFocused();

    const appAppearance = await openShapeAppearance("application-b");
    const palette = appAppearance.getByRole("group", { name: "Colour presets", exact: true });
    await expect(palette.getByRole("button")).toHaveCount(8);
    await palette.getByRole("button", { name: "Blue #397ab4" }).click();
    await expect(card(page, "application-b").locator(".card").first()).toHaveCSS(
      "fill",
      "rgb(57, 122, 180)",
    );
    await appAppearance.getByLabel("Custom colour", { exact: true }).fill("#d16b32");
    await expect(card(page, "application-b").locator(".card").first()).toHaveCSS(
      "fill",
      "rgb(209, 107, 50)",
    );
    const arrow = page.locator('[data-arrow="request"]');
    await arrow.press("Enter");
    const dialog = page.getByRole("group", { name: "Arrow appearance", exact: true });
    await expect(dialog.getByLabel("Use theme colour")).toBeChecked();
    await dialog.getByLabel("Custom colour", { exact: true }).fill("#d16b32");
    await expect(arrow.locator("path[marker-end]").first()).toHaveCSS(
      "stroke",
      "rgb(209, 107, 50)",
    );

    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const model = decodeModel(await readFile(file));
        const context = model.diagrams.find((d) => d.id === "context");
        const containers = model.diagrams.find((d) => d.id === "containers-system-b");
        return {
          theme: model.theme,
          system: context?.placements.find((p) => p.element === "system-c"),
          app: containers?.placements.find((p) => p.element === "application-b"),
          relationship: containers?.arrowLayouts?.find((a) => a.arrow === "request"),
        };
      })
      .toMatchObject({
        theme: "archie-paper-plum-1",
        system: { border: "dashed", icon: "database-backup" },
        app: { fill: "#d16b32" },
        relationship: { colour: "#d16b32" },
      });
    await closeTestApp(first);
    application = undefined;
    const reopened = await launch(file, join(scratch, "fresh"));
    application = reopened.application;
    await expect(reopened.page.locator(".workspace")).toHaveAttribute("data-theme", "paper-plum");
    await expect(
      card(reopened.page, "system-c").locator('[data-depiction-icon="database-backup"]'),
    ).toBeVisible();
    await card(reopened.page, "system-b").dblclick();
    await expect(card(reopened.page, "application-b").locator(".card").first()).toHaveCSS(
      "fill",
      "rgb(209, 107, 50)",
    );
    await expect(reopened.page.locator("[data-arrow=request] path[marker-end]")).toHaveCSS(
      "stroke",
      "rgb(209, 107, 50)",
    );
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});

test("model-wide drawing style, font style and size survive reopening and export to PDF", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-presentation-"));
  const file = join(dir, "model.yaml");
  let app: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/appearance.yaml"), file);
    const first = await launch(file, join(dir, "first"));
    app = first.application;
    const choose = async (section: string, option: string) => {
      await first.page.getByRole("button", { name: "View", exact: true }).click();
      if (section === "Style" || section === "Font Size")
        await first.page.getByRole("menuitem", { name: "Font", exact: true }).click();
      await first.page.getByRole("menuitem", { name: section, exact: true }).click();
      await first.page.getByRole("menuitemradio", { name: option, exact: true }).click();
      await first.page.keyboard.press("Escape");
    };
    const canvas = first.page.locator("svg.drawing");
    await expect(canvas).toHaveAttribute("data-drawing-style", "clean");
    await choose("Drawing style", "Inked");
    await expect(canvas.locator('[data-ink-stroke="rim"]').first()).toHaveAttribute(
      "d",
      /^M.*Q.*Z/u,
    );
    await choose("Style", "Script");
    await choose("Font Size", "18 px");
    await expect(canvas.locator(".card-name").first()).toHaveCSS("font-size", "18px");
    await expect(canvas).toHaveAttribute("data-drawing-font", "draw");
    await choose("Theme", "Paper & Plum");
    await expect(first.page.locator(".workspace")).toHaveAttribute("data-theme", "paper-plum");
    await card(first.page, "system-b").press("Enter");
    const properties = first.page.locator(".properties");
    await properties
      .getByRole("combobox", { name: "Text alignment", exact: true })
      .selectOption("right");
    await expect(
      card(first.page, "system-b").locator(".card-name").first().locator(".."),
    ).toHaveAttribute("text-anchor", "end");
    await addNoteFromPalette(first.page, "Review the order boundary");
    await expect(canvas.locator("[data-diagram-note]")).toContainText("Review the order");
    await expect(canvas.locator(".card-name").first()).toHaveCSS("font-family", /ArchieSketch/u);
    await first.page.getByRole("button", { name: "File", exact: true }).click();
    await first.page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const model = decodeModel(await readFile(file));
        return model.presentation;
      })
      .toEqual({ style: "hand-drawn", font: "draw", fontSize: 18 });
    await closeTestApp(app);
    app = undefined;
    const second = await launch(file, join(dir, "reopened"));
    app = second.application;
    await expect(second.page.locator("svg.drawing")).toHaveAttribute(
      "data-drawing-style",
      "hand-drawn",
    );
    await expect(second.page.locator("svg.drawing")).toHaveAttribute("data-drawing-font", "draw");
    await expect(second.page.locator(".workspace")).toHaveAttribute("data-theme", "paper-plum");
    await expect(
      card(second.page, "system-b").locator(".card-name").first().locator(".."),
    ).toHaveAttribute("text-anchor", "end");
    await expect(second.page.locator("[data-diagram-note]")).toContainText("Review the order");
    await card(second.page, "system-b").dblclick();
    await expect(heading(second.page, "System B containers")).toBeVisible();
    await expect(second.page.locator("svg.drawing")).toHaveAttribute(
      "data-drawing-style",
      "hand-drawn",
    );
    await expect(second.page.locator("svg.drawing")).toHaveAttribute("data-drawing-font", "draw");
    await expect(second.page.locator("svg.drawing .card-name").first()).toHaveCSS(
      "font-size",
      "18px",
    );
    const out = join(dir, "inked.pdf");
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, out);
    const exports = await openFileExport(second.page);
    await exports.getByRole("menuitem", { name: "Model PDF…", exact: true }).click();
    const dialog = second.page.getByRole("dialog", { name: "Export model as PDF", exact: true });
    await dialog.getByRole("button", { name: "Prepare export", exact: true }).click();
    await dialog
      .getByRole("button", { name: "Save export…", exact: true })
      .click({ timeout: 60000 });
    await expect(dialog).toBeHidden();
    expect(await readFile(out, "latin1")).toMatch(/\/BaseFont \/ArchieSketch\b/u);
    if (process.env.ARCHIE_PRESENTATION_SHOT) {
      await second.page.screenshot({ path: process.env.ARCHIE_PRESENTATION_SHOT });
    }
  } finally {
    if (app) await closeTestApp(app);
    await rm(dir, { recursive: true, force: true });
  }
});
