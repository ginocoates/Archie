import { setCanvasZoom } from "./support/canvas-menu";
import { expect, test, type Page } from "@playwright/test";
import { card, drawing, heading, properties } from "./support/shared-facts";
import { editSettled, installWire, readModelView, wireBaseline } from "./support/model-wire";

const face = (page: Page, id: string) => card(page, id).locator("rect.card").first();
const menu = (page: Page) => page.getByRole("menu", { name: "Edit", exact: true });

async function freeBodyPoint(page: Page, id: string) {
  const point = await face(page, id).evaluate((body) => {
    const box = body.getBoundingClientRect();
    for (const y of [0.84, 0.9, 0.5, 0.12, 0.75]) {
      for (const x of [0.08, 0.14, 0.55, 0.85, 0.3]) {
        const point = { x: box.x + box.width * x, y: box.y + box.height * y };
        if (document.elementFromPoint(point.x, point.y) === body) return point;
      }
    }
    return null;
  });
  if (!point) throw Error("No visible body grip for " + id);
  return point;
}

async function selectCards(page: Page, ...ids: string[]) {
  for (const [index, id] of ids.entries()) {
    const target = card(page, id);
    await target.press(index ? "Shift+Enter" : "Enter");
    await expect(target).toHaveAttribute("aria-pressed", "true");
  }
}

async function coordinates(page: Page, diagram: string) {
  return (await readModelView(page)).model?.diagrams
    .find((d) => d.id === diagram)
    ?.placements.map(({ element, x, y }) => [element, x, y]);
}

async function menuAction(page: Page, name: string | RegExp) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await menu(page)
    .getByRole("menuitem", { name, exact: typeof name === "string" })
    .click();
}

async function viewZoom(page: Page) {
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  const command = page.getByRole("menuitem", { name: "Zoom In", exact: true });
  await command.click();
  await command.click();
  await page.keyboard.press("Escape");
}

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
});

test("one drag moves the selected two cards and arrow, with one Undo", async ({ page }) => {
  await drawing(page, "Move");
  await selectCards(page, "a", "b");
  const original = await coordinates(page, "move");
  const originalOther = await coordinates(page, "unchanged");
  const originalArrow = page.locator('[data-arrow="sends"] path[marker-end]');
  const pathBefore = await originalArrow.getAttribute("d");
  const before = await wireBaseline(page);
  const start = await freeBodyPoint(page, "a");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 20, start.y + 10, { steps: 6 });
  await expect(originalArrow).not.toHaveAttribute("d", pathBefore!);
  await page.mouse.up();
  await editSettled(
    page,
    before,
    (intent) => intent.type === "layoutSelection" && intent.layout.type === "move",
  );
  await expect
    .poll(() => coordinates(page, "move"))
    .toEqual([
      ["a", 30, 30],
      ["b", 70, 50],
      ["c", 180, 80],
    ]);
  expect(await coordinates(page, "unchanged")).toEqual(originalOther);
  await menuAction(page, /Undo Move selection/);
  await expect.poll(() => coordinates(page, "move")).toEqual(original);
  await expect(originalArrow).toHaveAttribute("d", pathBefore!);
});

test("aligning mixed-width cards shares their left edge and Undo restores all three", async ({
  page,
}) => {
  await card(page, "platform").dblclick();
  await expect(heading(page, "Order platform containers")).toBeFocused();
  const ids = ["app-a", "app-b", "app-c"];
  await selectCards(page, ...ids);
  await expect(properties(page)).toBeHidden();
  const left = () => Promise.all(ids.map((id) => face(page, id).getAttribute("x")));
  expect(await left()).toEqual(["10", "20", "30"]);
  await menuAction(page, "Align Left");
  await expect.poll(left).toEqual(["10", "10", "10"]);
  for (const id of ids) await expect(card(page, id)).toHaveAttribute("aria-pressed", "true");
  await menuAction(page, /Undo Align left/);
  await expect.poll(left).toEqual(["10", "20", "30"]);
});

test("horizontal distribution keeps card order and equalises the visible gaps", async ({
  page,
}) => {
  await drawing(page, "Distribution");
  await selectCards(page, "app-a", "app-b");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(menu(page).getByRole("menuitem", { name: "Align Left", exact: true })).toBeEnabled();
  await expect(
    menu(page).getByRole("menuitem", { name: "Distribute Horizontally", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await card(page, "app-c")
    .locator(".card-name")
    .first()
    .click({ modifiers: ["Shift"] });
  await expect(card(page, "app-c")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("form", { name: "Edit name", exact: true })).toHaveCount(0);
  await menuAction(page, "Distribute Horizontally");
  await expect
    .poll(() => coordinates(page, "distribution"))
    .toEqual([
      ["app-a", 90, 190],
      ["app-b", 325, 190],
      ["app-c", 560, 190],
    ]);
  const positions = await Promise.all(
    ["app-a", "app-b", "app-c"].map(async (id) => ({
      x: Number(await face(page, id).getAttribute("x")),
      width: Number(await face(page, id).getAttribute("width")),
    })),
  );
  expect(positions[1].x - positions[0].x - positions[0].width).toBe(
    positions[2].x - positions[1].x - positions[1].width,
  );
  if (process.env.ARCHIE_24_SCREENSHOT) {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.screenshot({ path: process.env.ARCHIE_24_SCREENSHOT });
  }
});

test("zoomed group dragging cancels cleanly, then moves both cards by the same world delta", async ({
  page,
}) => {
  await drawing(page, "Distribution");
  await selectCards(page, "app-a", "app-b");
  await viewZoom(page);
  const target = face(page, "app-b");
  const original = await coordinates(page, "distribution");
  const baseline = await wireBaseline(page);
  async function drag() {
    const box = (await target.boundingBox())!;
    const start = await freeBodyPoint(page, "app-b");
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 45, start.y + 30, { steps: 5 });
    expect(Math.abs((await target.boundingBox())!.x - box.x - 45)).toBeLessThanOrEqual(2);
  }
  await drag();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await coordinates(page, "distribution")).toEqual(original);
  expect(await wireBaseline(page)).toEqual(baseline);
  await expect(card(page, "app-a")).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "app-b")).toHaveAttribute("aria-pressed", "true");
  await drag();
  await page.mouse.up();
  await editSettled(page, baseline, (intent) => intent.type === "layoutSelection");
  await expect
    .poll(() => coordinates(page, "distribution"))
    .toEqual([
      ["app-a", 120, 210],
      ["app-b", 310, 210],
      ["app-c", 560, 190],
    ]);
  await drawing(page, "Unchanged");
  await drawing(page, "Distribution");
  await expect(page.locator('svg [data-element][aria-pressed="true"]')).toHaveCount(0);
});

test("a captured group drag cannot write after another edit advances the revision", async ({
  page,
}) => {
  await drawing(page, "Distribution");
  await selectCards(page, "app-a", "app-b");
  const before = await coordinates(page, "distribution");
  const start = await freeBodyPoint(page, "app-b");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 20, { steps: 5 });
  const baseline = await wireBaseline(page);
  await page
    .getByRole("button", { name: "Person", exact: true })
    .evaluate((button: HTMLButtonElement) => button.click());
  await editSettled(page, baseline, (intent) => intent.type === "addElement");
  const committed = await wireBaseline(page);
  await page.mouse.up();
  const status = page.locator(".editor-status-bar [aria-live=polite]");
  await expect(status).toBeVisible();
  await expect(status).toHaveText(/The drawing changed/);
  expect((await coordinates(page, "distribution"))?.slice(0, 3)).toEqual(before);
  expect(await wireBaseline(page)).toEqual(committed);
});

test("Shift activation on an expandable label neither drills nor opens inline editing", async ({
  page,
}) => {
  const root = card(page, "platform");
  const label = root.locator(".card-name").first();
  await label.dblclick({ modifiers: ["Shift"] });
  await expect(heading(page, "System context")).toBeVisible();
  await expect(page.getByRole("form", { name: "Edit name", exact: true })).toHaveCount(0);
});

test("an ordinary name click selects just that card without opening an inline editor", async ({
  page,
}) => {
  await drawing(page, "Distribution");
  await selectCards(page, "app-a", "app-b");
  await card(page, "app-c").locator(".card-name").first().click();
  await expect(page.getByRole("form", { name: "Edit name", exact: true })).toHaveCount(0);
  await expect(card(page, "app-a")).toHaveAttribute("aria-pressed", "false");
  await expect(card(page, "app-b")).toHaveAttribute("aria-pressed", "false");
  await expect(card(page, "app-c")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
  await expect(
    menu(page).getByRole("menuitem", { name: "Align Left", exact: true }),
  ).toBeDisabled();
  await expect(
    menu(page).getByRole("menuitem", { name: "Distribute Horizontally", exact: true }),
  ).toBeDisabled();
});

test("group preview stays visible in blank canvas at 50% and restores the frame on cancel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await drawing(page, "Distribution");
  await selectCards(page, "app-a", "app-b");
  await setCanvasZoom(page, 50);
  const svg = page.locator("svg.drawing");
  const frame = (await svg.boundingBox())!;
  const box = (await page.getByLabel("Drawing canvas", { exact: true }).boundingBox())!;
  const start = await freeBodyPoint(page, "app-b");
  const rightmostCard = await svg
    .locator("rect.card")
    .evaluateAll((cards) => Math.max(...cards.map((card) => card.getBoundingClientRect().right)));
  const destination = box.x + box.width - 12;
  expect(destination).toBeGreaterThan(rightmostCard + 35);
  const baseline = await wireBaseline(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(destination, start.y, { steps: 9 });
  const shifted = (await face(page, "app-b").boundingBox())!;
  const expanded = (await svg.boundingBox())!;
  expect(expanded.x).toBeCloseTo(frame.x, 0);
  expect(shifted.x).toBeGreaterThan(rightmostCard);
  expect(expanded.width).toBeGreaterThan(frame.width);
  expect(expanded.x + expanded.width).toBeGreaterThan(shifted.x + shifted.width);
  await expect(face(page, "app-b")).toBeInViewport();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await svg.boundingBox())!.width).toBeCloseTo(frame.width, 0);
  expect(await wireBaseline(page)).toEqual(baseline);
});

test("group drag snaps the shared delta without rounding away fractional positions", async ({
  page,
}) => {
  await drawing(page, "Distribution");
  await card(page, "app-b").press("Enter");
  const pane = properties(page);
  await pane.getByRole("spinbutton", { name: "X", exact: true }).fill("280.5");
  await pane.getByLabel("X", { exact: true }).press("Tab");
  await expect
    .poll(() => coordinates(page, "distribution"))
    .toEqual([
      ["app-a", 90, 190],
      ["app-b", 280.5, 190],
      ["app-c", 560, 190],
    ]);
  await selectCards(page, "app-a", "app-b");
  await viewZoom(page);
  const start = await freeBodyPoint(page, "app-b");
  const baseline = await wireBaseline(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 45, start.y, { steps: 5 });
  await page.mouse.up();
  await editSettled(page, baseline, (intent) => intent.type === "layoutSelection");
  await expect
    .poll(() => coordinates(page, "distribution"))
    .toEqual([
      ["app-a", 120, 190],
      ["app-b", 310.5, 190],
      ["app-c", 560, 190],
    ]);
});
