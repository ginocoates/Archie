import { editSettled, installWire, wireBaseline } from "./support/model-wire";
import { placeFromNavigator } from "./support/place-existing";
import { expect, test } from "@playwright/test";

// Probe for bug #77: is a freshly placed shape immediately draggable?
// Three placement routes are probed: palette place on the context diagram,
// Place existing… on an empty landscape view, and the expandable route —
// place a system (an expandable kind), double-click into its auto-created
// child view, then place an expandable there.

const card = (page: import("@playwright/test").Page, id: string) =>
  page.locator(`[data-element="${id}"]`);

async function centreOf(page: import("@playwright/test").Page, id: string) {
  const b = await card(page, id).locator("rect.card").boundingBox();
  return { x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 };
}

async function dragBody(page: import("@playwright/test").Page, id: string, dx: number, dy: number) {
  const point = await card(page, id)
    .locator("rect.card")
    .evaluate((body) => {
      const bounds = body.getBoundingClientRect();
      for (const x of [0.8, 0.2, 0.5]) {
        for (const y of [0.8, 0.2, 0.5]) {
          const point = { x: bounds.x + bounds.width * x, y: bounds.y + bounds.height * y };
          if (document.elementFromPoint(point.x, point.y) === body) return point;
        }
      }
      throw new Error("No visible card body to drag");
    });
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 8 });
  await page.mouse.up();
}

test("diagnose pointer and worker events when dragging a newly placed palette shape", async ({
  page,
}) => {
  await installWire(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context" })).toBeVisible();

  // Place a software system through the palette (click-to-place).
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", { name: "Software system", exact: true })
    .click();
  const fresh = card(page, "system");
  await expect(fresh).toBeVisible();

  for (const { dx, dy, minimum } of [
    { dx: -140, dy: -90, minimum: 50 },
    { dx: 76, dy: 78, minimum: 30 },
  ]) {
    const before = await centreOf(page, "system");
    const baseline = await wireBaseline(page);
    await dragBody(page, "system", dx, dy);
    // A painted preview can outlive mouseup while the worker commits the move.
    // Wait for the model acknowledgement before beginning the second drag.
    await editSettled(
      page,
      baseline,
      (intent) => intent.type === "moveElement" && intent.elementId === "system",
    );
    await expect
      .poll(async () => {
        const after = await centreOf(page, "system");
        return Math.abs(after.x - before.x) + Math.abs(after.y - before.y);
      })
      .toBeGreaterThan(minimum);
  }
});

test("diagnose pointer and worker events when dragging a newly placed existing element", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context" })).toBeVisible();
  // The fixture already places System A; open the landscape view (which has no
  // placements) and reuse System A from the navigator.
  await page.getByRole("button", { name: "Second drawing" }).click();
  await expect(page.getByRole("heading", { name: "Second drawing" })).toBeVisible();

  await placeFromNavigator(page, "system-a");
  const fresh = card(page, "system-a");
  await expect(fresh).toBeVisible();

  // Immediately press-drag it.
  const before = await centreOf(page, "system-a");
  await page.mouse.move(before.x + 96, before.y + 38);
  await page.mouse.down();
  await page.mouse.move(before.x - 44, before.y - 52, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(
      async () => {
        const c = await centreOf(page, "system-a");
        return Math.abs(c.x - before.x) + Math.abs(c.y - before.y);
      },
      { timeout: 3000 },
    )
    .toBeGreaterThan(50);
});

test("diagnose dragging a newly placed expandable shape", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context" })).toBeVisible();

  // The real expandable route: place a system on the context diagram (an
  // expandable kind — the model auto-creates its scoped child view in the same
  // changeset), double-click to drill into that child view, then place an
  // expandable container there.
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", { name: "Software system", exact: true })
    .click();
  const fresh = card(page, "system");
  await expect(fresh).toBeVisible();

  // Drill into the auto-created child view ("System containers").
  await fresh.dblclick();
  await expect(page.getByRole("heading", { name: "System containers" })).toBeVisible();

  // Place an expandable container on the child view. The container palette
  // button exists only on container diagrams, so this is the real route.
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", { name: "Container", exact: true })
    .click();
  const placed = card(page, "container");
  await expect(placed).toBeVisible();

  // Immediately press-drag it.
  const before = await centreOf(page, "container");
  await page.mouse.move(before.x + 96, before.y + 38);
  await page.mouse.down();
  await page.mouse.move(before.x - 44, before.y - 52, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(
      async () => {
        const c = await centreOf(page, "container");
        return Math.abs(c.x - before.x) + Math.abs(c.y - before.y);
      },
      { timeout: 3000 },
    )
    .toBeGreaterThan(50);
});
