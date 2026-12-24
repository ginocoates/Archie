import { removeDiagramKey } from "./support/diagram-annotation";
import { openFileExport } from "./support/open-file-export";
import { expect, test, type Page } from "@playwright/test";
import { crc32 } from "node:zlib";
import { readFile } from "node:fs/promises";
import { card, drawing, heading } from "./support/shared-facts";
import { editSettled, installWire, readModelView, wireBaseline } from "./support/model-wire";

const exportForm = (page: Page) =>
  page.getByRole("dialog", { name: "Export diagram", exact: true });
const exportItem = (page: Page) =>
  page
    .getByRole("menu", { name: "Export", exact: true })
    .getByRole("menuitem", { name: "Diagram…", exact: true });
async function visit(page: Page, viewA: boolean) {
  await page.addInitScript(() =>
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true }),
  );
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "Order context")).toBeVisible();
  if (viewA) {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "View A")).toBeFocused();
  }
}
async function requestExport(page: Page, format: "svg" | "png" | "pdf") {
  await openFileExport(page);
  await exportItem(page).click();
  await exportForm(page)
    .getByRole("combobox", { name: "Format", exact: true })
    .selectOption(format);
}
async function downloaded(page: Page, format: string, keepEvidence = true) {
  const form = exportForm(page);
  await form.getByRole("button", { name: "Prepare export", exact: true }).click();
  await expect(form.getByRole("button", { name: "Save export…", exact: true })).toBeEnabled({
    timeout: 60000,
  });
  const outgoing = page.waitForEvent("download");
  await form.getByRole("button", { name: "Save export…", exact: true }).click();
  const artifact = await outgoing;
  expect(artifact.suggestedFilename()).toMatch(new RegExp("\\." + format + "$"));
  const filename = await artifact.path();
  const bytes = await readFile(filename);
  if (keepEvidence && process.env.ARCHIE_EXPORT_EVIDENCE)
    await artifact.saveAs(process.env.ARCHIE_EXPORT_EVIDENCE + "/" + artifact.suggestedFilename());
  await expect(form).toBeHidden();
  return bytes;
}

test("File groups export commands and supports keyboard navigation at narrow widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 840 });
  await visit(page, false);
  const fileButton = page.getByRole("button", { name: "File", exact: true });
  await fileButton.click();
  const file = page.getByRole("menu", { name: "File", exact: true });
  await expect(file.getByRole("menuitem", { name: "New Model", exact: true })).toBeVisible();
  await expect(file.getByRole("menuitem", { name: "Diagram…", exact: true })).toHaveCount(0);
  await expect(file.getByRole("menuitem", { name: "Model PDF…", exact: true })).toHaveCount(0);
  await expect(file.getByRole("menuitem", { name: "Export diagram…", exact: true })).toHaveCount(0);
  const trigger = file.getByRole("menuitem", { name: "Export", exact: true });
  await trigger.press("ArrowRight");
  const submenu = page.getByRole("menu", { name: "Export", exact: true });
  const diagram = submenu.getByRole("menuitem", { name: "Diagram…", exact: true });
  await expect(diagram).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const model = submenu.getByRole("menuitem", { name: "Model PDF…", exact: true });
  await expect(model).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(submenu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(diagram).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(exportForm(page)).toBeVisible();
  await expect(file).toHaveCount(0);
});

test("SVG has layout, authored key and an embedded local font, but no selection, lint panel or external resources", async ({
  page,
  context,
}) => {
  test.setTimeout(65000);
  await visit(page, true);
  await card(page, "app-a").press("Enter");
  const authoredKey = page.locator('svg.drawing > [data-export-part="key"]');
  const keyPosition = await authoredKey.getAttribute("transform");
  expect(keyPosition).toBeTruthy();
  const acceptedCurve = await page
    .locator('[data-arrow="request"] path[marker-end]')
    .getAttribute("d");
  const titleOnCanvas = page.locator(".canvas-title");
  const descriptionOnCanvas = page.locator(".canvas-scope");
  await expect(titleOnCanvas).toHaveText("View A");
  await expect(descriptionOnCanvas).toHaveText("Order storage");
  const titleGap = await titleOnCanvas.evaluate((node) => {
    const title = node as unknown as SVGGraphicsElement;
    const description = title.ownerSVGElement!.querySelector<SVGGraphicsElement>(".canvas-scope")!;
    const box = title.getBBox();
    return description.getBBox().y - box.y - box.height;
  });
  expect(titleGap).toBeGreaterThanOrEqual(6);
  const prior = await wireBaseline(page);
  await requestExport(page, "svg");
  const bytes = await downloaded(page, "svg");
  const text = bytes.toString();
  for (const label of [
    "View A",
    "Order storage",
    "Reviewed",
    "External interface",
    "東京",
    "Requests data",
    "[HTTPS]",
    "EXT means external system",
    "Durable storage",
    "Lucide Icons and Contributors",
    "Cole Bemis",
  ])
    expect(text).toContain(label);
  expect(text).toContain(acceptedCurve);
  expect(text).toMatch(/data-arrow="incomplete"/u);
  expect(text).toMatch(/data-notation-key="fill-d16b32"/u);
  expect(text).toMatch(/marker-end="url\(#arch-/u);
  expect(text).toContain("data:font/ttf;base64,");
  expect(text).not.toMatch(/<(script|foreignObject)\b|\b(onclick|href)=|class="[^"]*selected/iu);
  expect(await wireBaseline(page)).toEqual(prior);
  const offline = await context.newPage();
  await context.setOffline(true);
  await offline.setContent(text);
  await expect(offline.locator('[data-export-part="title"]')).toContainText("View A");
  await expect(
    offline.locator('[data-element="app-a"] tspan').getByText("<<Container>>", { exact: true }),
  ).toHaveText("<<Container>>");
  await offline.evaluate(() => document.fonts.ready.then(() => undefined));
  const connector = offline.locator('[data-arrow="request"]');
  await expect(connector.locator("text")).toHaveText("Requests data[HTTPS]");
  await expect(connector.locator("rect")).toHaveCount(0);
  const padding = await offline.locator('[data-element="app-a"]').evaluate((element) => {
    const card = element.querySelector<SVGRectElement>("rect")!.getBBox();
    const text = element.querySelector<SVGTextElement>("text")!.getBBox();
    return { top: text.y - card.y, bottom: card.y + card.height - text.y - text.height };
  });
  expect(padding.top).toBeGreaterThanOrEqual(10);
  expect(padding.bottom).toBeGreaterThanOrEqual(10);
  const exportedKey = offline.locator('svg svg > [data-export-part="key"]');
  const exportedTitle = offline.locator('[data-export-part="title"]');
  const exportedDescription = offline.locator('[data-export-part="scope"]');
  await expect(exportedTitle).toHaveCount(1);
  await expect(exportedTitle).toHaveText((await titleOnCanvas.textContent()) ?? "");
  await expect(exportedDescription).toHaveCount(1);
  await expect(exportedDescription).toHaveText((await descriptionOnCanvas.textContent()) ?? "");
  expect(text).not.toContain("Scope: Order storage");
  const title = (await exportedTitle.boundingBox())!;
  const description = (await exportedDescription.boundingBox())!;
  const diagram = (await offline.locator("svg svg").first().boundingBox())!;
  const canvas = (await offline.locator("svg").first().boundingBox())!;
  expect(title.x - canvas.x).toBeGreaterThan(0);
  expect(description.x).toBeCloseTo(title.x);
  expect(title.y).toBeGreaterThanOrEqual(diagram.y);
  expect(title.y + title.height).toBeLessThanOrEqual(diagram.y + diagram.height);
  await expect(offline.locator('svg svg [data-export-part="title"]')).toHaveCount(1);
  expect(description.y - title.y - title.height).toBeGreaterThanOrEqual(5);
  expect(description.y + description.height).toBeLessThan(canvas.y + canvas.height);
  await expect(exportedKey).toHaveCount(1);
  await expect(exportedKey).toHaveAttribute("transform", keyPosition!);
  await expect(exportedKey).toContainText("EXT means external system");
  await expect(exportedKey.locator('[data-notation-key="icon-database"]')).toContainText(
    "Database icon",
  );
  const badge = offline.locator('[data-element="archive"] [data-depiction-icon="database"] svg');
  await expect(badge.locator("ellipse")).toHaveCount(1);
  await expect(badge.locator("path")).toHaveCount(2);
  const exportedRowLabel = exportedKey.locator('[data-notation-key="fill-d16b32"] > text').first();
  await expect(exportedRowLabel).toHaveAttribute("dominant-baseline", "central");
  await expect(exportedRowLabel).toHaveAttribute("alignment-baseline", "central");
  await expect(exportedKey).not.toContainText("Edit Diagram Key…");
  await expect(offline.locator('[data-diagram-note="note-a"]')).toContainText("東京");
  expect(
    await offline.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].some(
        (font) => font.family === "ArchieJP" && font.status === "loaded",
      );
    }),
  ).toBe(true);
});

async function useSketch(page: Page) {
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font", exact: true }).click();
  await page.getByRole("menuitem", { name: "Style", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Script", exact: true }).click();
  await expect(page.locator("svg.drawing")).toHaveAttribute("data-drawing-font", "draw");
  await page.keyboard.press("Escape");
}

test("Inked and Sketch export as local vectors and fonts with a non-Latin fallback", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  await visit(page, true);
  await useSketch(page);
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Drawing style", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Inked", exact: true }).click();
  const rim = await page.locator('svg.drawing [data-ink-stroke="rim"]').first().getAttribute("d");
  await page.keyboard.press("Escape");
  await requestExport(page, "svg");
  const svg = (await downloaded(page, "svg", false)).toString();
  expect(svg).toContain("The Shantell Sans Project Authors");
  expect(svg.match(/data:font\/ttf;base64,/gu)).toHaveLength(2);
  const offline = await context.newPage();
  await context.setOffline(true);
  await offline.setContent(svg);
  await expect(offline.locator('[data-ink-stroke="rim"]').first()).toHaveAttribute("d", rim!);
  await expect(offline.locator('[data-ink-stroke="tip"]').first()).toHaveAttribute(
    "d",
    /^M.*Q.*Z/u,
  );
  await expect(offline.locator('[data-export-part="title"] text')).toHaveAttribute(
    "font-family",
    "ArchieSketch",
  );
  await expect(offline.locator('[data-diagram-note="note-a"] text').last()).toHaveAttribute(
    "font-family",
    "ArchieJP",
  );
  const embedded = await offline.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((font) => font.status === "loaded")
      .map((font) => font.family);
  });
  expect(embedded).toEqual(expect.arrayContaining(["ArchieSketch", "ArchieJP"]));
  await offline.close();
  await context.setOffline(false);

  await requestExport(page, "png");
  expect((await downloaded(page, "png", false)).subarray(0, 8).toString("hex")).toBe(
    "89504e470d0a1a0a",
  );
  await requestExport(page, "pdf");
  const pdf = (await downloaded(page, "pdf", false)).toString("latin1");
  expect(pdf).toMatch(/\/BaseFont \/ArchieSketch\b/u);
  expect(pdf).toMatch(/\/BaseFont \/ArchieJP\b/u);
});

test("PNG carries the exact icon licence in a valid Copyright chunk only when icons render", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", {
      configurable: true,
      value(this: HTMLCanvasElement, callback: BlobCallback, ...args: [string?, number?]) {
        original.call(
          this,
          (blob) => {
            Object.defineProperty(window, "rawCanvasExport", { value: blob, configurable: true });
            callback(blob);
          },
          ...args,
        );
      },
    });
  });
  await visit(page, false);
  const rawCanvasPng = async () =>
    Buffer.from(
      await page.evaluate(async () => {
        const blob = Reflect.get(window, "rawCanvasExport") as Blob;
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      }),
    );
  await requestExport(page, "png");
  expect(await downloaded(page, "png", false)).toEqual(await rawCanvasPng());

  await card(page, "system-a").dblclick();
  await expect(heading(page, "View A")).toBeFocused();
  await requestExport(page, "png");
  const png = await downloaded(page, "png", false);
  const raw = await rawCanvasPng();
  const start = raw.length - 12;
  const length = png.readUInt32BE(start);
  const typeAndData = png.subarray(start + 4, start + 8 + length);
  const afterCrc = start + 12 + length;
  expect(typeAndData.toString("utf8")).toBe(
    "iTXtCopyright\0\0\0\0\0" +
      (await readFile("packages/editor/assets/icons/LICENSE.lucide.txt", "utf8")),
  );
  expect(png.readUInt32BE(afterCrc - 4)).toBe(crc32(typeAndData));
  expect(Buffer.concat([png.subarray(0, start), png.subarray(afterCrc)])).toEqual(raw);
});

test("PNG crosses tile boundaries, preserves colour, and shows both caption lines at bottom left", async ({
  page,
}) => {
  test.setTimeout(90000);
  await visit(page, true);
  // Put the caption on its own path. The path should have a clear break
  // through the text without adding a painted rectangle behind the label.
  const arrow = page.locator('[data-arrow="request"]');
  await arrow.press("Enter");
  const baseline = await wireBaseline(page);
  await page.getByRole("combobox", { name: "Route", exact: true }).selectOption("straight");
  await editSettled(page, baseline, (intent) => intent.type === "editArrow");
  const appearance = page.getByRole("group", { name: "Arrow appearance", exact: true });
  const lineBaseline = await wireBaseline(page);
  await appearance.getByRole("combobox", { name: "Line style", exact: true }).selectOption("solid");
  await editSettled(page, lineBaseline, (intent) => intent.type === "setArrowAppearance");
  for (const [axis, value] of [
    ["X", "465"],
    ["Y", "250"],
  ]) {
    const baseline = await wireBaseline(page);
    const field = page.getByRole("spinbutton", { name: "Label " + axis, exact: true });
    await field.fill(value);
    await field.press("Enter");
    await editSettled(page, baseline, (intent) => intent.type === "editArrow");
  }
  await requestExport(page, "svg");
  const svg = (await downloaded(page, "svg")).toString();
  const svgLayout = await page.evaluate((xml) => {
    const root = new DOMParser().parseFromString(xml, "image/svg+xml").documentElement;
    const arrowText = root.querySelector('[data-arrow="request"] tspan')!;
    const drawing = arrowText.closest("svg")!;
    const arrow = arrowText.closest('[data-arrow="request"]')!;
    const tip = arrow.querySelector("path[marker-end]")!;
    if (tip.closest("[clip-path]")) throw Error("The arrowhead must not be clipped");
    if (arrowText.closest("g")!.querySelector("rect"))
      throw Error("Vector export must not add a label plate");
    const [worldX, worldY] = drawing.getAttribute("viewBox")!.split(" ").map(Number);
    const [originX, originY] = drawing
      .parentElement!.getAttribute("transform")!
      .match(/-?\d+(?:\.\d+)?/g)!
      .map(Number);
    const labelX = originX - worldX + Number(arrowText.getAttribute("x"));
    const lineY = originY - worldY + 250;
    function point(part: string) {
      const line = root.querySelector<SVGTextElement>(`[data-export-part="${part}"] > text`)!;
      const block = line.parentElement?.parentElement;
      if (!(block instanceof SVGGElement)) throw Error("Missing diagram title block");
      const pose = block.transform.baseVal.consolidate()!.matrix;
      const local = new DOMPoint(
        Number(line.getAttribute("x")),
        Number(line.getAttribute("y")),
      ).matrixTransform(pose);
      return {
        x: Math.round(originX - worldX + local.x),
        y: Math.round(originY - worldY + local.y),
      };
    }
    return {
      insideLabel: { x: labelX + 43, y: lineY },
      outsideLabel: { x: labelX + 104, y: lineY },
      width: Number(root.getAttribute("width")),
      height: Number(root.getAttribute("height")),
      title: point("title"),
      description: point("scope"),
    };
  }, svg);
  await requestExport(page, "png");
  const bytes = await downloaded(page, "png");
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  expect({ width, height }).toEqual({ width: svgLayout.width * 2, height: svgLayout.height * 2 });
  expect(width).toBeGreaterThan(2048);
  expect(height).toBeGreaterThan(1024);
  const samples = await page.evaluate(
    async ({ image, title, description, insideLabel, outsideLabel }) => {
      const element = new Image();
      element.src = image;
      await element.decode();
      const c = document.createElement("canvas");
      c.width = element.width;
      c.height = element.height;
      const d = c.getContext("2d")!;
      d.drawImage(element, 0, 0);
      const data = d.getImageData(0, 0, c.width, c.height).data;
      let orange = 0,
        farOpaque = 0;
      for (let y = 0; y < c.height; y += 3)
        for (let x = 0; x < c.width; x += 3) {
          const i = (y * c.width + x) * 4;
          if (data[i] === 209 && data[i + 1] === 107 && data[i + 2] === 50 && data[i + 3] === 255)
            orange++;
          if (x > 2048 && y > 1024 && data[i + 3] === 255) farOpaque++;
        }
      const alpha = (x: number, y: number) => data[(y * c.width + x) * 4 + 3];
      const seamIsOpaque = [1023, 1024, 2047, 2048].every((x) =>
        [20, 420, 1023, 1024, c.height - 10].every((y) => alpha(x, y) === 255),
      );
      function ink(x0: number, y0: number, width: number, height: number) {
        let count = 0;
        for (let y = y0; y < y0 + height; y++)
          for (let x = x0; x < x0 + width; x++) {
            const i = (y * c.width + x) * 4;
            if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2]) count++;
          }
        return count;
      }
      return {
        orange,
        insidePixel: Array.from(d.getImageData(insideLabel.x * 2, insideLabel.y * 2, 1, 1).data),
        outsidePixel: Array.from(d.getImageData(outsideLabel.x * 2, outsideLabel.y * 2, 1, 1).data),
        backgroundPixel: Array.from(data.slice(0, 4)),
        farOpaque,
        seamIsOpaque,
        width: c.width,
        height: c.height,
        topMarginInk: ink(0, 0, c.width, 40),
        titleInk: ink(title.x * 2, title.y * 2 - 35, 220, 40),
        descriptionInk: ink(description.x * 2, description.y * 2 - 26, 220, 31),
      };
    },
    {
      image: "data:image/png;base64," + bytes.toString("base64"),
      title: svgLayout.title,
      description: svgLayout.description,
      insideLabel: svgLayout.insideLabel,
      outsideLabel: svgLayout.outsideLabel,
    },
  );
  expect(samples).toMatchObject({ width, height, seamIsOpaque: true, topMarginInk: 0 });
  expect(samples.orange).toBeGreaterThan(100);
  expect(samples.insidePixel).toEqual(samples.backgroundPixel);
  expect(samples.outsidePixel).not.toEqual(samples.backgroundPixel);
  expect(samples.farOpaque).toBeGreaterThan(100);
  expect(samples.titleInk).toBeGreaterThan(100);
  expect(samples.descriptionInk).toBeGreaterThan(100);
});

test("printable PDF tiles the same diagram at 100% and remains a real PDF with vector pages", async ({
  page,
}) => {
  test.setTimeout(110000);
  await visit(page, true);
  await requestExport(page, "pdf");
  await exportForm(page)
    .getByRole("combobox", { name: "Page scale", exact: true })
    .selectOption("tile");
  if (process.env.ARCHIE_EXPORT_UI_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_EXPORT_UI_SCREENSHOT });
  const bytes = await downloaded(page, "pdf");
  const pdf = bytes.toString("latin1");
  expect(pdf).toMatch(/^%PDF-/u);
  expect((pdf.match(/\/Type \/Page\b/gu) ?? []).length).toBeGreaterThan(1);
  expect(pdf).toMatch(/\/FontFile2/u);
  expect(pdf).toMatch(/%%EOF\s*$/u);
});

test("an export during a captured drag uses accepted geometry and leaves collapsed details hidden", async ({
  page,
}) => {
  test.setTimeout(65000);
  await visit(page, false);
  const target = card(page, "system-a").locator("rect.card");
  const box = (await target.boundingBox())!;
  const originalX = await target.getAttribute("x");
  const prior = await wireBaseline(page);
  const x = box.x + box.width * 0.84,
    y = box.y + box.height * 0.83;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 46, y + 20, { steps: 5 });
  await expect(target).not.toHaveAttribute("x", originalX!);
  await page.getByRole("button", { name: "File", exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: "Export", exact: true }).press("ArrowRight");
  await exportItem(page).press("Enter");
  await page.mouse.up();
  const bytes = await downloaded(page, "svg");
  const text = bytes.toString();
  expect(text).toContain("Order context");
  expect(text).not.toContain("Private hidden detail");
  const geometry = await page.evaluate((svg) => {
    const root = new DOMParser().parseFromString(svg, "image/svg+xml");
    return root.querySelector('g[data-element="system-a"] rect')?.getAttribute("x");
  }, text);
  expect(geometry).toBe(originalX);
  expect(await wireBaseline(page)).toEqual(prior);
});

test("legacy exports retain the session’s effective theme, not a built-in substitute", async ({
  page,
}) => {
  test.setTimeout(65000);
  await page.addInitScript(() => localStorage.setItem("archie.editor.theme", "paper-plum"));
  await visit(page, false);
  await expect(page.locator(".workspace")).toHaveAttribute("data-theme", "paper-plum");
  await requestExport(page, "svg");
  const bytes = await downloaded(page, "svg");
  expect(bytes.toString()).toContain('fill="rgb(243, 239, 236)"');
});

test("an oversized PNG fails before opening a destination picker", async ({ page }) => {
  await visit(page, false);
  await drawing(page, "Oversized landscape");
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: () => {
        document.documentElement.dataset.exportPickerInvoked = "yes";
        throw Error("Unexpected destination picker");
      },
    });
  });
  await requestExport(page, "png");
  await exportForm(page)
    .getByRole("combobox", { name: "PNG resolution", exact: true })
    .selectOption("3");
  await exportForm(page).getByRole("button", { name: "Prepare export", exact: true }).click();
  await expect(exportForm(page).getByRole("alert")).toContainText("This PNG is too large");
  await expect(
    exportForm(page).getByRole("button", { name: "Save export…", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-export-picker-invoked", "yes");
});

test("the hosted picker is called only by explicit Save and will not write a nonempty destination", async ({
  page,
}) => {
  test.setTimeout(65000);
  await visit(page, true);
  await page.evaluate(() => {
    const root = document.documentElement;
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: async () => {
        root.dataset.savePicker = navigator.userActivation.isActive ? "active" : "inactive";
        return {
          name: "existing.svg",
          getFile: async () => new File(["earlier export"], "existing.svg"),
          createWritable: async () => {
            root.dataset.exportOverwrite = "yes";
            throw Error("Existing bytes would be overwritten");
          },
        };
      },
    });
  });
  await requestExport(page, "svg");
  await exportForm(page).getByRole("button", { name: "Prepare export", exact: true }).click();
  await expect(
    exportForm(page).getByRole("button", { name: "Save export…", exact: true }),
  ).toBeEnabled({ timeout: 45000 });
  await expect(page.locator("html")).not.toHaveAttribute("data-save-picker", /./);
  await exportForm(page).getByRole("button", { name: "Save export…", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-save-picker", "active");
  await expect(exportForm(page).getByRole("alert")).toContainText("already contains data");
  await expect(page.locator("html")).not.toHaveAttribute("data-export-overwrite", "yes");
});

test("greyscale fit PDF is a printable page while retaining vector text", async ({ page }) => {
  test.setTimeout(110000);
  await visit(page, false);
  await requestExport(page, "pdf");
  await exportForm(page).getByRole("checkbox", { name: "Greyscale", exact: true }).check();
  const bytes = await downloaded(page, "pdf");
  const pdf = bytes.toString("latin1");
  expect((pdf.match(/\/Type \/Page\b/gu) ?? []).length).toBe(1);
  expect(pdf).toMatch(/\/FontFile2/u);
});

test("an explicitly hidden diagram key is excluded from the next SVG", async ({ page }) => {
  await visit(page, true);
  await expect(page.getByRole("region", { name: "Diagram key", exact: true })).toContainText(
    "EXT means external system",
  );
  await removeDiagramKey(page);
  await expect
    .poll(
      async () =>
        (await readModelView(page)).model.diagrams.find((diagram) => diagram.title === "View A")
          ?.keyVisible,
    )
    .toBe(false);
  await requestExport(page, "svg");
  const svg = (await downloaded(page, "svg", false)).toString();
  expect(svg).toContain("Order storage");
  expect(svg).not.toContain("EXT means external system");
  expect(svg).not.toContain("data-notation-key=");
});

test("editing an actual colour swatch is included in the next SVG", async ({ page }) => {
  test.setTimeout(65000);
  await visit(page, true);
  const key = page.getByRole("region", { name: "Diagram key", exact: true });
  await expect(key.locator("[data-notation-key=fill-d16b32]")).toContainText("Reviewed");
  await key.press("Enter");
  const keyEditor = page.getByRole("form", { name: "Diagram key properties", exact: true });
  const explanation = keyEditor.getByRole("textbox", {
    name: "Explanation for Fill #d16b32",
    exact: true,
  });
  await explanation.fill("Ready for review");
  await explanation.press("Tab");
  await expect(key.locator("[data-notation-key=fill-d16b32]")).toContainText("Ready for review");
  await requestExport(page, "svg");
  expect((await downloaded(page, "svg", false)).toString()).toContain("Ready for review");
});

test("model PDF downloads all diagrams, without using the one-diagram picker", async ({ page }) => {
  test.setTimeout(90000);
  await visit(page, true);
  // Select Sketch from a child, then export from the unedited root.
  await useSketch(page);
  await page.getByRole("button", { name: "System Context", exact: true }).click();
  await expect(page.locator("svg.drawing")).toHaveAttribute("data-drawing-font", "draw");
  // A supported browser can still download the whole-model export directly.
  await page.evaluate(() =>
    Object.defineProperty(window, "showSaveFilePicker", {
      value: () => {
        throw Error("Model PDF must use download");
      },
      configurable: true,
    }),
  );
  const prior = await wireBaseline(page);
  const exports = await openFileExport(page);
  await exports.getByRole("menuitem", { name: "Model PDF…", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Export model as PDF", exact: true });
  await expect(form.getByText("3 drawings · one page per drawing")).toBeVisible();
  await form.getByRole("button", { name: "Prepare export" }).click();
  const save = form.getByRole("button", { name: "Download PDF", exact: true });
  await expect(save).toBeFocused({ timeout: 60000 });
  const outgoing = page.waitForEvent("download");
  await save.click();
  const artifact = await outgoing;
  expect(artifact.suggestedFilename()).toBe("Diagram export example.pdf");
  if (process.env.ARCHIE_EXPORT_EVIDENCE)
    await artifact.saveAs(process.env.ARCHIE_EXPORT_EVIDENCE + "/Model PDF.pdf");
  const pdf = (await readFile(await artifact.path())).toString("latin1");
  expect(pdf).toContain("Lucide Icons and Contributors");
  expect(pdf).toContain("Cole Bemis");
  expect(pdf).toMatch(/\/Count 3\b/u);
  expect(pdf).toMatch(/\/BaseFont \/ArchieSketch\b/u);
  expect(await wireBaseline(page)).toEqual(prior);
  await expect(heading(page, "Order context")).toBeVisible();
});

test("a completely empty model offers neither a diagram export nor a model PDF", async ({
  page,
}) => {
  await visit(page, false);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "New Model", exact: true }).click();
  const name = page.getByRole("textbox", { name: "Model name", exact: true });
  const discard = page
    .getByRole("dialog", { name: "Save changes before creating a new model?" })
    .getByRole("button", { name: "Discard", exact: true });
  await expect(name.or(discard)).toBeVisible();
  if (await discard.isVisible()) await discard.click();
  await name.fill("Empty export check");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(heading(page, "Empty export check")).toBeVisible();
  const exports = await openFileExport(page);
  await expect(exports.getByRole("menuitem", { name: "Diagram…", exact: true })).toBeDisabled();
  await expect(exports.getByRole("menuitem", { name: "Model PDF…", exact: true })).toBeDisabled();
});

test("cancelling the save picker keeps the prepared export ready and restores keyboard focus", async ({
  page,
}) => {
  test.setTimeout(65000);
  await visit(page, false);
  await page.evaluate(() => {
    const root = document.documentElement;
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: () =>
        new Promise((_, reject) => {
          root.dataset.pickerOpen = "true";
          document.addEventListener(
            "cancel-test-picker",
            () => reject(new DOMException("Cancelled", "AbortError")),
            { once: true },
          );
        }),
    });
  });
  await requestExport(page, "svg");
  const form = exportForm(page);
  const fileButton = page.getByRole("button", { name: "File", exact: true });
  const save = form.getByRole("button", { name: "Save export…", exact: true });
  await form.getByRole("button", { name: "Prepare export" }).click();
  await expect(save).toBeFocused({ timeout: 45000 });
  await save.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-picker-open", "true");
  await expect(form.getByRole("status")).toHaveText("Saving export…");
  await expect(save).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(form).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("cancel-test-picker")));
  await expect(save).toBeFocused();
  await expect(form.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(fileButton).toBeFocused();
});

test("SVG and PDF use the same fitted height as a manually sized canvas container", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  await visit(page, true);
  const chosen = card(page, "app-a");
  await chosen.press("Enter");
  const panel = page.locator(".properties");
  const width = panel.getByRole("spinbutton", { name: "Width", exact: true });
  const height = panel.getByRole("spinbutton", { name: "Height", exact: true });
  await width.fill("160");
  await width.press("Enter");
  await expect(chosen.locator(".card")).toHaveAttribute("width", "160");
  await height.fill("60");
  await height.press("Enter");
  await expect
    .poll(
      async () =>
        (await readModelView(page)).model.diagrams
          .find((d) => d.id === "view-a")
          ?.placements.find((p) => p.element === "app-a")?.size,
    )
    .toEqual({ width: 160, height: 60 });
  const details = panel.getByRole("textbox", { name: "Responsibility", exact: true });
  await details.fill("Retain recoverable versions.\nWrite snapshots.\nComplete.");
  await details.press("Tab");
  await expect(chosen.locator(".card-description").last()).toHaveText("Complete.");
  const measured = await chosen.evaluate((shape) => {
    const rect = shape.querySelector<SVGRectElement>("rect.card")!.getBBox();
    const text = shape.querySelector<SVGTextElement>("text")!.getBBox();
    return {
      width: rect.width,
      height: rect.height,
      top: text.y - rect.y,
      bottom: rect.y + rect.height - text.y - text.height,
    };
  });
  expect(measured).toMatchObject({ width: 160 });
  expect(measured.height).toBeGreaterThan(160);
  expect(Math.min(measured.top, measured.bottom)).toBeGreaterThanOrEqual(10);
  if (process.env.ARCHIE_184_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_184_SCREENSHOT });

  await requestExport(page, "svg");
  const svg = await downloaded(page, "svg");
  const offline = await context.newPage();
  await offline.setContent(svg.toString());
  await offline.evaluate(() => document.fonts.ready.then(() => undefined));
  const exportedShape = offline.locator('[data-element="app-a"]');
  const fitted = await exportedShape.evaluate((shape) => {
    const face = shape.querySelector<SVGRectElement>("rect")!.getBBox();
    const text = shape.querySelector<SVGTextElement>("text")!.getBBox();
    return {
      width: face.width,
      height: face.height,
      bottom: face.y + face.height - text.y - text.height,
    };
  });
  expect(fitted).toMatchObject({ width: measured.width, height: measured.height });
  expect(fitted.bottom).toBeGreaterThanOrEqual(10);
  await expect(exportedShape).toContainText("Complete.");
  await offline.close();

  await requestExport(page, "pdf");
  const pdf = await downloaded(page, "pdf");
  expect(pdf.toString("latin1")).toMatch(/^%PDF-/u);
});

test("SVG keeps the selected model font size in the diagram and grows the key with it", async ({
  page,
  context,
}) => {
  await visit(page, true);
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font Size", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "20 px", exact: true }).click();
  await expect(page.locator("svg.drawing .card-name").first()).toHaveCSS("font-size", "20px");
  await page.keyboard.press("Escape");
  const keyPosition = await page
    .locator('svg.drawing [data-export-part="key"]')
    .getAttribute("transform");
  expect(keyPosition).toContain("scale(1.25)");
  await requestExport(page, "svg");
  const offline = await context.newPage();
  await offline.setContent((await downloaded(page, "svg", false)).toString());
  await expect(offline.locator("[data-element] text").first()).toHaveCSS("font-size", "20px");
  await expect(offline.locator('[data-export-part="key"]')).toHaveAttribute(
    "transform",
    keyPosition!,
  );
});

test("export crops to content, not the expanded canvas camera", async ({ page }) => {
  await visit(page, true);
  await requestExport(page, "svg");
  const original = (await downloaded(page, "svg", false)).toString();
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  const rect = (await canvas.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  const originalFrame = await canvas.locator("svg.drawing").getAttribute("viewBox");
  await page.mouse.wheel(-2000, -1400);
  await expect(canvas.locator("svg.drawing")).not.toHaveAttribute("viewBox", originalFrame!);
  await requestExport(page, "svg");
  const after = (await downloaded(page, "svg", false)).toString();
  expect(after.match(/viewBox="([^"]+)"/)?.[1]).toEqual(original.match(/viewBox="([^"]+)"/)?.[1]);
});

test("formatted notes export their fold, text alignment, fill, and licensed icon", async ({
  page,
}) => {
  await visit(page, true);
  const note = page.locator('[data-diagram-note="note-a"]');
  await note.press("Enter");
  const form = page.getByRole("group", { name: "Note formatting" });
  await form.getByLabel("Text alignment").selectOption("center");
  await expect(note.locator("text")).toHaveAttribute("text-anchor", "middle");
  await form.getByRole("button", { name: "Teal #258780" }).click();
  await expect(note.locator(".note-paper")).toHaveAttribute("fill", "#258780");
  await form.getByRole("button", { name: "Icon: No icon" }).click();
  await form.getByRole("searchbox", { name: "Search icons" }).fill("database");
  await form.getByRole("button", { name: "Database", exact: true }).click();
  await expect(note.locator('[data-depiction-icon="database"]')).toBeVisible();
  const expectedOutline = await note.locator(".note-paper").getAttribute("d");

  await requestExport(page, "svg");
  const svg = (await downloaded(page, "svg", false)).toString();
  const exported = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "image/svg+xml");
    const note = doc.querySelector('[data-diagram-note="note-a"]');
    return {
      outline: note?.querySelector(":scope > path")?.getAttribute("d"),
      paths: note?.querySelectorAll(":scope > path").length,
      alignment: note?.querySelector("text")?.getAttribute("text-anchor"),
      ink: note?.querySelector("text")?.getAttribute("fill"),
      hasIcon: !!note?.querySelector('[data-depiction-icon="database"] svg'),
      fill: note?.querySelector(":scope > path")?.getAttribute("fill"),
      hasNotice: doc.querySelector("metadata")?.textContent?.includes("ISC License"),
    };
  }, svg);
  expect(exported).toEqual({
    outline: expectedOutline,
    paths: 2,
    alignment: "middle",
    ink: "rgb(0, 0, 0)",
    fill: "rgb(37, 135, 128)",
    hasIcon: true,
    hasNotice: true,
  });
});

test("exports keep the canvas positions of a moved title and diagram key", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  await visit(page, true);
  await page.getByRole("button", { name: "Fit to diagram", exact: true }).click();
  const canvas = page.locator("svg.drawing");
  const title = canvas.locator("[data-diagram-title-block]");
  const key = canvas.locator('[data-export-part="key"]');
  async function move(
    annotation: typeof title,
    handle: typeof title,
    dx: number,
    dy: number,
    type: "setDiagramTitleBlock" | "setDiagramKeyPosition",
  ) {
    const original = await annotation.getAttribute("transform");
    const before = await wireBaseline(page);
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
    await editSettled(page, before, (intent) => intent.type === type);
    await expect(annotation).not.toHaveAttribute("transform", original!);
    return (await annotation.getAttribute("transform"))!;
  }
  const titlePosition = await move(
    title,
    title.locator(".canvas-title"),
    -45,
    -70,
    "setDiagramTitleBlock",
  );
  const keyPosition = await move(
    key,
    key.getByText("Diagram key", { exact: true }),
    55,
    35,
    "setDiagramKeyPosition",
  );

  await requestExport(page, "svg");
  const svg = await downloaded(page, "svg");
  const exported = await context.newPage();
  await exported.setContent(svg.toString());
  await expect(exported.locator('g:has(> [data-export-part="title"])')).toHaveAttribute(
    "transform",
    titlePosition,
  );
  await expect(exported.locator('[data-export-part="key"]')).toHaveAttribute(
    "transform",
    keyPosition,
  );
  await exported.close();

  const exports = await openFileExport(page);
  await exports.getByRole("menuitem", { name: "Model PDF…", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Export model as PDF", exact: true });
  await form.getByRole("button", { name: "Prepare export" }).click();
  const outgoing = page.waitForEvent("download");
  await form.getByRole("button", { name: "Download PDF", exact: true }).click();
  const artifact = await outgoing;
  if (process.env.ARCHIE_EXPORT_EVIDENCE)
    await artifact.saveAs(process.env.ARCHIE_EXPORT_EVIDENCE + "/Moved annotations.pdf");
  expect((await readFile(await artifact.path())).toString("latin1")).toMatch(/\/Count 3\b/u);
});
