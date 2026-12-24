import { expect, type Page } from "@playwright/test";

export async function expectPaddedShapeText(page: Page, id: string, chrome?: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const card = page.locator(`[data-element="${id}"]`);
  await expect(card.locator(".card-name").first()).toBeVisible();
  const clearance = await card.evaluate((group, chrome) => {
    const bounds = (selector: string) =>
      group.querySelector<SVGGraphicsElement>(selector)!.getBBox();
    const body = bounds(".card");
    const text = bounds("text");
    const decoration = chrome ? bounds(chrome) : null;
    const contentTop = decoration ? Math.max(body.y, decoration.y + decoration.height) : body.y;
    return { above: text.y - contentTop, below: body.y + body.height - text.y - text.height };
  }, chrome);
  expect(clearance.above, id + " space above text").toBeGreaterThanOrEqual(10);
  expect(clearance.below, id + " space below text").toBeGreaterThanOrEqual(10);
}
