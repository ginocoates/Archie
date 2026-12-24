import { addDiagramKey, removeDiagramKey } from "./support/diagram-annotation";
import { expect, test, type Page } from "@playwright/test";
import {
  canvasMenu,
  drawingCanvas,
  openNavigatorCreateForm,
  setCanvasZoom,
} from "./support/canvas-menu";
import { card, drawing, heading } from "./support/shared-facts";
import {
  editSettled,
  holdWorkerEdit,
  installWire,
  readModelView,
  wireBaseline,
} from "./support/model-wire";

const key = (page: Page) => page.getByRole("region", { name: "Diagram key", exact: true });
const layout = (page: Page, id: string) => page.locator(`[data-arrow="${id}"] path[marker-end]`);
const visibleRows = (page: Page) => key(page).locator("[data-notation-key]");
const scopedRow = (page: Page, id: string) => key(page).locator(`[data-notation-key="${id}"]`);

async function openApp(page: Page) {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
}
const keyVisible = addDiagramKey;
async function openLineAppearance(page: Page) {
  const arrow = page.locator('[data-arrow="requests"]');
  await arrow.focus();
  await arrow.press("Enter");
  return page.getByRole("group", { name: "Arrow appearance", exact: true });
}
async function setLine(page: Page, line: "solid" | "dashed" | "dotted" | "") {
  const dialog = await openLineAppearance(page);
  await dialog.getByRole("combobox", { name: "Line style", exact: true }).selectOption(line);
}
async function editKey(page: Page) {
  await key(page).click();
  const editor = page.getByRole("form", { name: "Diagram key properties", exact: true });
  await expect(editor).toBeVisible();
  return editor;
}
async function go(page: Page, title: string) {
  await drawing(page, title);
  await expect(heading(page, title)).toBeVisible();
}

test("context title and scope are readable without changing identity, placements or ownership", async ({
  page,
}) => {
  await openApp(page);
  const original = (await readModelView(page)).model!.diagrams[0];
  const baseline = await wireBaseline(page);
  const canvas = drawingCanvas(page);
  await canvas.press("Shift+F10");
  await expect(canvasMenu(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(canvas).toBeFocused();
  expect(await wireBaseline(page)).toEqual(baseline);
  await canvas.click({ position: { x: 6, y: 6 } });
  const editor = page.getByRole("form", { name: "Diagram properties" });
  const title = editor.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Context A");
  await title.press("Enter");
  const description = editor.getByRole("textbox", { name: "Description", exact: true });
  await description.fill("Scope A");
  await description.press("Tab");
  await expect(heading(page, "Context A")).toBeVisible();
  await expect(page.locator(".canvas-scope")).toHaveText("Scope A");
  await expect
    .poll(async () => (await readModelView(page)).model!.diagrams[0])
    .toEqual({
      ...original,
      title: "Context A",
      customTitle: true,
      scopeText: "Scope A",
    });
});

test("a blank canvas click opens Properties for that diagram", async ({ page }) => {
  await openApp(page);
  const canvas = drawingCanvas(page);
  const form = page.getByRole("form", { name: "Diagram properties" });
  await card(page, "system-a").locator(".card-name").click();
  await expect(form).toHaveCount(0);
  await canvas.click({ position: { x: 6, y: 6 } });
  await expect(form).toBeVisible();
  await expect(card(page, "system-a")).toHaveAttribute("aria-pressed", "false");

  await expect(form.getByRole("button")).toHaveCount(0);
  const titleField = form.getByRole("textbox", { name: "Title", exact: true });
  await titleField.fill("Fulfilment");
  await titleField.press("Enter");
  const description = form.getByRole("textbox", { name: "Description", exact: true });
  await description.fill("Shipping context");
  await description.press("Tab");
  const title = heading(page, "Fulfilment");
  const scope = page.locator(".canvas-scope");
  await expect(scope).toHaveText("Shipping context");
  await expect(title).toBeVisible();
  await expect(scope).toBeVisible();
  const frame = (await canvas.boundingBox())!;
  const box = (await scope.boundingBox())!;
  expect(box.x).toBeGreaterThan(frame.x);
  await addDiagramKey(page);
  expect((await title.boundingBox())!.x).toBe((await scope.boundingBox())!.x);

  await expect
    .poll(async () => (await readModelView(page)).model.diagrams[0])
    .toMatchObject({
      title: "Fulfilment",
      scopeText: "Shipping context",
      keyVisible: true,
    });

  await go(page, "Landscape A");
  await expect(key(page)).toHaveCount(0);
  await go(page, "Fulfilment");
  await expect(key(page)).toBeVisible();
  await canvas.click({ position: { x: 6, y: 6 } });
  await removeDiagramKey(page);
  await expect(key(page)).toHaveCount(0);
  await expect
    .poll(async () => (await readModelView(page)).model.diagrams[0].keyVisible)
    .toBe(false);
});

test("a queued diagram field uses our accepted revision and preserves its sibling", async ({
  page,
}) => {
  await holdWorkerEdit(page, "setDiagramDetails");
  await openApp(page);
  await drawingCanvas(page).click({ position: { x: 6, y: 6 } });
  const form = page.getByRole("form", { name: "Diagram properties", exact: true });
  const title = form.getByRole("textbox", { name: "Title", exact: true });
  const description = form.getByRole("textbox", { name: "Description", exact: true });
  await title.fill("Order flow");
  await title.press("Tab");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  await description.fill("First line");
  await description.press("Enter");
  await description.pressSequentially("Second line");
  await expect(description).toHaveValue("First line\nSecond line");
  await description.press("Tab");
  const release = async () => {
    await expect.poll(() => page.evaluate(() => Boolean(window.archieReleaseHeldEdit))).toBe(true);
    await page.evaluate(() => {
      const send = window.archieReleaseHeldEdit;
      delete window.archieReleaseHeldEdit;
      send?.();
    });
  };
  await release();
  await expect(heading(page, "Order flow")).toBeVisible();
  await release();
  await expect
    .poll(async () => (await readModelView(page)).model.diagrams[0].scopeText)
    .toBe("First line\nSecond line");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Undo Edit diagram details", exact: true }).click();
  await expect(heading(page, "Order flow")).toBeVisible();
  await expect(description).toHaveValue("");
});

test("diagram key labels stay left aligned and centred on their samples across fonts and scales", async ({
  page,
}) => {
  await openApp(page);
  await keyVisible(page);

  const selectFont = async (section: "Style" | "Font Size", name: string) => {
    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("menuitem", { name: "Font", exact: true }).click();
    await page.getByRole("menuitem", { name: section, exact: true }).click();
    await page.getByRole("menuitemradio", { name, exact: true }).click();
    await page.keyboard.press("Escape");
  };
  const measure = async () => {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const measurements = await visibleRows(page).evaluateAll((rows) =>
      rows.map((row) => {
        const sample = row.querySelector("svg")!.getBoundingClientRect();
        const label = row.querySelector("text")!.getBoundingClientRect();
        return {
          offset: label.y + label.height / 2 - (sample.y + sample.height / 2),
          labelX: label.x,
          titleGap:
            (label.y - row.parentElement!.querySelector("text")!.getBoundingClientRect().bottom) /
            (sample.height / 40),
          sampleRight: sample.right,
        };
      }),
    );
    expect(measurements).toHaveLength(3);
    for (const row of measurements) {
      expect(Math.abs(row.offset)).toBeLessThan(2);
      expect(row.labelX).toBeCloseTo(measurements[0].labelX, 1);
      expect(row.labelX - row.sampleRight).toBeGreaterThan(2);
      expect(row.titleGap).toBeGreaterThan(8);
    }
  };

  await measure();
  const canvas = page.locator("svg.drawing");
  for (const [name, font] of [
    ["Serif", "serif"],
    ["Monospace", "mono"],
    ["Script", "draw"],
  ] as const) {
    await selectFont("Style", name);
    await expect(canvas).toHaveAttribute("data-drawing-font", font);
    await measure();
  }
  if (process.env.ARCHIE_170_SCREENSHOT) {
    await key(page).screenshot({ path: process.env.ARCHIE_170_SCREENSHOT });
  }
  for (const size of [12, 20]) {
    await selectFont("Font Size", size + " px");
    await expect(canvas).toHaveAttribute("data-drawing-font-size", String(size));
    await measure();
  }
  const editor = await editKey(page);
  const explanation = editor.getByLabel("Explanation for Software system", { exact: true });
  await explanation.fill("This custom explanation wraps onto a second line.");
  await explanation.press("Tab");
  await expect(scopedRow(page, "system")).toContainText(/This custom explanation/);
  const inRow = scopedRow(page, "system").locator("text");
  expect(await inRow.count()).toBeGreaterThanOrEqual(3);
  const [label, firstDetail, secondDetail] = await inRow.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { top, bottom } = node.getBoundingClientRect();
      return { top, bottom };
    }),
  );
  expect(firstDetail.top - label.bottom).toBeGreaterThan(3);
  expect(secondDetail.top).toBeGreaterThanOrEqual(firstDetail.bottom);
  if (process.env.ARCHIE_170_SCREENSHOT) {
    await key(page).screenshot({
      path: process.env.ARCHIE_170_SCREENSHOT.replace(/\.png$/, "-wrapped.png"),
    });
  }
});

test("the diagram key pans and zooms with the drawing", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 740 });
  await openApp(page);
  const canvas = drawingCanvas(page);
  await keyVisible(page);
  const legend = key(page);
  const shape = card(page, "system-a");
  await expect(page.locator("svg.drawing").locator("[data-export-part=key]")).toHaveCount(1);
  await setCanvasZoom(page, 100);
  const startLegend = (await legend.boundingBox())!;
  const startShape = (await shape.boundingBox())!;

  await setCanvasZoom(page, 200);
  await expect
    .poll(async () => Math.round((await legend.boundingBox())!.width / startLegend.width))
    .toBe(2);
  const zoomedLegend = (await legend.boundingBox())!;
  const zoomedShape = (await shape.boundingBox())!;
  expect(zoomedLegend.y - zoomedShape.y).toBeCloseTo(2 * (startLegend.y - startShape.y), 0);

  const bounds = (await canvas.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(bounds.x + bounds.width / 2 - 90, bounds.y + bounds.height / 2 - 70);
  await page.mouse.up({ button: "middle" });
  await expect
    .poll(async () => Math.round((await legend.boundingBox())!.x - zoomedLegend.x))
    .toBe(-90);
  const pannedLegend = (await legend.boundingBox())!;
  const pannedShape = (await shape.boundingBox())!;
  expect(pannedLegend.y - zoomedLegend.y).toBeCloseTo(pannedShape.y - zoomedShape.y, 0);
  expect(pannedLegend.x - zoomedLegend.x).toBeCloseTo(pannedShape.x - zoomedShape.x, 0);
});

test("the key defaults to the drawing's bottom right and keeps a dragged position", async ({
  page,
}) => {
  await openApp(page);
  await keyVisible(page);
  const legend = key(page);
  const initial = await legend.getAttribute("transform");
  const bounds = await legend.evaluate((node) => {
    const group = node as unknown as SVGGElement;
    const svg = group.ownerSVGElement!;
    const shapes = Array.from(svg.querySelectorAll<SVGGraphicsElement>(":scope > [data-element]"));
    const right = Math.max(
      ...shapes.map((shape) => {
        const b = shape.getBBox();
        return b.x + b.width;
      }),
    );
    const bottom = Math.max(
      ...shapes.map((shape) => {
        const b = shape.getBBox();
        return b.y + b.height;
      }),
    );
    const key = group.getBBox();
    const matrix = group.transform.baseVal.consolidate()!.matrix;
    return { right, bottom, keyRight: matrix.e + key.width, keyTop: matrix.f };
  });
  expect(bounds.keyRight).toBeCloseTo(bounds.right, 0);
  expect(bounds.keyTop).toBeGreaterThan(bounds.bottom);
  await legend.scrollIntoViewIfNeeded();
  const header = legend.getByText("Diagram key", { exact: true });
  const box = (await header.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const before = await wireBaseline(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 90, y - 80, { steps: 8 });
  await expect(legend).not.toHaveAttribute("transform", initial!);
  expect(await wireBaseline(page)).toEqual(before);
  const dropped = await legend.getAttribute("transform");
  await page.mouse.up();
  await editSettled(page, before, (intent) => intent.type === "setDiagramKeyPosition");
  await expect(legend).toHaveAttribute("transform", dropped!);
  const saved = (await readModelView(page)).model!.diagrams[0].keyPosition;
  expect(saved).toBeDefined();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Undo Move diagram key", exact: true }).click();
  await expect(legend).toHaveAttribute("transform", initial!);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Redo / }).click();
  await expect(legend).toHaveAttribute("transform", dropped!);
  await legend.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reset position", exact: true }).click();
  await expect(legend).toHaveAttribute("transform", initial!);
});

test("a solid line is described as Relationship in the key", async ({ page }) => {
  await openApp(page);
  await go(page, "Landscape A");
  await keyVisible(page);
  await setLine(page, "solid");
  const solid = scopedRow(page, "relationship-solid");
  await expect(solid).toHaveText("Relationship");
});

for (const applyWhileWaiting of [false, true]) {
  test(`arrow appearance saves when the key reply arrives ${applyWhileWaiting ? "after" : "before"} the line change`, async ({
    page,
  }) => {
    await holdWorkerEdit(page, "setDiagramKeyVisibility", "reply");
    await openApp(page);
    await go(page, "Landscape A");
    const before = await wireBaseline(page);
    await keyVisible(page);
    await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
    const dialog = await openLineAppearance(page);
    const line = dialog.getByRole("combobox", { name: "Line style", exact: true });
    if (applyWhileWaiting) await line.selectOption("solid");
    await page.evaluate(() => window.archieReleaseHeldEdit?.());
    const keyEdit = await editSettled(
      page,
      before,
      (intent) => intent.type === "setDiagramKeyVisibility",
    );
    if (!applyWhileWaiting) await line.selectOption("solid");
    const appearance = await editSettled(
      page,
      before,
      (intent) => intent.type === "setArrowAppearance",
    );
    expect(appearance.reply.view.revision).toBe(keyEdit.reply.view.revision + 1);
    const landscape = appearance.reply.view.model!.diagrams.find((d) => d.id === "landscape-a");
    expect(landscape?.keyVisible).toBe(true);
    expect(landscape?.arrowLayouts).toContainEqual({ arrow: "requests", lineStyle: "solid" });
    await expect(scopedRow(page, "relationship-solid")).toHaveText("Relationship");
  });
}

test("the pending key does not let Arrow Appearance skip a newer edit", async ({ page }) => {
  await holdWorkerEdit(page, "setDiagramKeyVisibility", "reply");
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        Reflect.set(
          window,
          "archieOtherEdit",
          (stamp: { session: string; revision: number }) =>
            new Promise<void>((resolve, reject) => {
              const id = -2700;
              const receive = ({ data }: MessageEvent<{ id: number; error?: string }>) => {
                if (data.id !== id) return;
                this.removeEventListener("message", receive);
                if (data.error) reject(new Error(data.error));
                else resolve();
              };
              this.addEventListener("message", receive);
              this.postMessage({
                id,
                command: {
                  kind: "edit",
                  stamp,
                  intent: {
                    type: "setDiagramKeyPosition",
                    diagramId: "landscape-a",
                    position: { x: 520, y: 310 },
                  },
                },
              });
            }),
        );
      }
    };
  });
  await openApp(page);
  await go(page, "Landscape A");
  const before = await wireBaseline(page);
  await keyVisible(page);
  await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
  const dialog = await openLineAppearance(page);
  await dialog.getByRole("combobox", { name: "Line style", exact: true }).selectOption("solid");

  // The real worker has accepted the key before its held reply reaches the UI.
  // Advance the authority again while the inspector is still editing the old view.
  await page.evaluate((stamp) => Reflect.get(window, "archieOtherEdit")(stamp), {
    session: before.session,
    revision: before.revision + 1,
  });
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(page.locator(".properties:visible").getByRole("alert")).toContainText(
    "The drawing changed",
  );
  const mutation = await page.evaluate(() =>
    window.archieVerificationWire?.commands.some(
      (entry) => entry.intent?.type === "setArrowAppearance",
    ),
  );
  expect(mutation).toBe(false);
  const current = (await readModelView(page)).model.diagrams.find((d) => d.id === "landscape-a");
  expect(current?.keyPosition).toEqual({ x: 520, y: 310 });
  expect(current?.arrowLayouts).toBeUndefined();
});

test("selecting the diagram key opens Properties, not a dialog, by pointer or keyboard", async ({
  page,
}) => {
  await openApp(page);
  await keyVisible(page);
  const legend = key(page);
  const editor = await editKey(page);
  await expect(legend).toHaveAttribute("data-key-selected", "true");
  await expect(page.getByRole("dialog", { name: "Edit diagram key", exact: true })).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
  await legend.click({ button: "right" });
  await expect(canvasMenu(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "Edit Diagram Key…", exact: true })).toHaveCount(
    0,
  );
  await card(page, "system-a").click();
  await expect(editor).toHaveCount(0);
  await expect(card(page, "system-a")).toHaveAttribute("aria-pressed", "true");
  await legend.press("Enter");
  await expect(editor).toBeVisible();
  await legend.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(legend).toBeFocused();
});

test("adding a palette key queues behind a pending title edit", async ({ page }) => {
  await holdWorkerEdit(page, "setDiagramDetails");
  await openApp(page);
  await drawingCanvas(page).click({ position: { x: 6, y: 6 } });
  const inspector = page.getByRole("form", { name: "Diagram properties", exact: true });
  const title = inspector.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Updated context");
  await addDiagramKey(page);
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(heading(page, "Updated context")).toBeVisible();
  await expect
    .poll(async () => (await readModelView(page)).model.diagrams[0].keyVisible)
    .toBe(true);
  await removeDiagramKey(page);
});

test("an empty diagram shows why its enabled key has no rows", async ({ page }) => {
  await openApp(page);
  await openNavigatorCreateForm(page, "New landscape…");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Landscape name", { exact: true }).fill("Empty example");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(heading(page, "Empty example")).toBeVisible();
  await keyVisible(page);
  await expect(key(page)).toContainText("No symbols on this diagram yet.");
  await expect(visibleRows(page)).toHaveCount(0);
});

test("a dashed arrow stays directed to System B and styling is local to Landscape A", async ({
  page,
}) => {
  await openApp(page);
  await go(page, "Landscape A");
  const path = layout(page, "requests");
  const before = await path.getAttribute("d");
  const end = await path.getAttribute("marker-end");
  await expect(path).toHaveCSS("stroke-dasharray", "none");
  await setLine(page, "dashed");
  await expect(path).toHaveCSS("stroke-dasharray", "8px, 4px");
  await expect(path).toHaveAttribute("d", before!);
  await expect(path).toHaveAttribute("marker-end", end!);
  await expect(page.locator('[data-arrow="requests"]')).toHaveAttribute(
    "aria-label",
    /System A to System B/,
  );
  await go(page, "Landscape B");
  await expect(path).toHaveCSS("stroke-dasharray", "none");
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Theme", exact: true }).press("Enter");
  await page.getByRole("menuitemradio", { name: "Paper & Plum", exact: true }).press("Enter");
  await expect(path).toHaveCSS("stroke-dasharray", "2px, 4px");
  await page.keyboard.press("Escape");
  await go(page, "Landscape A");
  await expect(path).toHaveCSS("stroke-dasharray", "8px, 4px");
  await expect(path).toHaveAttribute("d", before!);
});

test("the generated key contains only symbols from the current rendered scene", async ({
  page,
}) => {
  await openApp(page);
  await keyVisible(page);
  await expect(visibleRows(page)).toHaveCount(3);
  await expect(scopedRow(page, "person")).toContainText("Person");
  await expect(scopedRow(page, "system")).toContainText("Software system");
  await expect(scopedRow(page, "infrastructure")).toHaveCount(0);
  await go(page, "Environment B");
  await keyVisible(page);
  await expect(scopedRow(page, "infrastructure")).toContainText("Infrastructure node");
  await expect(scopedRow(page, "person")).toHaveCount(0);
});

test("a dashed sample keeps its wording and a separate abbreviation survives when the style is unused", async ({
  page,
}) => {
  await openApp(page);
  await go(page, "Landscape A");
  await setLine(page, "dashed");
  await keyVisible(page);
  const editor = await editKey(page);
  const explanation = editor.getByRole("textbox", {
    name: "Explanation for Dashed relationship",
    exact: true,
  });
  await explanation.fill("External connection");
  await explanation.press("Tab");
  await expect(scopedRow(page, "relationship-dashed")).toContainText("External connection");
  const notes = editor.getByRole("textbox", {
    name: "Abbreviations and notes (one per line)",
    exact: true,
  });
  await notes.fill("EXT means external system");
  await notes.press("Tab");
  const row = scopedRow(page, "relationship-dashed");
  await expect(row).toContainText("Dashed relationship");
  await expect(row).toContainText("External connection");
  await expect(row.locator("line")).toHaveCSS("stroke-dasharray", "8px, 4px");
  await expect(key(page).getByText("EXT means external system", { exact: true })).toBeVisible();
  if (process.env.ARCHIE_27_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_27_SCREENSHOT });
  await setLine(page, "");
  await expect(row).toHaveCount(0);
  await expect(key(page).getByText("EXT means external system", { exact: true })).toBeVisible();
  await setLine(page, "dashed");
  await expect(row).toContainText("External connection");
  await go(page, "Landscape B");
  await expect(key(page).getByText("EXT means external system", { exact: true })).toHaveCount(0);
});

test("two edited key fields settle in order and a pending blur cannot be lost", async ({
  page,
}) => {
  await holdWorkerEdit(page, "setDiagramKey");
  await openApp(page);
  await keyVisible(page);
  const editor = await editKey(page);
  const explanation = editor.getByRole("textbox", {
    name: "Explanation for Software system",
    exact: true,
  });
  const notes = editor.getByRole("textbox", {
    name: "Abbreviations and notes (one per line)",
    exact: true,
  });
  const keyWrites = () =>
    page.evaluate(
      () =>
        window.archieVerificationWire?.commands.filter(
          (entry) => entry.intent?.type === "setDiagramKey",
        ).length,
    );
  await explanation.fill("An example system");
  await explanation.press("Tab");
  await expect.poll(keyWrites).toBe(1);
  await notes.fill("EXT means external system");
  await notes.press("Tab");
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(key(page)).toContainText("An example system");
  await expect.poll(keyWrites).toBe(2);
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(key(page)).toContainText("EXT means external system");
  expect(await keyWrites()).toBe(2);
  await expect(editor).toBeVisible();
});

test("a hidden parent summary is not described in the child diagram key", async ({ page }) => {
  await openApp(page);
  await expect(page.locator("[data-arrow=uses]")).toBeVisible();
  await keyVisible(page);
  await expect(scopedRow(page, "relationship-solid")).toHaveCount(1);
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeFocused();
  await keyVisible(page);
  await expect(scopedRow(page, "scope-boundary")).toHaveCount(1);
  await expect(page.locator("[data-arrow=uses]")).toHaveCount(0);
  await expect(scopedRow(page, "relationship-solid")).toHaveCount(0);
  await expect(scopedRow(page, "relationship-dashed")).toHaveCount(0);
});

test("the open key leaves title and scope readable on a narrow canvas", async ({ page }) => {
  await openApp(page);
  await drawingCanvas(page).click({ position: { x: 6, y: 6 } });
  const description = page
    .getByRole("form", { name: "Diagram properties" })
    .getByRole("textbox", { name: "Description", exact: true });
  await description.fill("Shipping and customer service across the whole of Australia.");
  await description.press("Tab");
  const scope = page.locator(".canvas-scope");
  await expect
    .poll(async () => (await scope.locator("text").allTextContents()).join(" "))
    .toBe("Shipping and customer service across the whole of Australia.");
  await page.setViewportSize({ width: 640, height: 670 });
  await keyVisible(page);
  await expect(scope).toBeVisible();
  const title = (await page.locator("[data-diagram-title-block]").boundingBox())!;
  const legend = (await key(page).boundingBox())!;
  expect(legend.x >= title.x + title.width || legend.y + legend.height <= title.y).toBe(true);
});

test("the diagram title scrolls, drags, and returns from the palette at its stored position", async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole("button", { name: "Fit to diagram", exact: true }).click();
  const canvas = drawingCanvas(page);
  const block = canvas.locator("[data-diagram-title-block]");
  const title = block.getByRole("heading", { name: "System context", exact: true });
  await expect(title).toBeVisible();
  const original = await block.getAttribute("transform");
  const old = (await title.boundingBox())!;
  await canvas.hover();
  await page.mouse.wheel(0, 95);
  await expect.poll(async () => (await title.boundingBox())!.y).toBeLessThan(old.y - 15);
  await page.getByRole("button", { name: "Fit to diagram", exact: true }).click();

  const box = (await title.boundingBox())!;
  await page.mouse.move(box.x + 12, box.y + 7);
  await page.mouse.down();
  await page.mouse.move(box.x + 82, box.y - 42, { steps: 6 });
  await page.mouse.up();
  await expect(block).not.toHaveAttribute("transform", original!);
  await expect
    .poll(async () => (await readModelView(page)).model.diagrams[0].titleBlockPosition)
    .toBeTruthy();
  const moved = await block.getAttribute("transform");

  await title.press("Shift+F10");
  await page
    .getByRole("menu", { name: "Diagram title", exact: true })
    .getByRole("menuitem", { name: "Remove from diagram", exact: true })
    .click();
  await expect(block).toHaveCount(0);
  await page.getByRole("button", { name: "Diagram title", exact: true }).click();
  await expect(block).toHaveAttribute("transform", moved!);
  await expect(page.getByRole("form", { name: "Diagram properties" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Show diagram key" })).toHaveCount(0);
});
