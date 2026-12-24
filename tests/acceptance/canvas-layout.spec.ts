import { addNoteFromPalette } from "./support/inline-note";
import { expect, test, type Page } from "@playwright/test";
import { drawingCanvas } from "./support/canvas-menu";
import { placeFromNavigator, revealNavigatorElement } from "./support/place-existing";
import { card, drawing, heading, properties } from "./support/shared-facts";
import { editSettled, installWire, readModelView, wireBaseline } from "./support/model-wire";

async function zoomBy(page: Page, change: "Zoom In" | "Zoom Out" | "Reset Zoom", count = 1) {
  await page.getByRole("button", { name: "View", exact: true }).click();
  const menu = page.getByRole("menu", { name: "View", exact: true });
  await menu.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  for (let i = 0; i < count; i++)
    await menu.getByRole("menuitem", { name: change, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
}

async function getPlacement(page: Page, view: string, element: string) {
  return (await readModelView(page)).model?.diagrams
    .find((d) => d.id === view)
    ?.placements.find((p) => p.element === element);
}

async function position(page: Page, x: number, y: number) {
  const pane = properties(page);
  await pane.getByRole("spinbutton", { name: "X", exact: true }).fill(String(x));
  await pane.getByRole("spinbutton", { name: "Y", exact: true }).fill(String(y));
  await pane.getByLabel("Y", { exact: true }).press("Tab");
  await expect(pane.locator("form")).toHaveAttribute("aria-busy", "false");
}

async function visibleCentre(page: Page) {
  return drawingCanvas(page).evaluate((canvas) => {
    const svg = canvas.querySelector<SVGSVGElement>("svg.drawing")!;
    const rect = canvas.getBoundingClientRect();
    const point = new DOMPoint(
      rect.left + canvas.clientLeft + canvas.clientWidth / 2,
      rect.top + canvas.clientTop + canvas.clientHeight / 2,
    ).matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: Math.round(point.x), y: Math.round(point.y) };
  });
}

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
});

test("moving System B updates Landscape A without moving its depiction in Landscape B", async ({
  page,
}) => {
  await drawing(page, "Landscape A");
  await card(page, "system-b").press("Enter");
  await position(page, 320, 120);
  await expect
    .poll(() => getPlacement(page, "landscape-a", "system-b"))
    .toMatchObject({ x: 320, y: 120 });
  await drawing(page, "Landscape B");
  await expect
    .poll(() => getPlacement(page, "landscape-b", "system-b"))
    .toMatchObject({ x: 200, y: 100 });
});

test("a container grows to fit wrapped fields, and a larger authored height still controls border and attachments", async ({
  page,
}) => {
  await card(page, "system-b").dblclick();
  await expect(heading(page, "System B containers")).toBeFocused();
  const application = card(page, "application-b");
  const face = application.locator(".card");
  await application.press("Enter");
  await expect(face).toHaveAttribute("width", "100");
  const firstHeight = Number(await face.getAttribute("height"));
  expect(firstHeight).toBeGreaterThan(60);
  const pane = properties(page);
  await expect(pane.getByRole("spinbutton", { name: "Height", exact: true })).toHaveValue("60");

  const technology = pane.getByRole("textbox", { name: "Technology", exact: true });
  await technology.fill("Node");
  await technology.press("Enter");
  await expect(application.locator(".card-tech")).toHaveText("Node");
  const responsibility = pane.getByRole("textbox", { name: "Responsibility", exact: true });
  await responsibility.fill(
    "Process local edits and prepare file exports.\nKeep the final line visible.",
  );
  await responsibility.press("Tab");
  await expect(application.locator(".card-description").last()).toHaveText(/visible/u);
  const grownHeight = Number(await face.getAttribute("height"));
  expect(grownHeight).toBeGreaterThan(firstHeight);
  await expect(face).toHaveAttribute("width", "100");
  const spacing = await application.evaluate((group) => {
    const box = group.querySelector<SVGGraphicsElement>(".card")!.getBBox();
    const name = [...group.querySelectorAll<SVGGraphicsElement>(".card-name")].at(-1)!.getBBox();
    const annotation = group.querySelector<SVGGraphicsElement>(".card-kind")!.getBBox();
    const tech = group.querySelector<SVGGraphicsElement>(".card-tech")!.getBBox();
    const first = group.querySelector<SVGGraphicsElement>(".card-description")!.getBBox();
    const last = [...group.querySelectorAll<SVGGraphicsElement>(".card-description")]
      .at(-1)!
      .getBBox();
    return [
      tech.y - name.y - name.height,
      annotation.y - tech.y - tech.height,
      first.y - annotation.y - annotation.height,
      box.y + box.height - last.y - last.height,
    ];
  });
  expect(spacing.slice(0, 3).every((gap) => gap >= 3)).toBe(true);
  expect(spacing[3]).toBeGreaterThanOrEqual(10);
  expect((await getPlacement(page, "containers-system-b", "application-b"))?.size).toEqual({
    width: 100,
    height: 60,
  });

  const arrow = page.locator('[data-arrow="records"] path').first();
  const original = await arrow.getAttribute("d");
  const width = pane.getByRole("spinbutton", { name: "Width", exact: true });
  const height = pane.getByRole("spinbutton", { name: "Height", exact: true });
  let base = await wireBaseline(page);
  await width.fill("180");
  await width.press("Enter");
  await editSettled(page, base, (intent) => intent.type === "editElement");
  const fittedAtLargerWidth = Number(await face.getAttribute("height"));
  expect(fittedAtLargerWidth).toBeLessThan(300);
  base = await wireBaseline(page);
  await height.fill("300");
  await height.press("Enter");
  await editSettled(page, base, (intent) => intent.type === "editElement");
  await expect(face).toHaveAttribute("width", "180");
  await expect(face).toHaveAttribute("height", "300");
  await expect(arrow).not.toHaveAttribute("d", original!);
  await expect
    .poll(() => getPlacement(page, "containers-system-b", "application-b"))
    .toEqual({
      element: "application-b",
      x: 220,
      y: 170,
      size: { width: 180, height: 300 },
    });
  if (process.env.ARCHIE_22_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_22_SCREENSHOT });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect(face).toHaveAttribute("width", "180");
  await expect(face).toHaveAttribute("height", String(fittedAtLargerWidth));
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect(face).toHaveAttribute("width", "100");
  await expect(face).toHaveAttribute("height", String(grownHeight));
  await expect(arrow).toHaveAttribute("d", original!);
});

test("authoring Component D preserves Application B and Data Store B's existing positions", async ({
  page,
}) => {
  await card(page, "system-b").dblclick();
  await card(page, "application-a").dblclick();
  await expect(heading(page, "Application A components")).toBeVisible();
  const beforeApp = await getPlacement(page, "components-application-a", "application-b");
  const beforeStore = await getPlacement(page, "components-application-a", "data-store-b");
  await page.getByRole("button", { name: "Component", exact: true }).click();
  const pane = properties(page);
  await expect(pane.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Component");
  await pane.getByRole("textbox", { name: "Name", exact: true }).fill("Component D");
  await position(page, 160, 180);
  await expect
    .poll(() => getPlacement(page, "components-application-a", "component"))
    .toMatchObject({ x: 160, y: 180 });
  expect(beforeApp).toMatchObject({ x: 30, y: 60 });
  expect(beforeStore).toMatchObject({ x: 300, y: 60 });
  expect(await getPlacement(page, "components-application-a", "application-b")).toEqual(beforeApp);
  expect(await getPlacement(page, "components-application-a", "data-store-b")).toEqual(beforeStore);
});

test("Space-drag pans to System C and returns without a model edit", async ({ page }) => {
  await drawing(page, "Landscape A");
  await zoomBy(page, "Reset Zoom");
  await drawingCanvas(page).evaluate((element) => {
    element.scrollLeft = 0;
  });
  const canvas = drawingCanvas(page);
  const distant = card(page, "system-c");
  await expect(card(page, "person-a")).toBeInViewport();
  await expect(distant).not.toBeInViewport();
  const original = (await readModelView(page)).model;
  const base = await wireBaseline(page);
  await canvas.focus();
  await page.keyboard.down("Space");
  const bounds = (await canvas.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width - 40, bounds.y + bounds.height - 70);
  await page.mouse.down();
  await expect(canvas).toHaveAttribute("data-hand-pan", "active");
  await page.mouse.move(bounds.x + 55, bounds.y + bounds.height - 70, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect(distant).toBeInViewport();
  await expect(canvas).not.toHaveAttribute("data-hand-pan");
  expect(await wireBaseline(page)).toEqual(base);
  expect((await readModelView(page)).model).toEqual(original);
});

test("middle-button drag pans from a shape without selecting or moving it", async ({ page }) => {
  await drawing(page, "Landscape A");
  const canvas = drawingCanvas(page);
  const person = card(page, "person-a");
  const shape = card(page, "system-b");
  await person.press("Enter");
  await expect(person).toHaveAttribute("aria-pressed", "true");
  await expect(shape).toHaveAttribute("aria-pressed", "false");
  const origin = await canvas.evaluate((element) => element.scrollLeft);
  const data = await wireBaseline(page);
  const label = shape.locator(".card-name");
  const bounds = (await label.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  expect(
    await page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest("[data-element]")?.getAttribute("data-element"),
      { x, y },
    ),
  ).toBe("system-b");

  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await expect(canvas).toHaveAttribute("data-hand-pan", "active");
  await page.mouse.move(x - 160, y - 28, { steps: 8 });
  await page.mouse.up({ button: "middle" });
  await expect(canvas).not.toHaveAttribute("data-hand-pan");
  await expect
    .poll(() => canvas.evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(origin + 130);
  await expect(person).toHaveAttribute("aria-pressed", "true");
  await expect(shape).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("heading", { name: "Diagram Properties", exact: true })).toHaveCount(
    0,
  );
  expect(await wireBaseline(page)).toEqual(data);
});

test("zoom enlarges the relationship label, without changing endpoints, and refits on return", async ({
  page,
}) => {
  await card(page, "system-b").dblclick();
  await expect(heading(page, "System B containers")).toBeVisible();
  const arrow = page.locator('[data-arrow="records"] path').first();
  const label = page.getByText("Stores a record", { exact: true });
  const originalPath = await arrow.getAttribute("d");
  // Compare the same bundled face before and after zoom, not fallback metrics.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const before = (await label.boundingBox())!.height;
  const baseline = await wireBaseline(page);
  await zoomBy(page, "Zoom In", 2);
  expect((await label.boundingBox())!.height).toBeGreaterThan(before * 1.4);
  await expect(arrow).toHaveAttribute("d", originalPath!);
  expect(await wireBaseline(page)).toEqual(baseline);
  await drawing(page, "Landscape A");
  await drawing(page, "System context");
  await card(page, "system-b").dblclick();
  await expect(heading(page, "System B containers")).toBeVisible();
  expect((await label.boundingBox())!.height).toBeCloseTo(before, 1);
});

test("zoomed palette placement and drag map screen pixels to world coordinates", async ({
  page,
}) => {
  await drawing(page, "Landscape A");
  await zoomBy(page, "Reset Zoom");
  await zoomBy(page, "Zoom In", 2);
  const before = await visibleCentre(page);
  const baseline = await wireBaseline(page);
  await page.getByRole("button", { name: "Person", exact: true }).click();
  await editSettled(page, baseline, (intent) => intent.type === "addElement");
  await expect.poll(() => getPlacement(page, "landscape-a", "person")).toMatchObject(before);

  const target = card(page, "person").locator(".card").first();
  const rect = (await target.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height - 10);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2 + 75, rect.y + rect.height - 10 + 45, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(() => getPlacement(page, "landscape-a", "person"))
    .toMatchObject({ x: before.x + 50, y: before.y + 30 });
});

test("at 150% a navigator click reveals a distant shape and a drag can grow the frame without jumping", async ({
  page,
}) => {
  await drawing(page, "Landscape A");
  await zoomBy(page, "Reset Zoom");
  await zoomBy(page, "Zoom In", 2);
  const distant = card(page, "system-c");
  await expect(distant).not.toBeInViewport();
  await (await revealNavigatorElement(page, "system-c")).click();
  await expect(distant).toBeInViewport({ ratio: 0.8 });
  await expect
    .poll(() => getPlacement(page, "landscape-a", "system-c"))
    .toMatchObject({ x: 1320, y: 130 });
  const face = distant.locator(".card").first();
  const screen = (await face.boundingBox())!;
  const start = { x: screen.x + screen.width / 2, y: screen.y + screen.height - 12 };
  const root = page.locator("svg.drawing");
  const beforeWidth = await root.evaluate((svg: SVGSVGElement) => svg.viewBox.baseVal.width);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 120, start.y, { steps: 7 });
  const mid = (await face.boundingBox())!;
  expect(Math.abs(mid.x - (screen.x + 120))).toBeLessThanOrEqual(3);
  await page.mouse.up();
  await expect
    .poll(() => getPlacement(page, "landscape-a", "system-c"))
    .toMatchObject({ x: 1400, y: 130 });
  await expect
    .poll(() => root.evaluate((svg: SVGSVGElement) => svg.viewBox.baseVal.width))
    .toBeGreaterThan(beforeWidth);
  expect(Math.abs((await face.boundingBox())!.x - (screen.x + 120))).toBeLessThanOrEqual(3);
});

test("View commands stop at 50% and 200% and reset without a model write", async ({ page }) => {
  const baseline = await wireBaseline(page);
  const svg = page.locator("svg.drawing");
  const scale = () => svg.evaluate((node: SVGSVGElement) => node.getScreenCTM()!.a);
  const view = page.getByRole("button", { name: "View", exact: true });
  await view.click();
  const menu = page.getByRole("menu", { name: "View", exact: true });
  await menu.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  const out = menu.getByRole("menuitem", { name: "Zoom Out", exact: true });
  const into = menu.getByRole("menuitem", { name: "Zoom In", exact: true });
  await out.click();
  await out.click();
  await expect(out).toBeDisabled();
  expect(await scale()).toBeCloseTo(0.5);
  for (let i = 0; i < 6; i++) await into.click();
  await expect(into).toBeDisabled();
  expect(await scale()).toBeCloseTo(2);
  await menu.getByRole("menuitem", { name: "Reset Zoom", exact: true }).click();
  expect(await scale()).toBeCloseTo(1);
  expect(await wireBaseline(page)).toEqual(baseline);
});

test("View → Zoom offers fixed levels and applies the selected preset to the canvas", async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 620 });
  await zoomBy(page, "Reset Zoom");
  const baseline = await wireBaseline(page);
  const svg = page.locator("svg.drawing");
  const scale = () => svg.evaluate((node: SVGSVGElement) => node.getScreenCTM()!.a);
  await page.getByRole("button", { name: "View", exact: true }).click();
  const menu = page.getByRole("menu", { name: "View", exact: true });
  const trigger = menu.getByRole("menuitem", { name: "Zoom", exact: true });
  await expect(menu.getByRole("menuitem", { name: "Zoom In", exact: true })).toHaveCount(0);
  await trigger.click();
  const zoom = menu.getByRole("menu", { name: "Zoom", exact: true });
  const options = zoom.getByRole("menuitemradio");
  const percentages = ["50%", "75%", "100%", "125%", "150%", "175%", "200%"];
  await expect(options).toHaveCount(percentages.length);
  for (const [index, percent] of percentages.entries())
    await expect(options.nth(index)).toHaveAccessibleName(percent);
  await expect(zoom.getByRole("menuitemradio", { name: "100%" })).toBeChecked();
  const option = zoom.getByRole("menuitemradio", { name: "175%" });
  await option.click();
  await expect(option).toBeChecked();
  expect(await scale()).toBeCloseTo(1.75);
  expect(await wireBaseline(page)).toEqual(baseline);
});

test("the Zoom submenu supports keyboard entry, preset selection and return", async ({ page }) => {
  const view = page.getByRole("button", { name: "View", exact: true });
  await view.press("Enter");
  const menu = page.getByRole("menu", { name: "View", exact: true });
  const zoom = menu.getByRole("menuitem", { name: "Zoom", exact: true });
  for (let index = 0; index < 5; index++) await page.keyboard.press("ArrowDown");
  await expect(zoom).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(menu.getByRole("menuitem", { name: "Zoom In", exact: true })).toBeFocused();
  await page.keyboard.press("End");
  const option = menu.getByRole("menuitemradio", { name: "200%" });
  await expect(option).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(option).toBeChecked();
  await page.keyboard.press("ArrowLeft");
  await expect(zoom).toBeFocused();
  await expect(zoom).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
});

test("middle drag and wheel pan beyond the bounds, and Fit returns to all drawn content", async ({
  page,
}) => {
  await zoomBy(page, "Reset Zoom");
  const viewport = drawingCanvas(page);
  const rect = (await viewport.boundingBox())!;
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  const fixedScreenPoint = () =>
    viewport.locator("svg.drawing").evaluate(
      (svg, { x, y }) => {
        const p = new DOMPoint(x, y).matrixTransform(
          (svg as SVGSVGElement).getScreenCTM()!.inverse(),
        );
        return { x: p.x, y: p.y };
      },
      { x, y },
    );
  const old = await fixedScreenPoint();
  const baseline = await wireBaseline(page);
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 180, y + 100, { steps: 8 });
  await page.mouse.up({ button: "middle" });
  const dragged = await fixedScreenPoint();
  expect(Math.abs(dragged.x - (old.x - 180))).toBeLessThanOrEqual(1);
  expect(Math.abs(dragged.y - (old.y - 100))).toBeLessThanOrEqual(1);
  await page.mouse.move(x, y);
  await page.mouse.wheel(-1030, -810);
  await expect.poll(async () => (await visibleCentre(page)).x).toBeLessThan(-400);
  const far = await visibleCentre(page);
  expect(far.y).toBeLessThan(-400);
  expect(await wireBaseline(page)).toEqual(baseline);

  // The blank area is a real editable part of the model, not outside the SVG.
  await addNoteFromPalette(page, "Beyond the old edge");
  await editSettled(
    page,
    baseline,
    (intent) =>
      intent.type === "addDiagramNote" && intent.note.x === far.x && intent.note.y === far.y,
  );
  const note = page.getByRole("button", { name: "Sticky note: Beyond the old edge" });
  await expect(note).toBeVisible();

  // Panning and zoom do not write to the model; returning to a drawing fits
  // all content rather than restoring the previous expanded camera.
  await zoomBy(page, "Zoom In");
  await zoomBy(page, "Zoom Out", 3);
  const zoomed = await visibleCentre(page);
  expect(Math.abs(zoomed.x - far.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(zoomed.y - far.y)).toBeLessThanOrEqual(2);
  await drawing(page, "Landscape A");
  await drawing(page, "System context");
  expect(await visibleCentre(page)).not.toEqual(zoomed);

  const afterEdit = await wireBaseline(page);
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  await page.getByRole("menuitem", { name: "Fit to diagram", exact: true }).click();
  await page.keyboard.press("Escape");
  const canvasBox = (await viewport.boundingBox())!;
  for (const o of [note, card(page, "system-b")]) {
    const box = (await o.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(canvasBox.x);
    expect(box.x + box.width).toBeLessThanOrEqual(canvasBox.x + canvasBox.width);
    expect(box.y).toBeGreaterThanOrEqual(canvasBox.y);
    expect(box.y + box.height).toBeLessThanOrEqual(canvasBox.y + canvasBox.height);
  }
  expect(await wireBaseline(page)).toEqual(afterEdit);
});

test("a wide canvas shows and accepts a shape dragged into its far corner at 50%", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1900, height: 1050 });
  await zoomBy(page, "Zoom Out", 2);
  const viewport = drawingCanvas(page);
  const shape = card(page, "system-b");
  const face = shape.locator("rect.card").first();
  const area = (await viewport.boundingBox())!;
  const start = (await face.boundingBox())!;
  const press = { x: start.x + 15, y: start.y + 14 };
  const drop = { x: area.x + area.width - 170, y: area.y + area.height - 105 };
  const before = await wireBaseline(page);

  await page.mouse.move(press.x, press.y);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 10 });
  const hit = () =>
    page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest("[data-element]")?.getAttribute("data-element"),
      drop,
    );
  await expect.poll(hit).toBe("system-b");

  await page.mouse.up();
  await editSettled(page, before, (intent) => intent.type === "moveElement");
  await expect.poll(hit).toBe("system-b");
  const plane = (await viewport.locator("svg.drawing").boundingBox())!;
  expect(plane.width).toBeGreaterThanOrEqual(area.width - 3);
  expect(plane.height).toBeGreaterThanOrEqual(area.height - 3);
});

test("every switch fits a large drawing instead of restoring the prior camera", async ({
  page,
}) => {
  const viewport = drawingCanvas(page);
  const assertInsideCanvas = async (id: string) => {
    const area = (await viewport.boundingBox())!;
    const shape = (await card(page, id).boundingBox())!;
    expect(shape.x).toBeGreaterThanOrEqual(area.x);
    expect(shape.x + shape.width).toBeLessThanOrEqual(area.x + area.width);
    expect(shape.y).toBeGreaterThanOrEqual(area.y);
    expect(shape.y + shape.height).toBeLessThanOrEqual(area.y + area.height);
  };
  const readZoom = () =>
    viewport.locator("svg.drawing").evaluate((node: SVGSVGElement) => node.getScreenCTM()!.a);
  await drawing(page, "Landscape A");
  await assertInsideCanvas("person-a");
  await assertInsideCanvas("system-c");
  const fitted = await readZoom();
  expect(fitted).toBeLessThan(1);

  await zoomBy(page, "Reset Zoom");
  const scrolled = await viewport.evaluate((node) => {
    node.scrollLeft = 300;
    return node.scrollLeft;
  });
  expect(scrolled).toBeGreaterThan(0);
  await drawing(page, "System context");
  await drawing(page, "Landscape A");
  expect(await readZoom()).toBeCloseTo(fitted);
  await assertInsideCanvas("person-a");
  await assertInsideCanvas("system-c");
});

test("opening a document in a narrow window fits its first drawing automatically", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 650 });
  await page.reload();
  await expect(heading(page, "System context")).toBeVisible();
  const canvas = (await drawingCanvas(page).boundingBox())!;
  for (const id of ["person-a", "system-c"]) {
    const shape = (await card(page, id).boundingBox())!;
    expect(shape.x).toBeGreaterThanOrEqual(canvas.x);
    expect(shape.x + shape.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  }
});

test("Command-wheel zooms around the pointer without editing the model", async ({ page }) => {
  await zoomBy(page, "Reset Zoom");
  const viewport = drawingCanvas(page);
  const svg = viewport.locator("svg.drawing");
  const bounds = (await viewport.boundingBox())!;
  const pointer = { x: bounds.x + bounds.width * 0.64, y: bounds.y + bounds.height * 0.42 };
  const readZoom = () => svg.evaluate((node: SVGSVGElement) => node.getScreenCTM()!.a);
  const underPointer = () =>
    svg.evaluate((node: SVGSVGElement, { x, y }) => {
      const point = new DOMPoint(x, y).matrixTransform(node.getScreenCTM()!.inverse());
      return { x: point.x, y: point.y };
    }, pointer);
  const before = await underPointer();
  const baseline = await wireBaseline(page);
  await page.mouse.move(pointer.x, pointer.y);
  await page.keyboard.down("Meta");
  try {
    await page.mouse.wheel(0, -16);
    await expect.poll(readZoom).toBeCloseTo(1.25);
    const after = await underPointer();
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
    await page.mouse.wheel(0, 16);
    await expect.poll(readZoom).toBeCloseTo(1);
  } finally {
    await page.keyboard.up("Meta");
  }
  expect(await wireBaseline(page)).toEqual(baseline);
});

test("Command-wheel out does not enlarge a drawing fitted below 50%", async ({ page }) => {
  await page.setViewportSize({ width: 414, height: 650 });
  await page.reload();
  await expect(heading(page, "System context")).toBeVisible();
  const canvas = drawingCanvas(page);
  const readZoom = () =>
    canvas.locator("svg.drawing").evaluate((node: SVGSVGElement) => node.getScreenCTM()!.a);
  const initial = await readZoom();
  expect(initial).toBeLessThan(0.5);
  await canvas.hover();
  await page.keyboard.down("Meta");
  try {
    await page.mouse.wheel(0, 120);
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    expect(await readZoom()).toBeCloseTo(initial);
  } finally {
    await page.keyboard.up("Meta");
  }
});
