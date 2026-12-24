import { addDiagramKey, removeDiagramKey } from "./support/diagram-annotation";
import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { drawing, heading } from "./support/shared-facts";
import { drawingCanvas, setCanvasZoom } from "./support/canvas-menu";
import { openFileExport } from "./support/open-file-export";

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

test("native save and reopen preserve drawing details, local line pattern and editable key", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-27-desktop-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/diagram-key.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    const canvas = drawingCanvas(page);
    await canvas.click({ position: { x: 6, y: 6 } });
    const details = page.getByRole("form", { name: "Diagram properties", exact: true });
    await expect(details.getByRole("button")).toHaveCount(0);
    const title = details.getByRole("textbox", { name: "Title", exact: true });
    await title.fill("Context A");
    await title.press("Enter");
    const description = details.getByRole("textbox", { name: "Description", exact: true });
    await description.fill("Scope A");
    await description.press("Tab");
    await expect(heading(page, "Context A")).toBeVisible();
    await expect(page.locator(".canvas-scope")).toHaveText("Scope A");
    const landscape = page.getByRole("button", { name: "Landscape A", exact: true });
    await landscape.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Rename…", exact: true }).click();
    await expect(title).toBeFocused();
    await expect(title).toHaveValue("Landscape A");
    await title.fill("Landscape renamed");
    await title.press("Tab");
    await expect(heading(page, "Landscape renamed")).toBeVisible();
    const arrow = page.locator("[data-arrow=requests]");
    await arrow.focus();
    await arrow.press("Enter");
    const line = page.getByRole("group", { name: "Arrow appearance", exact: true });
    await line.getByRole("combobox", { name: "Line style", exact: true }).selectOption("dashed");
    await expect(arrow.locator("path[marker-end]").first()).toHaveCSS(
      "stroke-dasharray",
      "8px, 4px",
    );
    await canvas.click({ position: { x: 6, y: 6 } });
    await addDiagramKey(page);
    await expect(page.getByRole("region", { name: "Diagram key", exact: true })).toBeVisible();
    await page.getByRole("region", { name: "Diagram key", exact: true }).press("Enter");
    const keyEditor = page.getByRole("form", { name: "Diagram key properties", exact: true });
    const explanation = keyEditor.getByRole("textbox", {
      name: "Explanation for Dashed relationship",
      exact: true,
    });
    await explanation.fill("External connection");
    await explanation.press("Tab");
    await expect(page.getByRole("region", { name: "Diagram key", exact: true })).toContainText(
      "External connection",
    );
    const notes = keyEditor.getByRole("textbox", {
      name: "Abbreviations and notes (one per line)",
      exact: true,
    });
    await notes.fill("EXT means external system");
    await notes.press("Tab");
    await expect(page.getByRole("region", { name: "Diagram key", exact: true })).toContainText(
      "EXT means external system",
    );
    const legend = page.getByRole("region", { name: "Diagram key", exact: true });
    await setCanvasZoom(page, 50);
    const original = await legend.getAttribute("transform");
    const rightBefore = await canvas.locator("svg.drawing").evaluate((svg) => {
      const box = (svg as unknown as SVGSVGElement).viewBox.baseVal;
      return box.x + box.width;
    });
    const keyWidth = await legend.locator("[data-key-background]").getAttribute("width");
    const label = legend.getByText("Diagram key", { exact: true });
    await label.scrollIntoViewIfNeeded();
    const box = (await label.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    const dragDistance = await legend.evaluate((node, right) => {
      const group = node as unknown as SVGGElement;
      const { x, width } = group.getBBox();
      const translation = group.transform.baseVal.consolidate()!.matrix.e;
      return (right - (translation + x + width) + 80) * group.getScreenCTM()!.a;
    }, rightBefore);
    await page.mouse.move(x + dragDistance, y, { steps: 10 });
    await expect(legend).not.toHaveAttribute("transform", original!);
    const moved = await legend.getAttribute("transform");
    await page.mouse.up();
    await expect(page.getByRole("status").filter({ hasText: "Moved diagram key." })).toHaveCount(1);
    await expect(legend).toHaveAttribute("transform", moved!);
    const position = await legend.evaluate((node) => {
      const matrix = (node as unknown as SVGGElement).transform.baseVal.consolidate()!.matrix;
      return { x: matrix.e, y: matrix.f };
    });
    expect(position.x + Number(keyWidth)).toBeGreaterThan(rightBefore);
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const model = decodeModel(await readFile(file));
        const context = model.diagrams.find((d) => d.id === "context");
        const landscape = model.diagrams.find((d) => d.id === "landscape-a");
        return {
          title: context?.title,
          scopeText: context?.scopeText,
          line: landscape?.arrowLayouts?.[0],
          key: landscape?.key,
          keyVisible: landscape?.keyVisible,
          keyPosition: landscape?.keyPosition,
          siblingPosition: context?.keyPosition,
        };
      })
      .toEqual({
        title: "Context A",
        scopeText: "Scope A",
        line: { arrow: "requests", lineStyle: "dashed" },
        keyVisible: true,
        keyPosition: position,
        siblingPosition: undefined,
        key: {
          explanations: { "relationship-dashed": "External connection" },
          notes: ["EXT means external system"],
        },
      });
    await closeTestApp(first);
    application = undefined;
    const reopened = await launch(file, join(scratch, "fresh"));
    application = reopened.application;
    await expect(heading(reopened.page, "Context A")).toBeVisible();
    await expect(reopened.page.getByText("Scope A", { exact: true })).toBeVisible();
    await drawing(reopened.page, "Landscape renamed");
    await expect(heading(reopened.page, "Landscape renamed")).toBeVisible();
    await expect(
      reopened.page.getByRole("region", { name: "Diagram key", exact: true }),
    ).toHaveAttribute("transform", moved!);
    const svgPath = join(scratch, "reopened.svg");
    await application.evaluate(({ dialog }, output) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: output });
    }, svgPath);
    await openFileExport(reopened.page);
    await reopened.page.getByRole("menuitem", { name: "Diagram…", exact: true }).click();
    const exportForm = reopened.page.getByRole("dialog", { name: "Export diagram", exact: true });
    await exportForm.getByRole("combobox", { name: "Format", exact: true }).selectOption("svg");
    await exportForm.getByRole("button", { name: "Prepare export", exact: true }).click();
    await exportForm.getByRole("button", { name: "Save export…", exact: true }).click();
    await expect(exportForm).toBeHidden();
    const svg = await readFile(svgPath, "utf8");
    expect(svg).toContain(`transform="${moved}"`);
    const fits = await reopened.page.evaluate((source) => {
      const doc = new DOMParser().parseFromString(source, "image/svg+xml");
      const key = doc.querySelector<SVGGElement>('[data-export-part="key"]')!;
      const [x, y] = key
        .getAttribute("transform")!
        .match(/translate\(([-\d.]+) ([-\d.]+)\)/)!
        .slice(1)
        .map(Number);
      const frame = key.ownerSVGElement!.getAttribute("viewBox")!.split(/\s+/).map(Number);
      const background = key.querySelector("rect")!;
      return (
        x >= frame[0] &&
        y >= frame[1] &&
        x + Number(background.getAttribute("width")) <= frame[0] + frame[2] &&
        y + Number(background.getAttribute("height")) <= frame[1] + frame[3]
      );
    }, svg);
    expect(fits).toBe(true);

    await expect(
      reopened.page
        .getByRole("region", { name: "Diagram key" })
        .getByText("EXT means external system"),
    ).toBeVisible();
    await expect(
      reopened.page.getByRole("region", { name: "Diagram key" }).getByText("External connection"),
    ).toBeVisible();
    await expect(reopened.page.locator("[data-arrow=requests] path[marker-end]")).toHaveCSS(
      "stroke-dasharray",
      "8px, 4px",
    );
    await drawingCanvas(reopened.page).click({ position: { x: 6, y: 6 } });
    await removeDiagramKey(reopened.page);
    await reopened.page.getByRole("button", { name: "File", exact: true }).click();
    await reopened.page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () =>
        decodeModel(await readFile(file)).diagrams.find(({ id }) => id === "landscape-a"),
      )
      .toMatchObject({ keyVisible: false, key: { notes: ["EXT means external system"] } });
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
