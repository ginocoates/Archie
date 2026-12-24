import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Temporary: archie-11's passing ghost-drag gesture, replayed under the
// relationships fixture with a doc-level event trace. If the blur appears here
// too, it is universal; if not, it is probe-specific.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });

type Point = { x: number; y: number };

async function centreOf(page: Page, selector: string): Promise<Point> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel) as SVGGraphicsElement | null;
    const svg = document.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM();
    if (!el || !svg || !matrix) throw new Error(`card or drawing svg missing for ${sel}`);
    const bounds = el.getBoundingClientRect();
    const centre = new DOMPoint(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    ).matrixTransform(matrix.inverse());
    return { x: centre.x, y: centre.y };
  }, selector);
}

const ghostCentre = (page: Page, id: string): Promise<Point> =>
  centreOf(page, `g[data-ghost="${id}"] rect.card`);

const ghostBodyHit = async (page: Page, id: string): Promise<Point> => {
  const box = await ghost(page, id).locator("rect.card").boundingBox();
  if (!box) throw new Error(`ghost ${id} has no bounding box`);
  for (const probe of [
    { fx: 0.5, fy: 0.85 },
    { fx: 0.5, fy: 0.7 },
    { fx: 0.25, fy: 0.6 },
    { fx: 0.75, fy: 0.6 },
  ]) {
    const x = box.x + box.width * probe.fx;
    const y = box.y + box.height * probe.fy;
    const ok = await page.evaluate(
      ({ x, y, id }) => {
        const el = document.elementFromPoint(x, y);
        if (!el) return false;
        const painted = /^(rect|path|circle|ellipse|polygon|line|g|svg)$/.test(
          el.tagName.toLowerCase(),
        );
        return painted && !!el.closest(`[data-ghost="${id}"]`);
      },
      { x, y, id },
    );
    if (ok) return { x, y };
  }
  throw new Error(`no painted body hit found for ghost ${id}`);
};

test("record pointer and focus events while dragging a parent shape and collapsing its view", async ({
  page,
}) => {
  await page.goto("/");
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();

  await page.evaluate(() => {
    const w = window as unknown as { __docEvents?: string[] };
    w.__docEvents = [];
    document.addEventListener(
      "pointerdown",
      (ev) => w.__docEvents!.push(`down:${(ev.target as Element)?.tagName}`),
      true,
    );
    document.addEventListener(
      "pointerup",
      (ev) => w.__docEvents!.push(`up:${(ev.target as Element)?.tagName}`),
      true,
    );
    window.addEventListener(
      "blur",
      () => w.__docEvents!.push(`window-blur:active=${document.activeElement?.tagName}`),
      true,
    );
    window.addEventListener("focus", () => w.__docEvents!.push("window-focus"), true);
  });

  await ghost(page, "system-b").locator("rect.card").scrollIntoViewIfNeeded();
  const before = await ghostCentre(page, "system-b");
  console.log("TRACE before", JSON.stringify(before));
  const press = await ghostBodyHit(page, "system-b");
  const release = { x: press.x + 120, y: press.y + 60 };
  await page.mouse.move(press.x, press.y);
  await page.mouse.down();
  await page.mouse.move(release.x, release.y, { steps: 8 });
  await page.mouse.up();

  const docEvents = await page.evaluate(
    () => (window as unknown as { __docEvents?: string[] }).__docEvents,
  );
  console.log("TRACE docEvents", JSON.stringify(docEvents));

  await page
    .locator('nav[aria-label="Breadcrumb"]')
    .getByRole("button", { name: "System context" })
    .click();
  await expect(heading(page, "System context")).toBeVisible();
  const after = await centreOf(page, 'g[data-element="system-b"] rect.card');
  console.log("TRACE after collapse", JSON.stringify(after));
});
