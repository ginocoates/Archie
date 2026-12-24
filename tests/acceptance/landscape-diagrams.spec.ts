import { placeExisting } from "./support/place-existing";
import { openNavigatorCreateForm } from "./support/canvas-menu";
import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #13 (create and maintain scoped landscapes) — rendered web acceptance
// suite. Features pinned (features/landscapes.feature):
//   :3  Create the first landscape from the existing context
//   :9  Create a second landscape with a narrower scope
//   :15 Connect systems on a landscape
//   :20 Reopen a renamed landscape with its authored layout
//   :26 Rename the landscape while retaining its participants
//   :31 Remove a landscape without retiring its systems
//   :37 Undo deletion of a landscape with an authored layout
//
// The fixture (tests/acceptance/landscapes-systems.yaml) is a bare context
// (Person A, System A, System B, System D) with no landscapes: every landscape
// is created, populated and maintained through the real UI. Readback is the DOM
// itself: role-based locators and the rendered geometry through the live CTM.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
// The docked navigator window (wide mode): the aside carries the aria-label.
const dock = (page: Page): Locator =>
  page.locator('aside.panel-right[aria-label="Model navigator"]');
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const dialog = (page: Page): Locator => page.locator("dialog");
const menu = (page: Page): Locator => page.locator('[role="menu"]');
const menuItem = (page: Page, name: string): Locator =>
  menu(page).getByRole("menuitem", { name, exact: true });

// Display names for the announcement strings (the canvas locators key on ids).
const NAMES: Record<string, string> = {
  "person-a": "Person A",
  "system-a": "System A",
  "system-b": "System B",
  "system-d": "System D",
};

type Point = { x: number; y: number };

/** The rendered centre of a card body in diagram coordinates through the live
 * screen CTM (the archie-11 centreOf pattern). */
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
const elementCentre = (page: Page, id: string): Promise<Point> =>
  centreOf(page, `g[data-element="${id}"] rect.card`);

/** Expect a rendered centre to match the expected diagram point (±1px). */
async function expectCentre(actual: Point, expected: Point, what: string) {
  expect(Math.abs(actual.x - expected.x), `${what}: x`).toBeLessThanOrEqual(1);
  expect(Math.abs(actual.y - expected.y), `${what}: y`).toBeLessThanOrEqual(1);
}

/** Open a diagram from the navigator dock and wait for its canvas title. */
async function openDiagram(page: Page, title: string) {
  await dock(page).getByRole("button", { name: title, exact: true }).click();
  await expect(heading(page, title)).toBeVisible();
}

/** Create a landscape through the navigator menu's "New landscape…" form. The
 * created view activates immediately (archie #76): the heading check is the pin. */
async function createLandscape(page: Page, title: string) {
  await openNavigatorCreateForm(page, "New landscape…");
  await expect(dialog(page).getByLabel("Landscape name")).toBeVisible();
  await dialog(page).getByLabel("Landscape name").fill(title);
  await dialog(page).getByRole("button", { name: "Create", exact: true }).click();
  await expect(live(page).filter({ hasText: `Created landscape ${title}` })).toBeVisible();
  // Navigate-on-create (bug #76): the app shows the new diagram straight away.
  await expect(heading(page, title)).toBeVisible();
}

/** Rename a landscape through its navigator entry's right-click menu
 * (archie #64): the maintenance actions left the panel chrome. */
async function renameLandscape(page: Page, from: string, to: string) {
  await dock(page).getByRole("button", { name: from, exact: true }).click({ button: "right" });
  await expect(menuItem(page, "Rename…")).toBeVisible();
  await menuItem(page, "Rename…").click();
  const title = page
    .getByRole("form", { name: "Diagram properties", exact: true })
    .getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toBeFocused();
  await expect(title).toHaveValue(from);
  await expect(page.getByRole("dialog", { name: "Rename landscape", exact: true })).toHaveCount(0);
  await title.fill(to);
  await title.press("Tab");
  await expect(heading(page, to)).toBeVisible();
}

/** Delete a landscape through its navigator entry's right-click menu
 * (archie #64). The editor's own "That diagram was closed" notice can replace
 * the deletion announcement when the deleted landscape was the current view, so
 * the readback is the navigator entry itself (asserted by the callers). */
async function removeLandscape(page: Page, title: string) {
  await dock(page).getByRole("button", { name: title, exact: true }).click({ button: "right" });
  await expect(menuItem(page, "Delete")).toBeVisible();
  await menuItem(page, "Delete").click();
}

/** Commit an arrow with the two-stage palette tool: arm, source, target. */
async function commitArrow(page: Page, source: string, target: string) {
  await card(page, source).click();
  await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
  await expect(live(page).filter({ hasText: `${NAMES[source]} is the source` })).toBeVisible();
  await card(page, target).click();
  await expect(
    live(page).filter({ hasText: `Arrow added from ${NAMES[source]} to ${NAMES[target]}` }),
  ).toBeVisible();
}

test.describe("named landscapes", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
  });

  test("create the first landscape from the existing context", async ({ page }) => {
    await createLandscape(page, "Landscape A");
    // The navigator lists it with its title.
    await expect(
      dock(page).getByRole("button", { name: "Landscape A", exact: true }),
    ).toBeVisible();

    await openDiagram(page, "Landscape A");
    await placeExisting(page, "person-a");
    await placeExisting(page, "system-a");
    await placeExisting(page, "system-b");
    await expect(card(page, "person-a")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
    await expect(card(page, "system-b")).toBeVisible();

    // The context is untouched: the same person and systems still show.
    await openDiagram(page, "System context");
    await expect(card(page, "person-a")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
    await expect(card(page, "system-b")).toBeVisible();
  });

  test("create a second landscape with a narrower scope", async ({ page }) => {
    await createLandscape(page, "Landscape A");
    await openDiagram(page, "Landscape A");
    await placeExisting(page, "person-a");
    await placeExisting(page, "system-a");
    await placeExisting(page, "system-b");
    await placeExisting(page, "system-d");

    await createLandscape(page, "Landscape B");
    await openDiagram(page, "Landscape B");
    await placeExisting(page, "person-a");
    await placeExisting(page, "system-b");

    // The navigator lists both landscapes.
    await expect(
      dock(page).getByRole("button", { name: "Landscape A", exact: true }),
    ).toBeVisible();
    await expect(
      dock(page).getByRole("button", { name: "Landscape B", exact: true }),
    ).toBeVisible();
    // B is the narrow one; A keeps the wider scope.
    await expect(card(page, "person-a")).toBeVisible();
    await expect(card(page, "system-b")).toBeVisible();
    await expect(card(page, "system-a")).toHaveCount(0);
    await expect(card(page, "system-d")).toHaveCount(0);
    await openDiagram(page, "Landscape A");
    await expect(card(page, "system-d")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
  });

  test("connect systems on a landscape with a label", async ({ page }) => {
    await createLandscape(page, "Landscape A");
    await openDiagram(page, "Landscape A");
    // Distinct positions: overlapping default placements would make the
    // source click hit the wrong card.
    await placeExisting(page, "system-a", { x: 160, y: 160 });
    await placeExisting(page, "system-b", { x: 720, y: 160 });

    await commitArrow(page, "system-a", "system-b");
    await expect(arrow(page, "arrow")).toBeVisible();

    await expect(page.getByRole("button", { name: "Add label", exact: true })).toHaveCount(0);
    const label = page.locator("aside.properties").getByLabel("Label", { exact: true });
    await label.fill("Requests a service");
    await label.press("Enter");
    await expect(page.locator('[data-arrow-label="arrow"]')).toHaveText("Requests a service");
  });

  test("reopen a renamed landscape with its authored layout", async ({ page }) => {
    await createLandscape(page, "Original Landscape");
    await openDiagram(page, "Original Landscape");
    await placeExisting(page, "system-b", { x: 240, y: 80 });
    await expectCentre(await elementCentre(page, "system-b"), { x: 240, y: 80 }, "system-b");

    await openDiagram(page, "System context");
    await renameLandscape(page, "Original Landscape", "Landscape A");
    await openDiagram(page, "System context");
    await openDiagram(page, "Landscape A");
    // The authored layout survived the rename and the reopen.
    await expectCentre(await elementCentre(page, "system-b"), { x: 240, y: 80 }, "system-b");
    // No second landscape under the old name.
    await expect(dock(page).getByRole("button", { name: "Original Landscape" })).toHaveCount(0);
  });

  test("rename the landscape while retaining its participants", async ({ page }) => {
    await createLandscape(page, "Original Landscape");
    await openDiagram(page, "Original Landscape");
    await placeExisting(page, "system-a");
    await placeExisting(page, "system-b");

    await renameLandscape(page, "Original Landscape", "Landscape A");
    await expect(
      dock(page).getByRole("button", { name: "Landscape A", exact: true }),
    ).toBeVisible();
    await expect(dock(page).getByRole("button", { name: "Original Landscape" })).toHaveCount(0);
    await openDiagram(page, "Landscape A");
    await expect(card(page, "system-a")).toBeVisible();
    await expect(card(page, "system-b")).toBeVisible();
    // An ordinary selection followed by a blank click opens Properties
    // without unexpectedly refocusing Title.
    await card(page, "system-a").press("Enter");
    await page.getByLabel("Drawing canvas", { exact: true }).click({ position: { x: 6, y: 6 } });
    const title = page
      .getByRole("form", { name: "Diagram properties" })
      .getByLabel("Title", { exact: true });
    await expect(title).toBeVisible();
    await expect(title).not.toBeFocused();
  });

  test("remove a landscape without retiring its systems", async ({ page }) => {
    await createLandscape(page, "Landscape A");
    await openDiagram(page, "Landscape A");
    await placeExisting(page, "system-b");
    await createLandscape(page, "Landscape B");
    await openDiagram(page, "Landscape B");
    await placeExisting(page, "system-b");

    await removeLandscape(page, "Landscape B");
    await expect(dock(page).getByRole("button", { name: "Landscape B", exact: true })).toHaveCount(
      0,
    );
    // A still shows the same software system.
    await openDiagram(page, "Landscape A");
    await expect(card(page, "system-b")).toBeVisible();
  });

  test("undo deletion of a landscape with an authored layout", async ({ page }) => {
    await createLandscape(page, "Landscape B");
    await openDiagram(page, "Landscape B");
    await placeExisting(page, "system-b", { x: 240, y: 80 });

    await removeLandscape(page, "Landscape B");
    await expect(dock(page).getByRole("button", { name: "Landscape B", exact: true })).toHaveCount(
      0,
    );

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await menu(page).getByRole("menuitem", { name: /^Undo/ }).click();
    await expect(live(page).filter({ hasText: /Undid/ })).toBeVisible();

    // The landscape returns with the same authored layout.
    await openDiagram(page, "Landscape B");
    await expectCentre(await elementCentre(page, "system-b"), { x: 240, y: 80 }, "system-b");
  });
});

test("narrow Navigator Rename opens the target Title field without another dialog", async ({
  page,
}) => {
  await page.goto("/");
  await createLandscape(page, "Compact title");
  await expect(heading(page, "Compact title")).toBeVisible();
  await page.setViewportSize({ width: 700, height: 850 });
  await page.getByRole("button", { name: "Navigator", exact: true }).click();
  const navigator = page.getByRole("dialog", { name: "Drawings", exact: true });
  await navigator.getByRole("button", { name: "Compact title", exact: true }).press("Shift+F10");
  await navigator.getByRole("menuitem", { name: "Rename…", exact: true }).click();
  await expect(navigator).toHaveCount(0);
  const title = page
    .getByRole("form", { name: "Diagram properties", exact: true })
    .getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toBeFocused();
  await title.fill("Compact renamed");
  await title.press("Tab");
  await expect(heading(page, "Compact renamed")).toBeVisible();
});
