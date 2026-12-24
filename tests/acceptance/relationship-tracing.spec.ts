import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #12 (relationship tracing, ADR 0004 explicit parent grouping) —
// rendered web acceptance suite. Features pinned:
//   structural-relationships :3  Expand a system to see the authored detail
//   structural-relationships :10 Assign two distinct connections to one parent
//   structural-relationships :17 Trace a child relationship one level deeper
//   structural-relationships :24 Collapse preserves the summary
//   structural-relationships :30 Reopen the boundary after saving it collapsed
//   structural-relationships :36 Keep the detailed connection without its parent
//   structural-relationships :44 Undo restores the parent and its grouping
//   c4-hierarchy :70            Detail a cross-boundary relationship
//   c4-hierarchy :98            Connect a component to a container outside it
//
// The fixture (tests/acceptance/relationships-tracing.yaml) carries the summary
// "Uses the system" (Person A → System A) plus its saved collapsed container
// view with two authored children grouped under it. Readback is the DOM itself:
// role-based locators, data attributes and the live region — no wire recording.
// Since archie #59 / ADR 0016 the drill-down renders NO inherited arrows at
// all: the parent shapes stand outside the boundary unlinked, and the author
// recreates connections with the Arrow tool, picking each endpoint in turn.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const subdued = (page: Page, id: string): Locator =>
  page.locator(`[data-arrow="${id}"][data-subdued="true"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const crumb = (page: Page): Locator => page.locator('nav[aria-label="Breadcrumb"]');
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const properties = (page: Page): Locator => page.locator("aside.properties");
const dialog = (page: Page): Locator => page.getByRole("dialog");
const menu = (page: Page): Locator => page.locator('[role="menu"]');

// Display names for the announcement strings (the canvas locators key on ids).
const NAMES: Record<string, string> = {
  "person-a": "Person A",
  "system-a": "System A",
  "system-b": "System B",
  "application-a": "Application A",
  "application-c": "Application C",
  "component-a": "Component A",
};

const menuItem = (page: Page, name: string): Locator =>
  menu(page).getByRole("menuitem", { name, exact: true });
async function openEditMenu(page: Page) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
}

/** Drill into System A's saved container view and wait for its canvas title. */
async function openContainers(page: Page) {
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
}

/** Fill a controlled form field by field and verify every value settled.
 * Back-to-back fills race the form's controlled state (archie #8's
 * "Application Bapplication-b" class), so drifted fields are re-filled for a
 * few rounds before giving up. Same helper as the archie-9/10 suites. */
async function fillVerified(
  form: Locator,
  fields: { role: "textbox" | "spinbutton"; label: string; value: string }[],
): Promise<void> {
  const locate = (f: (typeof fields)[number]) =>
    form.getByRole(f.role, { name: f.label, exact: true });
  for (const f of fields) await locate(f).fill(f.value);
  for (let round = 0; round < 4; round++) {
    const drifted: typeof fields = [];
    for (const f of fields) {
      const current = await locate(f).inputValue();
      if (current !== f.value) drifted.push(f);
    }
    if (drifted.length === 0) return;
    for (const f of drifted) await locate(f).fill(f.value);
  }
  throw new Error("form fields never settled — the controlled-form race persisted");
}

/** Select the arrow by keyboard rather than hitting its label or the path's bounding box. */
async function selectArrow(page: Page, id: string) {
  await arrow(page, id).press("Enter");
}

/** Select a placed or parent-context shape as the source via the Arrow tool. */
async function connectFrom(page: Page, id: string, source = card(page, id)) {
  await source.click();
  await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
  await expect(live(page).filter({ hasText: `${NAMES[id]} is the source.` })).toBeVisible();
}

/** Place a component on the current view and pin it at authored coordinates.
 * The fills go through fillVerified — the controlled form races with
 * back-to-back fills (the #8 "Application Bapplication-b" class), which here
 * would smear the X coordinate into the name ("Component A440"). */
async function addComponent(page: Page, x: number, y: number) {
  await palette(page).getByRole("button", { name: "Component", exact: true }).click();
  await expect(live(page).filter({ hasText: "Selected Component" })).toBeVisible();
  const form = properties(page).locator("form");
  await fillVerified(form, [
    { role: "textbox", label: "Name", value: "Component A" },
    { role: "textbox", label: "Identifier", value: "component-a" },
    { role: "spinbutton", label: "X", value: String(x) },
    { role: "spinbutton", label: "Y", value: String(y) },
  ]);
  await form.getByLabel("Y", { exact: true }).press("Tab");
  await expect(card(page, "component-a")).toBeVisible();
}

/** Confirm the Delete arrow modal for the given arrow id. */
async function confirmDeleteArrow(page: Page, label: string) {
  await expect(dialog(page)).toHaveAccessibleName("Delete this arrow?");
  await dialog(page).getByRole("button", { name: "Delete arrow", exact: true }).click();
  await expect(live(page).filter({ hasText: "Deleted " + label })).toBeVisible();
}

/** Open an arrow’s context menu with the keyboard and choose Delete (archie #74): the delete
 * moved out of Properties into the canvas right-click menu. */
async function deleteArrowFromMenu(page: Page, id: string) {
  await arrow(page, id).press("Shift+F10");
  await expect(menuItem(page, "Delete")).toBeVisible();
  await menuItem(page, "Delete").click();
}

test.describe("relationship tracing", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(heading(page, "System context")).toBeVisible();
    await expect(arrow(page, "arrow-1")).toBeVisible();
  });

  test("expand a system to see the authored detail of a parent arrow", async ({ page }) => {
    await openContainers(page);
    // The inherited summary renders with NO trace at all (archie #59, ADR
    // 0016): only the parent shapes stand outside the boundary.
    await expect(subdued(page, "arrow-1")).toHaveCount(0);
    // The authored child is visible from Person A to Application C.
    await expect(arrow(page, "arrow-3")).toBeVisible();
    await expect(arrow(page, "arrow-3")).toHaveAttribute(
      "aria-label",
      "Person A to Application C, Sends input",
    );
    // The parent shapes are reachable: Person A is placed on this view as a
    // card and can be picked as an arrow source.
    await expect(card(page, "person-a")).toBeVisible();
    await connectFrom(page, "person-a");
    await card(page, "application-c").click();
    await expect(
      live(page).filter({ hasText: "Arrow added from Person A to Application C" }),
    ).toBeVisible();
  });

  test("assign two distinct connections to the same parent", async ({ page }) => {
    await openContainers(page);
    // A third connection from Person A (a placed card on this view) to the
    // neighbouring system ghost: the Arrow tool commits it. The recreated arrow is a fresh relationship — the
    // grouping pointer belongs to the fixture's authored children only.
    await connectFrom(page, "person-a");
    await ghost(page, "system-b").click();
    await expect(
      live(page).filter({ hasText: "Arrow added from Person A to System B" }),
    ).toBeVisible();
    await expect(properties(page)).not.toContainText("Child of");
    // Both pre-existing children still belong to the summary, targets intact.
    await selectArrow(page, "arrow-2");
    await expect(properties(page)).toContainText("Child of Uses the system");
    await expect(properties(page)).toContainText("Person A to Application A, Sends a request");
    await selectArrow(page, "arrow-3");
    await expect(properties(page)).toContainText("Child of Uses the system");
    await expect(properties(page)).toContainText("Person A to Application C, Sends input");
  });

  test("trace a child relationship one level deeper", async ({ page }) => {
    await openContainers(page);
    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();
    // The child "Sends a request" touches this view's scope element, so it
    // would trace in one level down — but the inherited arrows render with no
    // trace at all (archie #59, ADR 0016).
    await expect(subdued(page, "arrow-2")).toHaveCount(0);
    await addComponent(page, 440, 200);
    // A new connection from Person A (ghost) to Component A.
    await connectFrom(page, "person-a", ghost(page, "person-a"));
    await card(page, "component-a").click();
    await expect(
      live(page).filter({ hasText: "Arrow added from Person A to Component A" }),
    ).toBeVisible();
    // The middle arrow keeps its own parent: the chain survives two levels.
    // It lives on the containers view (one level up), so its grouping reads
    // back through the model navigator rather than the canvas.
    await crumb(page).getByRole("button", { name: "Containers", exact: true }).click();
    await expect(heading(page, "System A containers")).toBeVisible();
    await selectArrow(page, "arrow-2");
    await expect(properties(page)).toContainText("Child of Uses the system");
  });

  test("collapsing a system shows its summary arrow again", async ({ page }) => {
    await openContainers(page);
    // No trace renders on the scoped view (archie #59, ADR 0016).
    await expect(subdued(page, "arrow-1")).toHaveCount(0);
    await expect(arrow(page, "arrow-2")).toBeVisible();
    // Going back up to the context: the summary points to System A as authored
    // and the internal detail is hidden with its view.
    await crumb(page).getByRole("button", { name: "System Context", exact: true }).click();
    await expect(heading(page, "System context")).toBeVisible();
    await expect(arrow(page, "arrow-1")).toBeVisible();
    await expect(arrow(page, "arrow-1")).not.toHaveAttribute("data-subdued");
    await expect(arrow(page, "arrow-2")).toHaveCount(0);
    await expect(arrow(page, "arrow-3")).toHaveCount(0);
    await expect(subdued(page, "arrow-2")).toHaveCount(0);
  });

  test("expanding a saved system reveals its child arrow and preserved parent grouping", async ({
    page,
  }) => {
    // The saved fixture already carries the collapsed container view with the
    // grouping; expanding it again shows the authored detail under the parent.
    await openContainers(page);
    await expect(arrow(page, "arrow-2")).toBeVisible();
    await expect(arrow(page, "arrow-2")).toHaveAttribute(
      "aria-label",
      "Person A to Application A, Sends a request",
    );
    await selectArrow(page, "arrow-2");
    await expect(properties(page)).toContainText("Child of Uses the system");
  });

  test("deleting a parent arrow keeps its child connection and clears the grouping", async ({
    page,
  }) => {
    // The inherited summary renders with no trace at all (archie #59, ADR
    // 0016), so it is selected and deleted where it IS placed — the System
    // context view — through the arrow's right-click menu (archie #74).
    await selectArrow(page, "arrow-1");
    await expect(heading(page, "Uses the system")).toBeVisible();
    await deleteArrowFromMenu(page, "arrow-1");
    await confirmDeleteArrow(page, "Uses the system");
    // The summary leaves every drawing; the children survive with their
    // endpoints and lose only the grouping pointer.
    await expect(arrow(page, "arrow-1")).toHaveCount(0);
    await openContainers(page);
    await expect(subdued(page, "arrow-1")).toHaveCount(0);
    await expect(arrow(page, "arrow-2")).toBeVisible();
    await selectArrow(page, "arrow-2");
    await expect(properties(page)).toContainText("Person A to Application A, Sends a request");
    await expect(properties(page)).not.toContainText("Child of");
    await expect(arrow(page, "arrow-3")).toBeVisible();
    await selectArrow(page, "arrow-3");
    await expect(properties(page)).not.toContainText("Child of");
  });

  test("undo restores the parent and its original grouping", async ({ page }) => {
    // The inherited summary renders with no trace at all (archie #59, ADR
    // 0016), so it is selected and deleted where it IS placed — the System
    // context view — through the arrow's right-click menu (archie #74).
    await selectArrow(page, "arrow-1");
    await expect(heading(page, "Uses the system")).toBeVisible();
    await deleteArrowFromMenu(page, "arrow-1");
    await confirmDeleteArrow(page, "Uses the system");
    await expect(arrow(page, "arrow-1")).toHaveCount(0);
    // Undo is the recovery route: the summary returns with both children
    // grouped under it exactly as authored.
    await openEditMenu(page);
    await menuItem(page, "Undo Delete Uses the system").click();
    await expect(arrow(page, "arrow-1")).toHaveCount(0);
    await openContainers(page);
    await selectArrow(page, "arrow-2");
    await expect(properties(page)).toContainText("Child of Uses the system");
    await selectArrow(page, "arrow-3");
    await expect(properties(page)).toContainText("Child of Uses the system");
  });

  test("detail a cross-boundary relationship on the container diagram", async ({ page }) => {
    await openContainers(page);
    // A connection from Application A ending on the neighbouring system ghost
    // outside System A's boundary: valid endpoint. The recreated arrow is a
    // fresh relationship — the grouping pointer belongs to the fixture's
    // authored children only (archie #59, ADR 0016).
    await connectFrom(page, "application-a");
    await ghost(page, "system-b").click();
    await expect(
      live(page).filter({ hasText: "Arrow added from Application A to System B" }),
    ).toBeVisible();
    // The committed arrow takes the free "arrow" identifier (the fixture's are
    // arrow-1..3, so the bare prefix is unclaimed).
    await expect(arrow(page, "arrow")).toBeVisible();
    await expect(properties(page)).toContainText("Application A to System B");
    await expect(properties(page)).not.toContainText("Child of");
    // The endpoint ghost renders outside the scope boundary.
    const boundary = await page
      .locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-rect")
      .boundingBox();
    const target = await ghost(page, "system-b").boundingBox();
    expect(boundary && target).toBeTruthy();
    const disjoint =
      target!.x + target!.width <= boundary!.x ||
      boundary!.x + boundary!.width <= target!.x ||
      target!.y + target!.height <= boundary!.y ||
      boundary!.y + boundary!.height <= target!.y;
    expect(disjoint).toBe(true);
  });

  test("connect a component to a container outside its boundary", async ({ page }) => {
    await openContainers(page);
    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();
    await addComponent(page, 440, 200);
    // The component details the parent chain out to Application C, which sits
    // outside its owning container's boundary as a ghost.
    await connectFrom(page, "component-a");
    await ghost(page, "application-c").click();
    await expect(
      live(page).filter({ hasText: "Arrow added from Component A to Application C" }),
    ).toBeVisible();
    const boundary = await page
      .locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-rect")
      .boundingBox();
    const target = await ghost(page, "application-c").boundingBox();
    expect(boundary && target).toBeTruthy();
    const disjoint =
      target!.x + target!.width <= boundary!.x ||
      boundary!.x + boundary!.width <= target!.x ||
      target!.y + target!.height <= boundary!.y ||
      boundary!.y + boundary!.height <= target!.y;
    expect(disjoint).toBe(true);
  });

  test("the arrow From/To lists include parent shapes on a child diagram", async ({ page }) => {
    await openContainers(page);
    // A cross-boundary arrow ends on the neighbouring system ghost outside the
    // boundary; editing it opens the Properties form whose From/To selects must
    // offer the parent shapes as candidates (bug #75).
    await connectFrom(page, "application-a");
    await ghost(page, "system-b").click();
    await expect(
      live(page).filter({ hasText: "Arrow added from Application A to System B" }),
    ).toBeVisible();
    await selectArrow(page, "arrow");
    const form = page.locator("form");
    await expect(form).toHaveCount(1);
    // Both selects list the placed cards AND the parent-context ghosts.
    const from = form.getByRole("combobox").nth(0);
    const to = form.getByRole("combobox").nth(1);
    await expect(from.locator('option[value="application-a"]')).toHaveCount(1);
    await expect(from.locator('option[value="system-b"]')).toHaveCount(1);
    await expect(to.locator('option[value="system-b"]')).toHaveCount(1);
    // The ghost option is marked as parent context.
    await expect(from.locator('option[value="system-b"]')).toContainText("parent context");
    // Choosing a parent shape as the target commits end to end.
    await to.selectOption("system-b");
    await expect(arrow(page, "arrow")).toHaveAttribute("aria-label", "Application A to System B");
  });
});
