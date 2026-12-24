import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openFileExport } from "./support/open-file-export";
import { drawingCanvas, setCanvasZoom } from "./support/canvas-menu";
import { drawing, heading, properties } from "./support/shared-facts";
import { editSettled, installWire, readModelView, wireBaseline } from "./support/model-wire";

const arrow = (page: Page) => page.locator('svg.drawing [data-arrow="sends"]');
const path = (page: Page) => arrow(page).locator("path[marker-end]");
const label = (page: Page) => page.locator('[data-arrow-label="sends"] .arrow-label');
const labelX = async (page: Page) =>
  Number(await label(page).locator("tspan").first().getAttribute("x"));
const labelGroup = (page: Page) => page.locator('[data-arrow-label="sends"]');

async function layout(page: Page, diagram = "containers-system-b") {
  return (await readModelView(page)).model?.diagrams.find((d) => d.id === diagram)
    ?.arrowLayouts?.[0];
}

async function zoom(page: Page) {
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  const command = page.getByRole("menuitem", { name: "Zoom In", exact: true });
  await command.click();
  await command.click();
  await page.keyboard.press("Escape");
}

async function grip(label: Locator) {
  const bounds = (await label.boundingBox())!;
  return { x: bounds.x + bounds.width / 2, y: bounds.y + Math.min(5, bounds.height / 2) };
}

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  await page.locator('[data-element="system-b"]').dblclick();
  await expect(heading(page, "System B containers")).toBeFocused();
});

for (const route of ["straight", "angled", "curved"] as const) {
  test(`choosing ${route} draws that path and keeps the relationship connected`, async ({
    page,
  }) => {
    await arrow(page).press("Enter");
    const pane = properties(page);
    const baseline = await wireBaseline(page);
    await pane.getByRole("combobox", { name: "Route", exact: true }).selectOption(route);
    const result = await editSettled(page, baseline, (intent) => intent.type === "editArrow");
    await expect.poll(() => layout(page)).toMatchObject({ route });
    const svgPath = (await path(page).getAttribute("d"))!;
    const commands = [...svgPath.matchAll(/[MLC]/g)].map(([command]) => command);
    expect(commands).toEqual(
      route === "straight" ? ["M", "L"] : route === "angled" ? ["M", "L", "L", "L"] : ["M", "C"],
    );
    const [x, y] = (svgPath.match(/-?\d+(?:\.\d+)?/g) ?? []).slice(-2).map(Number);
    expect(x).toBeCloseTo(532);
    expect(y).toBeGreaterThanOrEqual(150);
    expect(y).toBeLessThanOrEqual(250);
    await expect(label(page)).toHaveText("Sends a request");
    expect(result.reply.view.model?.relationships.find((a) => a.id === "sends")).toMatchObject({
      source: "application-c",
      target: "application-b",
    });
    expect(await layout(page, "landscape-a")).toBeUndefined();
  });
}

test("dragging a label at 150% moves it above the data store, not the relationship", async ({
  page,
}) => {
  await arrow(page).press("Enter");
  const pane = properties(page);
  await pane.getByRole("combobox", { name: "Route", exact: true }).selectOption("curved");
  await expect(path(page)).toHaveAttribute("d", /C/);
  const initialPath = await path(page).getAttribute("d");
  const hitArea = labelGroup(page).locator("rect");
  await expect(hitArea).toHaveCSS("fill", "none");
  await expect(hitArea).toHaveCSS("pointer-events", "all");
  await expect(
    page.getByRole("button", { name: "Move arrow end attachment", exact: true }),
  ).toBeVisible();
  await zoom(page);
  const before = await layout(page);
  const gripPoint = await grip(label(page));
  const hit = await page.evaluate(({ x, y }) => {
    return document
      .elementFromPoint(x, y)
      ?.closest("[data-arrow-label]")
      ?.getAttribute("data-arrow-label");
  }, gripPoint);
  expect(hit).toBe("sends");
  const baseline = await wireBaseline(page);
  await page.mouse.move(gripPoint.x, gripPoint.y);
  await page.mouse.down();
  await page.mouse.move(gripPoint.x, gripPoint.y - 84, { steps: 8 });
  expect((await grip(label(page))).y).toBeCloseTo(gripPoint.y - 84, 0);
  await page.mouse.up();
  const written = await editSettled(page, baseline, (intent) => intent.type === "editArrow");
  await expect
    .poll(() => layout(page))
    .toMatchObject({ label: { x: before!.label!.x, y: before!.label!.y - 56 } });
  const store = (await page.locator('[data-element="data-store-b"] .card').boundingBox())!;
  const moved = (await labelGroup(page).boundingBox())!;
  expect(moved.y + moved.height).toBeLessThan(store.y);
  await expect(path(page)).toHaveAttribute("d", initialPath!);
  expect(written.reply.view.model?.relationships.find((a) => a.id === "sends")).toMatchObject({
    source: "application-c",
    target: "application-b",
    label: "Sends a request",
  });
  expect(await layout(page, "landscape-a")).toBeUndefined();
  if (process.env.ARCHIE_23_SCREENSHOT) {
    await page.setViewportSize({ width: 1500, height: 1140 });
    await page.screenshot({ path: process.env.ARCHIE_23_SCREENSHOT });
  }
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect.poll(() => layout(page)).toEqual(before);
});

test("discarding a label drag with Escape restores the label and commits nothing", async ({
  page,
}) => {
  await zoom(page);
  const before = await layout(page);
  const baseline = await wireBaseline(page);
  const start = await grip(label(page));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x - 35, start.y - 45, { steps: 5 });
  expect((await grip(label(page))).y).toBeCloseTo(start.y - 45, 0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await grip(label(page))).y).toBeCloseTo(start.y, 0);
  expect(await layout(page)).toEqual(before);
  expect(await wireBaseline(page)).toEqual(baseline);
  await expect(page.getByRole("form", { name: "Edit label", exact: true })).toHaveCount(0);
});

test("label stays under the pointer through left frame growth at 150%", async ({ page }) => {
  await zoom(page);
  const canvas = drawingCanvas(page);
  await canvas.evaluate((element) => element.scrollTo(0, 0));
  const source = await grip(label(page));
  const root = page.locator("svg.drawing");
  const beforeLeft = await root.evaluate((svg: SVGSVGElement) => svg.viewBox.baseVal.x);
  const targetX = (await canvas.boundingBox())!.x + 28;
  const baseline = await wireBaseline(page);
  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  await page.mouse.move(targetX, source.y - 24, { steps: 10 });
  expect(Math.abs((await grip(label(page))).x - targetX)).toBeLessThanOrEqual(2);
  await page.mouse.up();
  await editSettled(page, baseline, (intent) => intent.type === "editArrow");
  await expect
    .poll(() => root.evaluate((svg: SVGSVGElement) => svg.viewBox.baseVal.x))
    .toBeLessThan(beforeLeft);
  expect(Math.abs((await grip(label(page))).x - targetX)).toBeLessThanOrEqual(3);
});

test("numeric label placement can return to automatic without changing the route", async ({
  page,
}) => {
  await arrow(page).press("Enter");
  const pane = properties(page);
  await pane.getByRole("combobox", { name: "Route", exact: true }).selectOption("curved");
  await pane.getByRole("spinbutton", { name: "Label X", exact: true }).fill("460");
  await pane.getByRole("spinbutton", { name: "Label Y", exact: true }).fill("44");
  await pane.getByRole("spinbutton", { name: "Label Y", exact: true }).press("Enter");
  await expect
    .poll(() => layout(page))
    .toMatchObject({ route: "curved", label: { x: 460, y: 44 } });
  await pane.getByRole("button", { name: "Reset label position", exact: true }).click();
  await expect.poll(() => layout(page)).toEqual({ arrow: "sends", route: "curved" });
  await drawing(page, "Landscape A");
  await expect(label(page)).toHaveText("Sends a request");
  expect(await layout(page, "landscape-a")).toBeUndefined();
});

test("a label drag captured before another edit cannot commit at the new revision", async ({
  page,
}) => {
  const before = await layout(page);
  const start = await grip(label(page));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y - 44, { steps: 5 });
  const baseline = await wireBaseline(page);
  await page.getByRole("button", { name: "Person", exact: true }).press("Enter");
  await editSettled(page, baseline, (intent) => intent.type === "addElement");
  const afterAddition = await wireBaseline(page);
  await page.mouse.up();
  await expect(page.getByRole("status").filter({ hasText: "The drawing changed" })).toHaveCount(1);
  expect(await layout(page)).toEqual(before);
  expect(await wireBaseline(page)).toEqual(afterAddition);

  // The stale release retires only its capture. A new pointer press can use
  // the now-current revision rather than inheriting the discarded stamp.
  const next = await grip(label(page));
  await page.mouse.move(next.x, next.y);
  await page.mouse.down();
  await page.mouse.move(next.x, next.y - 30, { steps: 5 });
  await page.mouse.up();
  await editSettled(page, afterAddition, (intent) => intent.type === "editArrow");
  await expect.poll(() => layout(page)).toHaveProperty("label");
});

test("a forced route stays visible when the smaller target is fully covered", async ({ page }) => {
  const pane = properties(page);
  const setNumber = async (name: string, value: string) => {
    const baseline = await wireBaseline(page);
    const input = pane.getByRole("spinbutton", { name, exact: true });
    await input.fill(value);
    await input.press("Enter");
    await editSettled(page, baseline, () => true);
  };
  const source = page.locator('[data-element="application-c"]');
  await source.press("Enter");
  await setNumber("Width", "400");
  await setNumber("Height", "300");
  await expect(source.locator(".card")).toHaveAttribute("width", "400");

  const target = page.locator('[data-element="application-b"]');
  await target.press("Enter");
  // This is a route visibility test, not a simultaneous Properties-write
  // test. Wait for each setup edit so the overlapped geometry is deliberate.
  await setNumber("X", "145");
  await setNumber("Y", "145");
  await setNumber("Width", "120");
  await setNumber("Height", "60");
  await expect(target.locator(".card")).toHaveAttribute("width", "120");

  await arrow(page).press("Enter");
  await pane.getByRole("combobox", { name: "Route", exact: true }).selectOption("curved");
  const roof = page.locator('svg.drawing [data-overlap-arrow="sends"]');
  await expect(roof).toHaveAttribute("marker-end", /url/);
  await expect(roof).toHaveCSS("pointer-events", "none");
  expect(
    await roof.evaluate((path) => {
      const target = document.querySelector('[data-element="application-b"]')!;
      return Boolean(target.compareDocumentPosition(path) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  ).toBe(true);
  await expect.poll(() => layout(page)).toMatchObject({ route: "curved" });

  await target.press("Enter");
  await pane.getByRole("spinbutton", { name: "X", exact: true }).fill("640");
  await pane.getByRole("spinbutton", { name: "X", exact: true }).press("Enter");
  await expect(roof).toHaveCount(0);
  await expect(path(page)).toHaveAttribute("d", /C/);
});

test("an explicit low label extends the scrollable drawing and stays reachable", async ({
  page,
}) => {
  await arrow(page).press("Enter");
  const pane = properties(page);
  await pane.getByRole("spinbutton", { name: "Label Y", exact: true }).fill("1800");
  await pane.getByRole("spinbutton", { name: "Label Y", exact: true }).press("Enter");
  await expect.poll(() => layout(page)).toMatchObject({ label: { y: 1800 } });
  const svg = page.locator("svg.drawing");
  expect(
    await svg.evaluate(
      (node: SVGSVGElement) => node.viewBox.baseVal.y + node.viewBox.baseVal.height,
    ),
  ).toBeGreaterThan(1800);
  await label(page).scrollIntoViewIfNeeded();
  await expect(label(page)).toBeInViewport();
});

test("a label preview stays painted when dragged into blank space at 50%", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await setCanvasZoom(page, 50);
  const root = page.locator("svg.drawing");
  const width = (await root.boundingBox())!;
  const canvas = (await drawingCanvas(page).boundingBox())!;
  const start = await grip(label(page));
  const rightmostCard = await root
    .locator("rect.card")
    .evaluateAll((cards) => Math.max(...cards.map((card) => card.getBoundingClientRect().right)));
  const destination = canvas.x + canvas.width - 12;
  expect(destination).toBeGreaterThan(rightmostCard + 20);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(destination, start.y - 18, { steps: 10 });
  await expect(label(page)).toBeInViewport();
  const grown = (await root.boundingBox())!;
  expect((await label(page).boundingBox())!.x).toBeGreaterThan(rightmostCard);
  expect(grown.width).toBeGreaterThan(width.width);
  expect(grown.x + grown.width).toBeGreaterThan(destination);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await root.boundingBox())!.width).toBeCloseTo(width.width, 0);
});

test("connector menu chooses Straight or Angled and keeps the label and Undo history", async ({
  page,
}) => {
  const connector = arrow(page);
  const connectorMenu = page.getByRole("menu", { name: "Arrow sends" });
  const choice = (name: string) => connectorMenu.getByRole("menuitemradio", { name, exact: true });
  const before = await layout(page);
  await connector.press("Shift+F10");
  await expect(choice("Auto")).toHaveAttribute("aria-checked", "true");
  await choice("Straight").press("Enter");
  await expect.poll(() => layout(page)).toMatchObject({ route: "straight", label: before?.label });
  await expect(path(page)).toHaveAttribute("d", /^M[^LC]+L[^LC]+$/);
  const straight = (await path(page).getAttribute("d"))!;
  await connector.press("Shift+F10");
  await expect(choice("Straight")).toHaveAttribute("aria-checked", "true");
  await choice("Angled").click();
  await expect.poll(() => layout(page)).toMatchObject({ route: "angled", label: before?.label });
  await expect(path(page)).toHaveAttribute("d", straight);
  await connector.press("Enter");
  await expect(page.getByRole("button", { name: "Move elbow 1", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Move elbow 2", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect.poll(() => layout(page)).toMatchObject({ route: "straight" });
  await expect(label(page)).toHaveText("Sends a request");
});

test("angled elbow handles move independently and Undo restores the exact local route", async ({
  page,
}) => {
  const connector = arrow(page);
  await connector.press("Enter");
  const pane = properties(page);
  await pane.getByRole("combobox", { name: "Route", exact: true }).selectOption("angled");
  const knob = page.getByRole("button", { name: "Move elbow 1", exact: true });
  const other = page.getByRole("button", { name: "Move elbow 2", exact: true });
  const x = (handle: Locator) => handle.locator("circle").first().getAttribute("cx");
  await expect(knob).toBeVisible();
  const otherBefore = await x(other);
  const firstBefore = Number(await x(knob));
  const labelBefore = await labelX(page);
  const original = (await path(page).getAttribute("d"))!;
  const bounds = (await knob.boundingBox())!;
  const start = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const digest = (value: string) =>
    [...value.matchAll(/[ML]([^ML]+)/g)].map(([, coordinates]) => coordinates.trim());
  const before = await wireBaseline(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 42, start.y, { steps: 5 });
  await expect(path(page)).not.toHaveAttribute("d", original);
  expect(await wireBaseline(page)).toEqual(before);
  expect((await layout(page))?.bends).toBeUndefined();
  expect(await x(other)).toBe(otherBefore);
  const preview = (await path(page).getAttribute("d"))!;
  const previewLabel = await labelX(page);
  expect(previewLabel).toBeCloseTo(labelBefore + (Number(await x(knob)) - firstBefore) / 2);
  expect(previewLabel).not.toEqual(labelBefore);
  expect(digest(preview).at(0)).toBe(digest(original).at(0));
  expect(digest(preview).at(-1)).toBe(digest(original).at(-1));
  await page.mouse.up();
  const { intent, reply } = await editSettled(
    page,
    before,
    (intent) => intent.type === "editArrow",
  );
  expect(intent).toMatchObject({
    layout: { bends: { first: {} }, label: { x: previewLabel, y: 180 } },
  });
  expect(reply.view.revision).toBe(before.revision + 1);
  await expect.poll(async () => (await layout(page))?.bends?.first?.x).toBeGreaterThan(410);
  const saved = (await layout(page))!;
  await expect(path(page)).toHaveAttribute("d", preview);
  expect(saved.label).toEqual({ x: previewLabel, y: 180 });
  expect(await labelX(page)).toBe(previewLabel);
  expect(await layout(page, "landscape-a")).toBeUndefined();
  await knob.press("ArrowLeft");
  await expect
    .poll(async () => (await layout(page))?.bends?.first?.x)
    .toBe(saved.bends!.first!.x - 8);
  const firstAfterNudge = await x(knob);
  await other.press("ArrowLeft");
  await expect
    .poll(async () => (await layout(page))?.bends?.second?.x)
    .toBeLessThan(Number(otherBefore));
  expect(await x(knob)).toBe(firstAfterNudge);
  const beforeHome = await labelX(page);
  await knob.press("Home");
  await expect.poll(async () => (await layout(page))?.bends?.first).toBeUndefined();
  expect((await layout(page))?.bends?.second).toBeDefined();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect
    .poll(async () => (await layout(page))?.bends?.first?.x)
    .toBe(saved.bends!.first!.x - 8);
  expect(await labelX(page)).toBeCloseTo(beforeHome);
  await connector.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Reset elbows", exact: true }).click();
  await expect(path(page)).toHaveAttribute("d", original);
  await expect.poll(async () => (await layout(page))?.bends).toBeUndefined();
  expect(await labelX(page)).toBeCloseTo(labelBefore);
});

test("arrow ends drag continuously without target dots and keep independent elbows", async ({
  page,
}) => {
  await arrow(page).press("Enter");
  let before = await wireBaseline(page);
  await arrow(page).press("Shift+F10");
  await page.getByRole("menuitemradio", { name: "Angled", exact: true }).click();
  await editSettled(page, before, (intent) => intent.type === "editArrow");
  const elbow = page.locator('[data-arrow-elbow="0"]');
  await elbow.press("ArrowRight");
  await expect.poll(async () => (await layout(page))?.bends?.first).toBeTruthy();

  const start = page.getByRole("button", { name: "Move arrow start attachment", exact: true });
  const end = page.getByRole("button", { name: "Move arrow end attachment", exact: true });
  const targetCard = page.locator('[data-element="application-b"] rect.card');
  const anchorKnob = end.locator(".arrow-anchor-knob");
  const oldPath = await path(page).getAttribute("d");
  const oldLabel = await labelX(page);
  const bends = (await layout(page))?.bends;
  const grip = (await anchorKnob.boundingBox())!;
  const card = (await targetCard.boundingBox())!;
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;

  before = await wireBaseline(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width * 0.66, card.y + card.height, { steps: 12 });
  await expect(path(page)).not.toHaveAttribute("d", oldPath!);
  expect(await labelX(page)).not.toBe(oldLabel);
  await expect(page.locator(".arrow-anchor-guides")).toHaveCount(0);
  await expect(page.locator(".arrow-anchor-handle .arrow-anchor-knob")).toHaveCount(2);
  expect(await wireBaseline(page)).toEqual(before);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(path(page)).toHaveAttribute("d", oldPath!);
  expect(await labelX(page)).toBe(oldLabel);
  expect(await wireBaseline(page)).toEqual(before);

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width * 0.66, card.y + card.height, { steps: 12 });
  await page.mouse.up();
  await editSettled(page, before, (intent) => intent.type === "editArrow");
  await expect
    .poll(async () => await layout(page))
    .toMatchObject({
      route: "angled",
      anchors: { end: { side: "bottom" } },
      bends,
    });
  expect((await layout(page))?.anchors?.end?.offset).toBeCloseTo(0.66, 1);
  expect((await layout(page))?.label?.x).not.toBe(oldLabel);
  expect(await labelX(page)).toBe((await layout(page))?.label?.x);
  expect((await layout(page))?.anchors?.start).toBeUndefined();
  expect((await readModelView(page)).model?.relationships[0]).toMatchObject({
    source: "application-c",
    target: "application-b",
  });

  await start.press("ArrowUp");
  await expect
    .poll(async () => (await layout(page))?.anchors)
    .toMatchObject({
      start: { side: "top", offset: 0.5 },
      end: { side: "bottom" },
    });
  await end.press("Home");
  await expect
    .poll(async () => (await layout(page))?.anchors)
    .toEqual({
      start: { side: "top", offset: 0.5 },
    });
  await end.press("ArrowRight");
  await expect
    .poll(async () => (await layout(page))?.anchors?.end)
    .toEqual({
      side: "right",
      offset: 0.5,
    });
  await end.press("ArrowLeft");
  await expect
    .poll(async () => (await layout(page))?.anchors?.end)
    .toEqual({
      side: "left",
      offset: 0.5,
    });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect.poll(async () => (await layout(page))?.anchors?.end?.side).toBe("right");
});

test("Straight stays a single segment while moving either endpoint to the far side", async ({
  page,
}) => {
  await arrow(page).press("Enter");
  const beforeRoute = await wireBaseline(page);
  await properties(page)
    .getByRole("combobox", { name: "Route", exact: true })
    .selectOption("straight");
  await editSettled(page, beforeRoute, (intent) => intent.type === "editArrow");
  const line = /^M[^LC]+L[^LC]+$/;
  await expect(path(page)).toHaveAttribute("d", line);

  for (const [slot, cardId, side] of [
    ["end", "application-b", "right"],
    ["start", "application-c", "left"],
  ] as const) {
    const before = await wireBaseline(page);
    const handle = page
      .getByRole("button", { name: `Move arrow ${slot} attachment`, exact: true })
      .locator(".arrow-anchor-knob");
    const card = page.locator(`[data-element="${cardId}"] rect.card`);
    const knob = (await handle.boundingBox())!;
    const box = (await card.boundingBox())!;
    const oldPath = (await path(page).getAttribute("d"))!;
    await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + (side === "right" ? box.width : 0), box.y + box.height / 2, {
      steps: 12,
    });
    await expect(path(page)).not.toHaveAttribute("d", oldPath);
    await expect(path(page)).toHaveAttribute("d", line);
    const tip = page.locator('[data-overlay-tip="sends"]');
    await expect(tip).toHaveAttribute("marker-end", /url/);
    await expect(tip).toHaveCSS("stroke", "none");
    const previewPath = (await path(page).getAttribute("d"))!;
    await page.mouse.up();
    await editSettled(page, before, (intent) => intent.type === "editArrow");
    await expect(path(page)).toHaveAttribute("d", previewPath);
    await expect
      .poll(() => layout(page))
      .toMatchObject({
        route: "straight",
        anchors: { [slot]: { side } },
      });
  }
  await expect(label(page)).toHaveText("Sends a request");
});

test("a centre drop docks one angled endpoint without changing its bends or other pin", async ({
  page,
}) => {
  const connector = arrow(page);
  await connector.press("Enter");
  await properties(page).getByRole("combobox", { name: "Route" }).selectOption("angled");
  await page.getByRole("button", { name: "Move elbow 1", exact: true }).press("ArrowRight");
  await expect.poll(async () => (await layout(page))?.bends?.first).toBeTruthy();
  const start = page.getByRole("button", { name: "Move arrow start attachment", exact: true });
  const end = page.getByRole("button", { name: "Move arrow end attachment", exact: true });
  await start.press("ArrowUp");
  await expect(start).toHaveAttribute("aria-description", /^top attachment/);
  await end.press("ArrowDown");
  await expect(end).toHaveAttribute("aria-description", /^bottom attachment/);
  const before = await wireBaseline(page);
  const bends = (await layout(page))?.bends;
  const knob = (await end.locator(".arrow-anchor-knob").boundingBox())!;
  const outline = page.locator('[data-element="application-b"] rect.card');
  const idlePointerEvents = await outline.evaluate((node) => getComputedStyle(node).pointerEvents);
  const card = (await outline.boundingBox())!;
  const marker = page.locator("[data-dock-slot]");
  await expect(marker).toHaveCount(0);
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2 + 27, { steps: 8 });
  await expect(marker).toHaveCount(0);
  const centroid = { x: card.x + card.width / 2, y: card.y + card.height / 2 };
  await page.mouse.move(centroid.x, centroid.y, { steps: 8 });
  await expect(marker).toHaveAttribute("data-dock-slot", "end");
  await expect(marker).toHaveAttribute("data-element", "application-b");
  await expect(outline).toHaveCSS("pointer-events", idlePointerEvents);
  await expect(page.locator(".arrow-anchor-dock")).toHaveCount(0);
  const aligned = await marker.evaluate((node) => {
    const shape = node as unknown as SVGGElement;
    const svg = shape.ownerSVGElement!;
    const curve = svg.querySelector<SVGPathElement>('[data-arrow="sends"] path[marker-end]')!;
    const target = shape.querySelector<SVGGraphicsElement>("rect.card")!;
    const tip = curve.getPointAtLength(curve.getTotalLength());
    const bounds = target.getBBox();
    return {
      edgeDistance: Math.min(
        Math.abs(tip.x - bounds.x),
        Math.abs(tip.x - bounds.x - bounds.width),
        Math.abs(tip.y - bounds.y),
        Math.abs(tip.y - bounds.y - bounds.height),
      ),
    };
  });
  expect(aligned.edgeDistance).toBeLessThan(0.1);
  await page.mouse.move(centroid.x, centroid.y + 27);
  await expect(marker).toHaveCount(0);
  await page.mouse.move(centroid.x, centroid.y);
  await expect(outline).toHaveCSS("stroke-width", "4px");
  if (process.env.ARCHIE_186_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_186_SCREENSHOT });
  expect(await wireBaseline(page)).toEqual(before);
  await page.mouse.up();
  const settled = await editSettled(page, before, (intent) => intent.type === "editArrow");
  await expect(end).toHaveAttribute("aria-description", /^Automatic attachment/);
  await expect(marker).toHaveCount(0);
  expect(await layout(page)).toMatchObject({ route: "angled", bends });
  expect((await layout(page))?.anchors).toEqual({ start: { side: "top", offset: 0.5 } });
  expect(settled.reply.view.model?.relationships.find((r) => r.id === "sends")).toMatchObject({
    source: "application-c",
    target: "application-b",
    label: "Sends a request",
  });
});

test("automatic docking highlights the cylinder outline rather than its rectangular bounds", async ({
  page,
}) => {
  const target = page.locator('[data-element="application-b"]');
  await target.press("Enter");
  const prior = await wireBaseline(page);
  await properties(page)
    .getByRole("combobox", { name: "Shape", exact: true })
    .selectOption("cylinder");
  await editSettled(page, prior, (intent) => intent.type === "editElement");

  await arrow(page).press("Enter");
  const end = page.getByRole("button", { name: "Move arrow end attachment", exact: true });
  await end.press("ArrowDown");
  await expect(end).toHaveAttribute("aria-description", /^bottom attachment/);
  const knob = (await end.locator(".arrow-anchor-knob").boundingBox())!;
  const outline = target.locator("path.card");
  const shape = (await outline.boundingBox())!;
  const original = await outline.getAttribute("d");
  const idleStroke = await outline.evaluate((node) => getComputedStyle(node).stroke);
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
  await page.mouse.down();
  await page.mouse.move(shape.x + shape.width / 2, shape.y + shape.height / 2);
  await expect(target).toHaveAttribute("data-dock-slot", "end");
  await expect(page.locator("[data-dock-slot]")).toHaveCount(1);
  await expect(outline).toHaveCSS("stroke-width", "4px");
  await expect(outline).not.toHaveCSS("stroke", idleStroke);
  await expect(outline).toHaveAttribute("d", original!);
  await expect(outline).toHaveAttribute("d", /A .* A /u);
  await expect(target.locator("rect.card")).toHaveCount(0);
  if (process.env.ARCHIE_186_CYLINDER_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_186_CYLINDER_SCREENSHOT });
  await page.mouse.up();
  await expect(end).toHaveAttribute("aria-description", /^Automatic attachment/);
  await expect(page.locator("[data-dock-slot]")).toHaveCount(0);
  await expect(outline).toHaveCSS("stroke", idleStroke);
});

test("angled elbows follow a diagonal drag beyond the endpoint gap", async ({ page }) => {
  const connector = arrow(page);
  await connector.press("Enter");
  await properties(page)
    .getByRole("combobox", { name: "Route", exact: true })
    .selectOption("angled");
  const first = page.locator('[data-arrow-elbow="0"] circle').first();
  const second = page.locator('[data-arrow-elbow="1"] circle').first();
  await expect(first).toBeVisible();
  const coordinates = async (knob: Locator) => ({
    x: Number(await knob.getAttribute("cx")),
    y: Number(await knob.getAttribute("cy")),
  });
  const origin = await coordinates(first);
  const other = await coordinates(second);
  const original = (await path(page).getAttribute("d"))!;
  const box = (await first.boundingBox())!;
  const tx = box.x + box.width / 2 - 170;
  const ty = box.y + box.height / 2 + 115;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(tx, ty, { steps: 8 });
  const moved = { x: Math.round(origin.x - 170), y: Math.round(origin.y + 115) };
  await expect.poll(() => coordinates(first)).toEqual(moved);
  expect(await coordinates(second)).toEqual(other);
  const preview = (await path(page).getAttribute("d"))!;
  const points = (value: string) =>
    [...value.matchAll(/[ML]([^ML]+)/g)].map(([, pair]) => {
      const [x, y] = pair.trim().split(/\s+/).map(Number);
      return { x, y };
    });
  const route = points(preview);
  expect(route).toContainEqual(moved);
  expect(route[0]).toEqual(points(original)[0]);
  expect(route.at(-1)).toEqual(points(original).at(-1));
  for (let i = 1; i < route.length; i++)
    expect(route[i].x === route[i - 1].x || route[i].y === route[i - 1].y).toBe(true);
  await page.mouse.up();
  await expect
    .poll(async () => (await layout(page))?.bends?.first)
    .toMatchObject({ ...moved, free: true });
  await expect(path(page)).toHaveAttribute("d", preview);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect(path(page)).toHaveAttribute("d", original);
  await expect.poll(async () => (await layout(page))?.bends).toBeUndefined();
});

test("Angled docks at a manual attachment without retracing a dragged elbow", async ({ page }) => {
  await drawing(page, "Landscape A");
  await arrow(page).press("Enter");
  await properties(page)
    .getByRole("combobox", { name: "Route", exact: true })
    .selectOption("angled");
  await expect.poll(async () => (await layout(page, "landscape-a"))?.route).toBe("angled");
  const end = page.getByRole("button", { name: "Move arrow end attachment", exact: true });
  await end.press("ArrowLeft");
  await expect
    .poll(async () => (await layout(page, "landscape-a"))?.anchors?.end)
    .toMatchObject({ side: "left" });

  async function moveElbow(slot: 0 | 1, x: number, y: number) {
    const knob = page.locator(`[data-arrow-elbow="${slot}"] circle`).first();
    const drag = await knob.evaluate(
      (circle, target) => {
        const matrix = (circle as SVGCircleElement).getScreenCTM()!;
        const grip = new DOMPoint(
          Number(circle.getAttribute("cx")),
          Number(circle.getAttribute("cy")),
        ).matrixTransform(matrix);
        const end = new DOMPoint(target.x, target.y).matrixTransform(matrix);
        return { startX: grip.x, startY: grip.y, endX: end.x, endY: end.y };
      },
      { x, y },
    );
    const baseline = await wireBaseline(page);
    await page.mouse.move(drag.startX, drag.startY);
    await page.mouse.down();
    await page.mouse.move(drag.endX, drag.endY, { steps: 8 });
    await page.mouse.up();
    await editSettled(page, baseline, (intent) => intent.type === "editArrow");
    const position = slot === 0 ? "first" : "second";
    await expect
      .poll(async () => (await layout(page, "landscape-a"))?.bends?.[position])
      .toEqual({
        x,
        y,
        free: true,
      });
  }

  const coordinates = (svg: string) =>
    [...svg.matchAll(/[ML]([^ML]+)/g)].map(([, pair]) => {
      const [x, y] = pair.trim().split(/\s+/).map(Number);
      return { x, y };
    });
  const before = coordinates((await path(page).getAttribute("d"))!);
  await moveElbow(0, 312, 68);
  await moveElbow(1, 368, 330);
  const route = coordinates((await path(page).getAttribute("d"))!);
  expect(route[0]).toEqual(before[0]);
  expect(route.at(-1)).toEqual(before.at(-1));
  expect(route).toContainEqual({ x: 312, y: 68 });
  expect(route).toContainEqual({ x: 368, y: 330 });
  for (let i = 1; i < route.length - 1; i++) {
    const [a, b, c] = route.slice(i - 1, i + 2);
    expect((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)).toBeGreaterThanOrEqual(0);
  }
  if (process.env.ARCHIE_173_SCREENSHOT) {
    await page.screenshot({ path: process.env.ARCHIE_173_SCREENSHOT });
  }
});

test("dragging the curved arrow body adjusts its path, not its endpoints", async ({ page }) => {
  await arrow(page).press("Enter");
  await properties(page)
    .getByRole("combobox", { name: "Route", exact: true })
    .selectOption("curved");
  await expect(path(page)).toHaveAttribute("d", /C/);
  const original = (await path(page).getAttribute("d"))!;
  const handle = page.getByRole("button", { name: "Move curve", exact: true });
  await expect(handle).toBeVisible();
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const originalLabelY = await label(page).locator("tspan").first().getAttribute("y");
  const before = await wireBaseline(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 35, y - 95, { steps: 12 });
  await expect(path(page)).not.toHaveAttribute("d", original);
  expect(await wireBaseline(page)).toEqual(before);
  await page.mouse.up();
  const written = await editSettled(page, before, (intent) => intent.type === "editArrow");
  const accepted = written.reply.view.model?.diagrams.find((d) => d.id === "containers-system-b");
  expect(accepted?.arrowLayouts?.find((layout) => layout.arrow === "sends")).toHaveProperty(
    "curve",
  );
  const current = (await path(page).getAttribute("d"))!;
  const points = (d: string) => d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  expect(points(current).slice(0, 2)).toEqual(points(original).slice(0, 2));
  expect(points(current).slice(-2)).toEqual(points(original).slice(-2));
  await expect(label(page).locator("tspan").first()).not.toHaveAttribute("y", originalLabelY!);
  await expect(label(page)).toHaveText("Sends a request");
  if (process.env.ARCHIE_CURVE_SCREENSHOT) {
    await page.screenshot({ path: process.env.ARCHIE_CURVE_SCREENSHOT });
  }
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect(path(page)).toHaveAttribute("d", original);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Redo / }).click();
  await expect(path(page)).toHaveAttribute("d", current);
  await handle.press("Home");
  await expect(path(page)).toHaveAttribute("d", original);
});

test("a manually placed arrow label follows a connected shape in preview, commit, export and Undo", async ({
  page,
}) => {
  await page.evaluate(() =>
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true }),
  );
  await drawing(page, "Landscape A");
  const pane = properties(page);
  await arrow(page).press("Enter");
  let baseline = await wireBaseline(page);
  await pane.getByRole("combobox", { name: "Route", exact: true }).selectOption("straight");
  await editSettled(page, baseline, (intent) => intent.type === "editArrow");

  const centre = async () => {
    const coordinates = (await path(page).getAttribute("d"))!
      .match(/-?\d+(?:\.\d+)?/g)!
      .map(Number);
    expect(coordinates).toHaveLength(4);
    const [ax, ay, bx, by] = coordinates;
    return { x: (ax + bx) / 2, y: (ay + by) / 2 };
  };
  const labelPoint = () =>
    label(page)
      .locator("tspan")
      .first()
      .evaluate((node) => ({
        x: Number(node.getAttribute("x")),
        y: Number(node.getAttribute("y")),
      }));
  const manualGrip = await grip(label(page));
  baseline = await wireBaseline(page);
  await page.mouse.move(manualGrip.x, manualGrip.y);
  await page.mouse.down();
  await page.mouse.move(manualGrip.x + 26, manualGrip.y + 52, { steps: 8 });
  await page.mouse.up();
  await editSettled(page, baseline, (intent) => intent.type === "editArrow");
  const placed = (await layout(page, "landscape-a"))!.label!;
  const routeBefore = await centre();
  const titleBefore = await labelPoint();

  const target = page.locator('[data-element="application-b"] rect.card');
  async function dragShape() {
    const bounds = (await target.boundingBox())!;
    const x = bounds.x + bounds.width * 0.7;
    const y = bounds.y + 12;
    const routeBeforeDrag = await centre();
    const titleBeforeDrag = await labelPoint();
    const baseline = await wireBaseline(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 90, y + 55, { steps: 10 });
    const route = await centre();
    const title = await labelPoint();
    expect(route.y).not.toBeCloseTo(routeBeforeDrag.y);
    expect(title.x - titleBeforeDrag.x).toBeCloseTo(route.x - routeBeforeDrag.x, 4);
    expect(title.y - titleBeforeDrag.y).toBeCloseTo(route.y - routeBeforeDrag.y, 4);
    expect(await wireBaseline(page)).toEqual(baseline);
    await page.mouse.up();
    const moved = await editSettled(page, baseline, (intent) => intent.type === "moveElement");
    expect(moved.reply.view.revision).toBe(baseline.revision + 1);
    await expect.poll(labelPoint).toEqual(title);
    const position = (await layout(page, "landscape-a"))!.label!;
    expect(position.x - placed.x).toBeCloseTo(route.x - routeBefore.x, 4);
    expect(position.y - placed.y).toBeCloseTo(route.y - routeBefore.y, 4);
    return { route, title };
  }
  const first = await dragShape();
  const second = await dragShape();

  await openFileExport(page);
  await page
    .getByRole("menu", { name: "Export", exact: true })
    .getByRole("menuitem", { name: "Diagram…", exact: true })
    .click();
  const exportForm = page.getByRole("dialog", { name: "Export diagram", exact: true });
  await exportForm.getByRole("combobox", { name: "Format", exact: true }).selectOption("svg");
  await exportForm.getByRole("button", { name: "Prepare export", exact: true }).click();
  const outgoing = page.waitForEvent("download");
  await exportForm.getByRole("button", { name: "Save export…", exact: true }).click();
  const bytes = await readFile(await (await outgoing).path(), "utf8");
  const exported = await page.evaluate((svg) => {
    const root = new DOMParser().parseFromString(svg, "image/svg+xml");
    const label = Array.from(root.querySelectorAll("tspan")).find(
      (node) => node.textContent === "Sends a request",
    )!;
    return { x: Number(label.getAttribute("x")), y: Number(label.getAttribute("y")) };
  }, bytes);
  expect(exported).toEqual(second.title);

  async function undo() {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Undo Move / }).click();
  }
  await undo();
  await expect.poll(centre).toEqual(first.route);
  await expect.poll(labelPoint).toEqual(first.title);
  await undo();
  await expect.poll(centre).toEqual(routeBefore);
  await expect.poll(labelPoint).toEqual(titleBefore);

  // Direct coordinate edits use the same atomic model write as dragging.
  await page.locator('[data-element="application-b"]').press("Enter");
  baseline = await wireBaseline(page);
  const property = pane.getByRole("spinbutton", { name: "Y", exact: true });
  await property.fill("310");
  await property.press("Enter");
  await editSettled(page, baseline, (intent) => intent.type === "editElement");
  const positioned = await centre();
  const position = (await layout(page, "landscape-a"))!.label!;
  expect(position.y - placed.y).toBeCloseTo(positioned.y - routeBefore.y, 4);
  expect(position.x - placed.x).toBeCloseTo(positioned.x - routeBefore.x, 4);
});

test("converting a curve to Angled preserves its attachments and offers two elbows", async ({
  page,
}) => {
  await arrow(page).press("Enter");
  const route = properties(page).getByRole("combobox", { name: "Route", exact: true });
  await route.selectOption("curved");
  await expect(path(page)).toHaveAttribute("d", /C/);
  const endpoints = () =>
    path(page).evaluate((node: SVGPathElement) => {
      const start = node.getPointAtLength(0);
      const end = node.getPointAtLength(node.getTotalLength());
      return [start.x, start.y, end.x, end.y];
    });
  const before = await endpoints();
  await route.selectOption("angled");
  await expect(page.getByRole("button", { name: "Move elbow 1", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Move elbow 2", exact: true })).toBeVisible();
  await expect(path(page)).toHaveAttribute("d", /^M[^C]+$/);
  const after = await endpoints();
  before.forEach((coordinate, index) => expect(after[index]).toBeCloseTo(coordinate, 2));
});
