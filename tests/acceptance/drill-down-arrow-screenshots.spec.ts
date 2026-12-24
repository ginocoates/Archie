import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #59 visual evidence: the no-trace drill-down (ADR 0016), the shape
// Arrow tool with a card and a ghost, and a recreated arrow. Screenshots
// land in .scratch/verification/archie-59/screenshots for review.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });

test("Arrow tool creates a child-view arrow from a placed card to a parent shape", async ({
  page,
}) => {
  const out = ".scratch/verification/archie-59/screenshots";
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();

  // 1. Context view: the authored summary before any drill-down.
  await page.screenshot({ path: `${out}/01-context-summary.png` });

  // 2. Drill down: parent shapes outside the boundary, NO arrows at all.
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
  await page.screenshot({ path: `${out}/02-drilldown-no-trace.png` });

  // 3. Arm Arrow and select the placed card as the source.
  await page
    .locator('aside[aria-label="Shape palette"]')
    .getByRole("button", {
      name: "Arrow",
      exact: true,
    })
    .click();
  await card(page, "person-a").click();
  await expect(page.locator(".connect-source")).toBeVisible();
  await page.screenshot({ path: `${out}/03-arrow-source.png` });

  // 4. Finish the arrow on the parent-context shape.
  await ghost(page, "system-b").click();
  await expect(page.locator('span[role="status"].sr-only').last()).toContainText(
    "Arrow added from Person A to System B",
  );
  await page.screenshot({ path: `${out}/05-recreated-arrow.png` });
});
