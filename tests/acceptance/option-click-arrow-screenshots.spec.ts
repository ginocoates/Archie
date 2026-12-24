import { expect, test } from "@playwright/test";

// Archie #72 visual evidence: Option-click arms the Arrow tool with no source;
// the first box click sets the source, the next commits the target. Screenshots
// land in .scratch/verification/archie-72/screenshots for review.

const card = (page: import("@playwright/test").Page, id: string) =>
  page.locator(`[data-element="${id}"]`);

test("Option-click arms the Arrow tool before source and target clicks commit an arrow", async ({
  page,
}) => {
  const out = ".scratch/verification/archie-72/screenshots";
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context" })).toBeVisible();

  // 1. Option-click a card body: the tool arms with NO source — no halo, but
  // the palette Arrow button shows pressed.
  const shopper = card(page, "shopper");
  await shopper.locator("rect.card").click({ position: { x: 90, y: 14 }, modifiers: ["Alt"] });
  await expect(
    page.getByRole("group", { name: "Drawing tools" }).getByRole("button", { name: "Arrow" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("svg.drawing rect.connect-source")).toHaveCount(0);
  await page.screenshot({ path: `${out}/01-option-click-armed-no-source.png` });

  // 2. First ordinary click on the same card: it becomes the source — the
  // dashed halo appears.
  await shopper.locator("rect.card").click({ position: { x: 90, y: 14 } });
  await expect(page.locator("svg.drawing rect.connect-source")).toHaveCount(1);
  await page.screenshot({ path: `${out}/02-source-halo.png` });

  // 3. Second ordinary click on a different card: the arrow renders and is
  // selected — single-shot commit, no form. The press point stays clear of
  // the name text (the card is 216×100; bottom-right is painted body).
  await card(page, "shop")
    .locator("rect.card")
    .click({ position: { x: 190, y: 85 } });
  await expect(page.locator('g[data-arrow="arrow"]')).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Drawing tools" }).getByRole("button", { name: "Arrow" }),
  ).toHaveAttribute("aria-pressed", "false");
  await page.screenshot({ path: `${out}/03-arrow-committed.png` });
});
