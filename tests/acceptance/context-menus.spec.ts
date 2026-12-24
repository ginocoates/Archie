import { openNavigatorCreateForm } from "./support/canvas-menu";
import { expect, test, type Page } from "@playwright/test";

const menus = (page: Page) => page.locator(".step-menu[role=menu]");
const arrow = (page: Page) => page.locator('g[data-arrow="browses"]');
const row = (page: Page) =>
  page
    .getByRole("complementary", { name: "Model navigator" })
    .getByRole("button", { name: "QA Landscape" });

async function openFixture(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  const nav = page.getByRole("complementary", { name: "Model navigator" });
  await openNavigatorCreateForm(page, "New landscape…");
  const create = page.getByRole("dialog");
  await create.getByLabel("Landscape name").fill("QA Landscape");
  await create.getByRole("button", { name: "Create", exact: true }).click();
  await nav.getByRole("button", { name: "System context", exact: true }).click();
  await expect(arrow(page)).toBeVisible();
}

async function expectOnly(page: Page, name: string) {
  await expect(menus(page)).toHaveCount(1);
  await expect(menus(page)).toHaveAccessibleName(name);
}

test("right-click replaces the previous canvas or navigator menu in either direction", async ({
  page,
}) => {
  await openFixture(page);
  await page
    .locator('[data-arrow-label="browses"]')
    .getByText("Browses", { exact: true })
    .click({ button: "right" });
  await expectOnly(page, "Arrow browses");
  await row(page).click({ button: "right" });
  await expectOnly(page, "Diagram QA Landscape");
  await expect(menus(page).getByRole("menuitem", { name: "Rename…" })).toBeVisible();

  await page
    .locator('[data-arrow-label="browses"]')
    .getByText("Browses", { exact: true })
    .click({ button: "right" });
  await expectOnly(page, "Arrow browses");
  await expect(menus(page).getByRole("menuitem", { name: "Delete" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menus(page)).toHaveCount(0);
});

test("keyboard menu takes focus; Escape closes it and returns to its trigger", async ({ page }) => {
  await openFixture(page);
  await arrow(page).focus();
  await page.keyboard.press("Shift+F10");
  await expectOnly(page, "Arrow browses");
  await expect(menus(page).getByRole("menuitem", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menus(page)).toHaveCount(0);
  await expect(arrow(page)).toBeFocused();

  await row(page).focus();
  await page.keyboard.press("Shift+F10");
  await expectOnly(page, "Diagram QA Landscape");
  await expect(menus(page).getByRole("menuitem", { name: "Rename…" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menus(page)).toHaveCount(0);
  await expect(row(page)).toBeFocused();
});

test("clicking outside closes a shape menu and selects the clicked shape without stealing focus", async ({
  page,
}) => {
  await openFixture(page);
  const shop = page.locator('g[data-element="shop"]');
  const payments = page.locator('g[data-element="payments"]');
  await shop.locator(".card-name").first().click({ button: "right" });
  await expectOnly(page, "Shape Shop platform");
  await payments.locator(".card-name").first().click();
  await expect(menus(page)).toHaveCount(0);
  await expect(payments).toHaveAttribute("aria-pressed", "true");
  await expect(payments).toBeFocused();
});

test("opening View dismisses the navigator context menu without closing the dock", async ({
  page,
}) => {
  await openFixture(page);
  await row(page).press("Shift+F10");
  await expectOnly(page, "Diagram QA Landscape");
  const nav = page.getByRole("complementary", { name: "Model navigator" });
  const view = page.getByRole("button", { name: "View", exact: true });
  await view.click();
  await expect(menus(page)).toHaveCount(0);
  await expect(view).toHaveAttribute("aria-expanded", "true");
  await expect(nav).toBeVisible();
});

test("an outside click closes the navigator creation menu and it can be reopened", async ({
  page,
}) => {
  await openFixture(page);
  const navigator = page.getByRole("complementary", { name: "Model navigator" });
  await navigator.press("Shift+F10");
  await expectOnly(page, "Model navigator");
  await page.getByRole("heading", { name: "Shop platform", exact: true, level: 1 }).click();
  await expect(menus(page)).toHaveCount(0);
  await openNavigatorCreateForm(page, "New landscape…");
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("arrow deletion uses a generic confirmation without its label or old grouping copy", async ({
  page,
}) => {
  await openFixture(page);
  await page
    .locator('[data-arrow-label="browses"]')
    .getByText("Browses", { exact: true })
    .click({ button: "right" });
  await menus(page).getByRole("menuitem", { name: "Delete", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: "Delete this arrow?", exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).not.toContainText(/browses|group/i);
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(arrow(page)).toBeVisible();
});
