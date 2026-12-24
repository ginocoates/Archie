import { openNavigatorCreateForm } from "./support/canvas-menu";
import { expect, test, type Locator, type Page } from "@playwright/test";

const canvas = (page: Page) => page.getByLabel("Drawing canvas", { exact: true });
const nav = (page: Page) => page.getByRole("complementary", { name: "Model navigator" });

type Coordinates = { x: number; y: number };

async function centre(target: Locator): Promise<Coordinates> {
  const box = await target.boundingBox();
  if (!box) throw new Error("The context target has no rendered bounds");
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

async function expectAnchored(
  page: Page,
  name: string | RegExp,
  click: Coordinates,
  bounds?: Locator,
) {
  const menu = page.getByRole("menu", { name });
  await expect(menu).toBeVisible();
  const area = bounds ? await bounds.boundingBox() : null;
  const viewport = page.viewportSize()!;
  const left = Math.max(0, area?.x ?? 0);
  const top = Math.max(0, area?.y ?? 0);
  const right = Math.min(viewport.width, area ? area.x + area.width : viewport.width);
  const bottom = Math.min(viewport.height, area ? area.y + area.height : viewport.height);
  await expect
    .poll(async () => {
      const box = await menu.boundingBox();
      if (!box) return Infinity;
      const expectedX = Math.max(left, Math.min(click.x, right - box.width));
      const expectedY = Math.max(top, Math.min(click.y, bottom - box.height));
      return Math.max(Math.abs(box.x - expectedX), Math.abs(box.y - expectedY));
    })
    .toBeLessThanOrEqual(2);
  return menu;
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
});

test("shape and arrow menus follow the pointer on a scrolled canvas", async ({ page }) => {
  const scroller = canvas(page);
  await scroller.evaluate((element) => (element.scrollLeft = 110));
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const card = page.locator('[data-element="shop"] .card-name');
  const shapeClick = await centre(card);
  await page.mouse.click(shapeClick.x, shapeClick.y, { button: "right" });
  await expectAnchored(page, "Shape Shop platform", shapeClick, scroller);
  await page.keyboard.press("Escape");

  const arrow = page.locator('[data-arrow-label="browses"]').getByText("Browses", { exact: true });
  const arrowClick = await centre(arrow);
  await page.mouse.click(arrowClick.x, arrowClick.y, { button: "right" });
  await expectAnchored(page, "Arrow browses", arrowClick, scroller);
});

test("shape menu stays within the canvas at the right edge", async ({ page }) => {
  const scroller = canvas(page);
  const target = page.locator('[data-element="payments"] .card-name');
  const area = (await scroller.boundingBox())!;
  const targetCentre = await centre(target);
  await scroller.evaluate(
    (element, delta) => (element.scrollLeft += delta),
    targetCentre.x - (area.x + area.width - 16),
  );
  const click = await centre(target);
  expect(area.x + area.width - click.x).toBeLessThan(140);
  await page.mouse.click(click.x, click.y, { button: "right" });
  const menu = await expectAnchored(page, /^Shape /, click, scroller);
  const actual = (await menu.boundingBox())!;
  expect(actual.x + actual.width).toBeLessThanOrEqual(area.x + area.width + 1);
});

test("navigator context menu clamps at the browser edge and has a keyboard anchor", async ({
  page,
}) => {
  await openNavigatorCreateForm(page, "New landscape…");
  const form = page.getByRole("dialog");
  await form.getByLabel("Landscape name").fill("Position QA");
  await form.getByRole("button", { name: "Create", exact: true }).click();
  const target = nav(page).getByRole("button", { name: "Position QA", exact: true });
  await expect(target).toBeVisible();
  const box = (await target.boundingBox())!;
  const click = { x: Math.round(box.x + box.width - 4), y: Math.round(box.y + box.height / 2) };
  await page.mouse.click(click.x, click.y, { button: "right" });
  const menu = await expectAnchored(page, "Diagram Position QA", click);
  await expect(menu.getByRole("menuitem", { name: "Rename…" })).toBeFocused();
  await page.keyboard.press("Escape");
  await target.focus();
  await page.keyboard.press("Shift+F10");
  await expectAnchored(page, "Diagram Position QA", { x: box.x, y: box.y + box.height });
});

test("the narrow navigator menu remains usable inside its modal", async ({ page }) => {
  await openNavigatorCreateForm(page, "New landscape…");
  const form = page.getByRole("dialog");
  await form.getByLabel("Landscape name").fill("Narrow QA");
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Narrow QA", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 700, height: 700 });
  await page.getByRole("button", { name: "Navigator", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Drawings" });
  const row = modal.getByRole("button", { name: "Narrow QA", exact: true });
  const click = await centre(row);
  await page.mouse.click(click.x, click.y, { button: "right" });
  const menu = await expectAnchored(page, "Diagram Narrow QA", click);
  await expect(menu.getByRole("menuitem", { name: "Rename…" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(modal).toBeVisible();
  await expect(row).toBeFocused();
});
