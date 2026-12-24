import { expect, test, type Locator, type Page } from "@playwright/test";

const card = (page: Page, id: string) => page.locator(`[data-element="${id}"]`);
const ghost = (page: Page, id: string) => page.locator(`[data-ghost="${id}"]`);
const boundary = (page: Page) =>
  page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-rect");

async function drill(page: Page, id: string, title: string) {
  await card(page, id).dblclick();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
}

async function expectOutside(context: Locator, inside: Locator) {
  await expect(context).toBeVisible();
  const a = (await context.boundingBox())!;
  const b = (await inside.boundingBox())!;
  const disjoint =
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  expect(disjoint, "the context card is completely outside this scope").toBe(true);
}

async function reachComponents(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  await expect(page.locator('[data-arrow="places"]')).toBeVisible();
  await drill(page, "system-a", "System A containers");
  await expectOutside(ghost(page, "person-a"), boundary(page));
  await expect(ghost(page, "payments")).toHaveCount(0);
  await expect(page.locator('[data-arrow="places"]')).toHaveCount(0);
  await drill(page, "app", "Storefront components");
}

async function expectCodeContext(page: Page) {
  for (const id of ["person-a", "payments", "system-a", "app", "orders"]) {
    await expect(ghost(page, id)).toHaveCount(0);
  }
  await expectOutside(ghost(page, "stock"), boundary(page));
  await expect(page.locator("[data-arrow]")).toHaveCount(0);
}

test("drill-down renders linked immediate-parent context, not ancestor shapes or inherited arrows", async ({
  page,
}) => {
  await reachComponents(page);
  for (const id of ["person-a", "payments", "system-a", "app"]) {
    await expect(ghost(page, id)).toHaveCount(0);
  }
  await expect(page.locator('[data-arrow="checks-stock"]')).toBeVisible();
  await drill(page, "orders", "Orders code");
  await expectCodeContext(page);
});

test("a fresh load shows the same linked immediate-parent context", async ({ page }) => {
  await reachComponents(page);
  await drill(page, "orders", "Orders code");
  await expectCodeContext(page);
  const before = await ghost(page, "stock").boundingBox();
  await reachComponents(page);
  await drill(page, "orders", "Orders code");
  await expectCodeContext(page);
  expect(await ghost(page, "stock").boundingBox()).toEqual(before);
});
