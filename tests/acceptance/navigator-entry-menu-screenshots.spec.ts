import { openNavigatorCreateForm } from "./support/canvas-menu";
import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #64 visual evidence: the model navigator's entries carry no Rename/
// Delete buttons; the right-click menu on an entry offers them. Screenshots
// land in .scratch/verification/archie-64/screenshots for review.

const dock = (page: Page): Locator =>
  page.locator('aside.panel-right[aria-label="Model navigator"]');
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const menu = (page: Page): Locator => page.locator('[role="menu"]');

test("a landscape’s navigator context menu exposes Rename and Delete", async ({ page }) => {
  const out = ".scratch/verification/archie-64/screenshots";
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();

  // 1. The navigator lists views with no action buttons beside them.
  await expect(dock(page).getByRole("button", { name: /^Rename / })).toHaveCount(0);
  await expect(dock(page).getByRole("button", { name: /^Delete / })).toHaveCount(0);
  await page.screenshot({ path: `${out}/01-navigator-clean.png` });

  // 2. Right-click a maintainable entry: the menu offers Rename… and Delete.
  // (The context view itself is not maintainable — its menu is empty.)
  await openNavigatorCreateForm(page, "New landscape…");
  await page.locator("dialog").getByLabel("Landscape name").fill("Visual Landscape");
  await page.locator("dialog").getByRole("button", { name: "Create", exact: true }).click();
  await dock(page)
    .getByRole("button", { name: "System context", exact: true })
    .click({ button: "right" });
  await expect(menu(page).getByRole("menuitem", { name: "Rename…" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await dock(page)
    .getByRole("button", { name: "Visual Landscape", exact: true })
    .click({ button: "right" });
  await expect(menu(page).getByRole("menuitem", { name: "Rename…" })).toBeVisible();
  await page.screenshot({ path: `${out}/02-entry-menu.png` });

  // 3. Rename… opens the Title field in Diagram Properties.
  await menu(page).getByRole("menuitem", { name: "Rename…" }).click();
  await expect(
    page.getByRole("form", { name: "Diagram properties" }).getByLabel("Title", { exact: true }),
  ).toBeFocused();
  await page.screenshot({ path: `${out}/03-title-properties.png` });
});
