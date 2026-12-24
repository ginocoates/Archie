import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Rendered hierarchy coverage for docs/specs/archie-v1.md and features/c4-hierarchy.feature.
//
// The fixture (tests/acceptance/hierarchy-systems.yaml) is a complete
// two-level hierarchy: System context (Person A, focal System A, legacy System
// B without a view, "Uses the system") → System A containers (Application A,
// Data Store A) → Application A components (Component A, Component B, "Uses
// the interface") → the (empty) Component A/B code views. Readback is the DOM
// itself: role-based locators and data attributes only, no wire recording.
//
// Every test starts from the freshly seeded System context (the hosted fixture
// is a stateless seed and each test gets a fresh browser context, so edits
// never leak between tests). The M2 focus contract ("selecting a drawing
// focuses its heading") is pinned here on the double-click drill path; the
// navigator-dialog path is pinned by editor-menus-and-focus.spec.ts.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const crumb = (page: Page): Locator => page.locator('nav[aria-label="Breadcrumb"]');
// The docked navigator window (wide mode): the aside carries the aria-label and
// stacks the NavigatorPanel plus the Properties aside below it.
const dock = (page: Page): Locator =>
  page.locator('aside.panel-right[aria-label="Model navigator"]');
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const properties = (page: Page): Locator => page.locator("aside.properties");
const menu = (page: Page): Locator => page.locator('[role="menu"]');
// The scoped boundary label only — parent ghosts render a second, read-only
// boundary whose label also carries .scope-boundary-label, so a bare
// .scope-boundary-label locator would match both and trip strict mode.
const scopeLabel = (page: Page): Locator =>
  page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-label");
const parentScopeLabel = (page: Page): Locator =>
  page.locator(".parent-scope-boundary .scope-boundary-label");
const halo = (page: Page): Locator => page.locator("rect.connect-source");
// The scoped boundary rect only. A scoped view whose parent is itself scoped
// renders a second, read-only parent boundary that also carries a
// .scope-boundary-rect, so exclude .parent-scope-boundary to stay strict-safe.
const scopeBoundaryRect = (page: Page): Locator =>
  page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-rect");

// Display names for the announcement strings (the canvas locators key on ids).
const NAMES: Record<string, string> = {
  "person-a": "Person A",
  "system-a": "System A",
  "system-b": "System B",
  "application-a": "Application A",
  "data-store-a": "Data Store A",
  "component-a": "Component A",
  "component-b": "Component B",
};

const menuItem = (page: Page, name: string): Locator =>
  menu(page).getByRole("menuitem", { name, exact: true });
const menuCheck = (page: Page, name: string): Locator =>
  menu(page).getByRole("menuitemcheckbox", { name, exact: true });
async function openEditMenu(page: Page) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
}
async function openViewMenu(page: Page) {
  await page.getByRole("button", { name: "View", exact: true }).click();
}

/** Open a diagram from the navigator dock and wait for its canvas title. */
async function openDiagram(page: Page, title: string) {
  await dock(page).getByRole("button", { name: title, exact: true }).click();
  await expect(heading(page, title)).toBeVisible();
}

/**
 * Commit an arrow with the two-stage palette tool: arm, click the source
 * shape, click the target shape. The commit is immediate — no form (M3).
 * An ordinary (non-moving) click is never swallowed by the drag machinery, so
 * both stages resolve through pick() → armAsSource / chooseTarget.
 */
async function commitArrow(page: Page, source: string, target: string) {
  await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
  await expect(live(page).filter({ hasText: "Arrow tool armed" })).toBeVisible();
  await card(page, source).click();
  await expect(live(page).filter({ hasText: `${NAMES[source]} is the source` })).toBeVisible();
  await card(page, target).click();
  await expect(
    live(page).filter({ hasText: `Arrow added from ${NAMES[source]} to ${NAMES[target]}` }),
  ).toBeVisible();
}

/** Measure a locator's on-screen box (width/height) for geometry assertions. */
const rect = async (locator: Locator): Promise<{ w: number; h: number }> =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { w: r.width, h: r.height };
  });

/**
 * A drag start point Drawing will accept for a move: probe the card's own
 * rect.card box and keep the first point where elementFromPoint resolves to a
 * painted body shape belonging to this card. The name <text> is excluded —
 * Drawing's beginDrag treats a press on the text as inert for move (onBody).
 */
const paintedBodyHit = async (page: Page, id: string): Promise<{ x: number; y: number }> => {
  const box = await page.locator(`[data-element="${id}"] rect.card`).boundingBox();
  if (!box) throw new Error(`card ${id} has no bounding box`);
  for (const probe of [
    { fx: 0.5, fy: 0.8 },
    { fx: 0.2, fy: 0.5 },
    { fx: 0.5, fy: 0.65 },
    { fx: 0.8, fy: 0.5 },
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
        return painted && !!el.closest(`[data-element="${id}"]`);
      },
      { x, y, id },
    );
    if (ok) return { x, y };
  }
  throw new Error(`no painted body hit found for ${id}`);
};

test.describe("hierarchy containers", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
  });

  test("double-click drills every level of the fixture and focus follows the drill (M2)", async ({
    page,
  }) => {
    // The fixture's context diagram is the top of the hierarchy.
    await expect(card(page, "person-a")).toBeVisible();
    await expect(arrow(page, "uses-the-system")).toBeVisible();

    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await expect(page.locator(".canvas-title")).toBeFocused();

    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();
    await expect(page.locator(".canvas-title")).toBeFocused();

    await card(page, "component-a").dblclick();
    await expect(heading(page, "Component A code")).toBeVisible();
    await expect(page.locator(".canvas-title")).toBeFocused();
  });

  test("the canvas title is the diagram heading and the wide strip is breadcrumb-only (criteria 19/20)", async ({
    page,
  }) => {
    // The diagram title renders as the canvas-title heading, not in the strip.
    await expect(page.locator(".canvas-title")).toHaveText("System context");
    await expect(page.locator(".diagram-heading h2")).toHaveCount(0);
    // The Navigator toggle is narrow-only; the wide dock is toggled from View.
    await expect(page.getByRole("button", { name: "Navigator", exact: true })).toHaveCount(0);
    // The standalone navigator window title is gone (the dock header is the
    // single "Model navigator" title, asserted in its own test).
    await expect(heading(page, "Navigator")).toHaveCount(0);
    // Context is the root: the breadcrumb shows only the current diagram.
    await expect(crumb(page)).toContainText("System Context");
    await expect(crumb(page).getByRole("button")).toHaveCount(0);

    // Drilling adds an ancestor crumb button and moves the canvas title.
    await card(page, "system-a").dblclick();
    await expect(page.locator(".canvas-title")).toHaveText("System A containers");
    await expect(
      crumb(page).getByRole("button", { name: "System Context", exact: true }),
    ).toBeVisible();
  });

  for (const width of [1440, 700]) {
    test(`canvas title has an inset at ${width}px without shrinking the canvas`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 850 });
      const title = page.locator(".canvas-title");
      const canvas = page.getByLabel("Drawing canvas", { exact: true });
      await expect(async () => {
        const frame = await canvas.boundingBox();
        const label = await title.boundingBox();
        expect(frame && label).toBeTruthy();
        expect(label!.x - frame!.x).toBeGreaterThan(0);
        expect(frame!.height).toBeGreaterThan(400);
        expect(await canvas.locator("[data-diagram-title-block]").count()).toBe(1);
      }).toPass({ timeout: 5000 });
    });
  }

  test("the menu bar carries File, Edit and View with guarded Undo/Redo (criterion 21)", async ({
    page,
  }) => {
    // Bug #73: the web port exposes files, so the File menu renders here too
    // (New Model, Open…, Save, Save As…; no Open Recent without a library).
    await expect(page.getByRole("button", { name: "File", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "View", exact: true })).toBeVisible();

    // A fresh fixture has recorded nothing: Undo and Redo are guarded, and a
    // guarded item is a no-op (it never closes the menu or navigates).
    await openEditMenu(page);
    await expect(menuItem(page, "Undo")).toHaveAttribute("aria-disabled", "true");
    await expect(menuItem(page, "Redo")).toHaveAttribute("aria-disabled", "true");
    // A guarded item stays clickable at the DOM level (it is aria-disabled,
    // not natively disabled) and the menu's own guard makes it a no-op; force
    // skips Playwright's enabled wait so the no-op can be observed.
    await menuItem(page, "Undo").click({ force: true });
    await expect(menu(page)).toBeVisible();
    await expect(heading(page, "System context")).toBeVisible();
    await page.keyboard.press("Escape");

    // After a real edit the Undo item carries the action label and works.
    await palette(page).getByRole("button", { name: "Software system", exact: true }).click();
    await expect(card(page, "system")).toBeVisible();
    await openEditMenu(page);
    await menuItem(page, "Undo Add Software System").click();
    await expect(card(page, "system")).toHaveCount(0);
  });

  test("click-to-add lands a real card immediately with defaults, an auto child diagram, and one undoable changeset", async ({
    page,
  }) => {
    // One click: a real card right away — no dialog, no ghost, default name.
    await palette(page).getByRole("button", { name: "Software system", exact: true }).click();
    const added = card(page, "system");
    await expect(added).toBeVisible();
    await expect(added).toContainText("Software System");
    await expect(added).toHaveAttribute("aria-pressed", "true");
    await expect(live(page).filter({ hasText: "Selected Software System" })).toBeVisible();

    // Click-to-place remains modal-free and shows the untouched inspector.
    await expect(page.getByLabel("Responsibility")).toHaveValue("");
    await expect(added.locator("title")).toHaveText(
      "Software System, External System · F2 to rename",
    );

    // The new system is external; the fixture's in-scope system is preserved.
    await expect(properties(page)).toContainText("External System");
    await card(page, "system-a").press("Enter");
    await expect(properties(page)).toContainText("System");

    // The expandable add created its scoped child diagram as ONE undoable
    // changeset: the navigator lists it under the new element's branch, which
    // starts collapsed (the add does not navigate).
    const branch = dock(page).getByRole("button", { name: "Expand Software System", exact: true });
    await expect(branch).toHaveAttribute("aria-expanded", "false");
    await branch.click();
    await expect(
      dock(page).getByRole("button", { name: "Software System containers", exact: true }),
    ).toBeVisible();

    // Undo removes the element AND its diagram together.
    await openEditMenu(page);
    await menuItem(page, "Undo Add Software System").click();
    await expect(card(page, "system")).toHaveCount(0);
    await expect(branch).toHaveCount(0);
  });

  test("undo from inside an auto-created view returns to the system context with the guard announcement", async ({
    page,
  }) => {
    await palette(page).getByRole("button", { name: "Software system", exact: true }).click();
    await card(page, "system").dblclick();
    await expect(heading(page, "Software System containers")).toBeVisible();

    // Undoing the add deletes the view the editor is standing in: the guard
    // sync returns to the context and explains, rather than stranding on a
    // dangling diagram.
    await openEditMenu(page);
    await menuItem(page, "Undo Add Software System").click();
    await expect(heading(page, "System context")).toBeVisible();
    await expect(
      live(page).filter({ hasText: "That diagram was closed. Returned to the system context." }),
    ).toBeVisible();
    await expect(card(page, "system")).toHaveCount(0);
  });

  test("the context diagram shows no ghosts, no drill/expand badges and no boundaries", async ({
    page,
  }) => {
    // The context is the root scope: nothing is a parent ghost here.
    await expect(page.locator("[data-ghost]")).toHaveCount(0);
    // No Expand/Open affordances anywhere (R5: double-click is navigation).
    await expect(page.locator("[data-drill]")).toHaveCount(0);
    await expect(page.locator("[data-expand]")).toHaveCount(0);
    // The old ghost-rect draft preview is gone.
    await expect(page.locator("rect.draft-preview")).toHaveCount(0);
    // The corner hint only appears on an empty context; this one has cards.
    await expect(page.locator(".empty-hint")).toHaveCount(0);
    await expect(page.locator(".scope-boundary")).toHaveCount(0);
  });

  test("scoped views render one level of read-only parent ghosts plus scope and parent boundary labels (R5 D5)", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    // Only the architect has a relationship to System A in the context.
    await expect(ghost(page, "person-a")).toBeVisible();
    await expect(ghost(page, "system-b")).toHaveCount(0);
    await expect(ghost(page, "system-a")).toHaveCount(0);
    await expect(scopeLabel(page)).toHaveText("System A");
    // The context is unscoped, so there is no parent boundary at this level.
    await expect(page.locator(".parent-scope-boundary")).toHaveCount(0);

    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();
    await expect(ghost(page, "data-store-a")).toHaveCount(0);
    await expect(scopeLabel(page)).toHaveText("Application A");
    await expect(parentScopeLabel(page)).toHaveText("System A");

    await card(page, "component-a").dblclick();
    await expect(heading(page, "Component A code")).toBeVisible();
    await expect(ghost(page, "component-b")).toBeVisible();
    await expect(scopeLabel(page)).toHaveText("Component A");
    await expect(parentScopeLabel(page)).toHaveText("Application A");
  });

  test("parent shapes select read-only and can start or receive arrows", async ({ page }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();

    const parent = ghost(page, "person-a");
    const local = card(page, "application-a");
    const tool = palette(page).getByRole("button", { name: "Arrow", exact: true });

    await local.click();
    await expect(local).toHaveAttribute("aria-pressed", "true");
    await parent.click();
    await expect(parent).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("button", { name: "Person A, parent diagram shape" }),
    ).toBeFocused();
    await expect(local).toHaveAttribute("aria-pressed", "false");
    await expect(properties(page)).toContainText("Parent diagram shape");
    await expect(properties(page).getByLabel("Name", { exact: true })).toHaveCount(0);
    await parent.press("Delete");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await parent.dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();

    await tool.click();
    await expect(live(page).filter({ hasText: "Person A is the source" })).toBeVisible();
    await local.click();
    const added = page.locator('g[data-arrow][aria-label="Person A to Application A"]');
    await expect(added).toHaveCount(1);
    await expect(tool).toHaveAttribute("aria-pressed", "false");

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Undo / }).click();
    await expect(added).toHaveCount(0);

    await parent.press("Enter");
    await expect(parent).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Alt");
    await expect(live(page).filter({ hasText: "Person A is the source" })).toBeVisible();
    await local.click();
    await expect(added).toHaveCount(1);
    await expect(tool).toHaveAttribute("aria-pressed", "false");

    await local.click();
    await tool.click();
    await expect(live(page).filter({ hasText: "Application A is the source" })).toBeVisible();
    await parent.click();
    await expect(
      live(page).filter({ hasText: "Arrow added from Application A to Person A" }),
    ).toBeVisible();
  });

  test("an empty scoped view shows a labelled boundary and kind-aware hint, and the first container lands inside (R5 D6, criterion 3)", async ({
    page,
  }) => {
    // The code views ship empty in #8: the boundary + hint read as "this scope
    // awaits its first part", and the scope element is not a card.
    await card(page, "system-a").dblclick();
    await card(page, "application-a").dblclick();
    await card(page, "component-a").dblclick();
    await expect(heading(page, "Component A code")).toBeVisible();
    await expect(scopeLabel(page)).toHaveText("Component A");
    await expect(
      page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-rect"),
    ).toBeVisible();
    await expect(page.locator("text.empty-hint-svg")).toBeVisible();
    await expect(card(page, "component-a")).toHaveCount(0);
    await expect(card(page, "component-b")).toHaveCount(0);

    // A freshly added system's auto-created container view is empty too: the
    // hint names the kind, and the first container lands inside it.
    await openDiagram(page, "System context");
    await palette(page).getByRole("button", { name: "Software system", exact: true }).click();
    await card(page, "system").dblclick();
    await expect(heading(page, "Software System containers")).toBeVisible();
    await expect(scopeLabel(page)).toHaveText("Software System");
    await expect(page.locator("text.empty-hint-svg")).toHaveText("Add a container");
    await palette(page).getByRole("button", { name: "Container", exact: true }).click();
    await expect(card(page, "container")).toBeVisible();
    await expect(page.locator("text.empty-hint-svg")).toHaveCount(0);
    // The navigator lists the new container under its owner's entry.
    await expect(dock(page).getByRole("button", { name: "Container", exact: true })).toBeVisible();
  });

  test("double-click is pure navigation: drills record nothing and non-expandable cards are inert (R5 D11)", async ({
    page,
  }) => {
    // Drill all the way down; drilling is navigation, not an edit.
    await card(page, "system-a").dblclick();
    await card(page, "application-a").dblclick();
    await card(page, "component-a").dblclick();
    await expect(heading(page, "Component A code")).toBeVisible();
    // A fresh fixture has recorded nothing: Undo stays guarded everywhere.
    await openEditMenu(page);
    await expect(menuItem(page, "Undo")).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");

    // Non-expandable cards never respond to double-click (they only select).
    await openDiagram(page, "System context");
    await card(page, "person-a").dblclick();
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "person-a")).toHaveAttribute("aria-pressed", "true");
  });

  test("a legacy expandable element creates its view on double-click and keeps it (R5 D3)", async ({
    page,
  }) => {
    // System B is legacy: no child diagram yet, so double-click creates it.
    await card(page, "system-b").dblclick();
    await expect(live(page).filter({ hasText: "Expanded System B." })).toBeVisible();
    await expect(heading(page, "System B containers")).toBeVisible();
    await expect(scopeLabel(page)).toHaveText("System B");
    await expect(ghost(page, "person-a")).toHaveCount(0);
    await expect(ghost(page, "system-a")).toHaveCount(0);

    // The created view persists: going up and back in drills (not re-creates).
    await crumb(page).getByRole("button", { name: "System Context", exact: true }).click();
    await expect(heading(page, "System context")).toBeVisible();
    await card(page, "system-b").dblclick();
    await expect(heading(page, "System B containers")).toBeVisible();
    await expect(scopeLabel(page)).toHaveText("System B");
  });

  test("go-up closes the scoped view via breadcrumb and navigator, and the view persists (R5 D10)", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await expect(
      dock(page).getByRole("button", { name: "System A containers", exact: true }),
    ).toHaveAttribute("aria-current", "page");

    // The breadcrumb's ancestor button closes the scoped view.
    await crumb(page).getByRole("button", { name: "System Context", exact: true }).click();
    await expect(heading(page, "System context")).toBeVisible();

    // Re-opening from the navigator lands on the same, persisted view.
    await openDiagram(page, "System A containers");
    await expect(card(page, "application-a")).toBeVisible();
    await expect(card(page, "data-store-a")).toBeVisible();
  });

  test("code views are reachable keyboard-only through the navigator branches", async ({
    page,
  }) => {
    // Expand the branch chain entirely by keyboard: focus a row, press Right.
    const systemBranch = dock(page).getByRole("button", { name: "System A", exact: true });
    await systemBranch.focus();
    await expect(
      dock(page).getByRole("button", { name: "Expand System A", exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("ArrowRight");
    await expect(
      dock(page).getByRole("button", { name: "Collapse System A", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");

    // Activate the containers entry, then expand the next branch.
    const containersEntry = dock(page).getByRole("button", {
      name: "System A containers",
      exact: true,
    });
    await containersEntry.focus();
    await page.keyboard.press("Enter");
    await expect(heading(page, "System A containers")).toBeVisible();

    const appBranch = dock(page).getByRole("button", { name: "Application A", exact: true });
    await appBranch.press("ArrowRight");
    await expect(
      dock(page).getByRole("button", { name: "Collapse Application A", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");

    const componentsEntry = dock(page).getByRole("button", {
      name: "Application A components",
      exact: true,
    });
    await componentsEntry.focus();
    await page.keyboard.press("Enter");
    await expect(heading(page, "Application A components")).toBeVisible();

    // The code view is the floor: expand Component A's branch, activate its
    // code entry — no canvas double-click involved.
    const codeBranch = dock(page).getByRole("button", { name: "Component A", exact: true });
    await codeBranch.focus();
    await expect(
      dock(page).getByRole("button", { name: "Expand Component A", exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("ArrowRight");
    await expect(
      dock(page).getByRole("button", { name: "Collapse Component A", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");
    const codeEntry = dock(page).getByRole("button", { name: "Component A code", exact: true });
    await codeEntry.focus();
    await page.keyboard.press("Enter");
    await expect(heading(page, "Component A code")).toBeVisible();
  });

  test("selection end-state: drilling clears the selection and going up re-selects the drilled element", async ({
    page,
  }) => {
    await card(page, "system-a").click();
    await expect(card(page, "system-a")).toHaveAttribute("aria-pressed", "true");
    // Properties is live on selection (#69): the editable form opens straight
    // away for a placed element.
    await expect(properties(page).getByLabel("Name", { exact: true })).toHaveValue("System A");

    // Drilling down opens an uncached diagram with no arrival highlight.
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await expect(properties(page).locator(".properties-empty")).toHaveText("Nothing selected");

    // Going up restores the outgoing diagram's cached selection. The restore
    // routes through select() (not pick()), so the panel stays read-only —
    // live-on-selection (#69) applies to canvas clicks, not cache restores.
    await crumb(page).getByRole("button", { name: "System Context", exact: true }).click();
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "system-a")).toHaveAttribute("aria-pressed", "true");
    await expect(properties(page).getByRole("heading", { name: "System A" })).toBeVisible();
  });

  test("Properties lives in the navigator dock and hides with the dock and under Focus mode (N7)", async ({
    page,
  }) => {
    await expect(dock(page)).toBeVisible();
    await expect(dock(page).getByText("Model navigator", { exact: true })).toBeVisible();
    await expect(properties(page)).toBeVisible();
    await expect(properties(page).getByRole("heading", { name: "Properties" })).toBeVisible();
    await expect(properties(page).locator(".properties-empty")).toHaveText("Nothing selected");

    // Select an element so the selection can survive a dock round-trip.
    await card(page, "system-a").click();
    // Properties is live on selection (#69): the editable form opens straight
    // away for a placed element.
    await expect(properties(page).getByLabel("Name", { exact: true })).toHaveValue("System A");

    // Closing the dock hides Properties with it.
    await page.getByRole("button", { name: "Hide model navigator" }).click();
    await expect(dock(page)).toBeHidden();
    await expect(properties(page)).toBeHidden();

    // The View menu brings the dock (and the selection) back. Menu checkboxes
    // keep the menu open (ViewMenu toggles without closing), so the Focus-mode
    // assertions below continue in the same open menu.
    await openViewMenu(page);
    await menuCheck(page, "Model navigator").click();
    await expect(dock(page)).toBeVisible();
    await expect(properties(page).getByLabel("Name", { exact: true })).toHaveValue("System A");

    // Focus mode hides both docks; leaving it restores them.
    await menuCheck(page, "Focus mode").click();
    await expect(dock(page)).toBeHidden();
    await expect(palette(page)).toBeHidden();
    await expect(properties(page)).toBeHidden();
    await menuCheck(page, "Focus mode").click();
    await expect(dock(page)).toBeVisible();
    await expect(palette(page)).toBeVisible();
    await expect(properties(page).getByLabel("Name", { exact: true })).toHaveValue("System A");
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();
  });

  test("code views offer the code construct palette, never the architecture kinds (R7-a)", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await card(page, "application-a").dblclick();
    await card(page, "component-a").dblclick();
    await expect(heading(page, "Component A code")).toBeVisible();

    // The code view ships empty in #8 and gains its code construct palette in
    // #10: the five construct kinds are on offer, the architecture kinds are
    // not — a code view draws classes, interfaces, functions, types and
    // tables, never people, systems, containers or components.
    for (const name of ["Interface", "Class", "Function", "Type", "Table"]) {
      await expect(palette(page).getByRole("button", { name, exact: true })).toBeVisible();
    }
    for (const name of ["Person", "Software system", "Container", "Database", "Component"]) {
      await expect(palette(page).getByRole("button", { name, exact: true })).toHaveCount(0);
    }
    await expect(palette(page).getByRole("button", { name: "Arrow", exact: true })).toBeVisible();
  });

  test("arrows commit immediately on every diagram kind with no form anywhere (M3, criterion 18)", async ({
    page,
  }) => {
    // No "Add arrow" button exists in the chrome at all.
    await expect(page.getByRole("button", { name: "Add arrow" })).toHaveCount(0);

    // Context kind: the palette two-stage tool commits on the target click,
    // blank until edited via Properties — the description is the bare pair.
    await commitArrow(page, "person-a", "system-b");
    await expect(arrow(page, "arrow")).toBeVisible();
    await expect(arrow(page, "arrow")).toHaveAttribute("aria-label", "Person A to System B");

    // Option-click arms the tool with no source (bug #72): the first box
    // clicked becomes the source, the next the target.
    await card(page, "system-a")
      .locator("rect")
      .first()
      .click({ position: { x: 190, y: 18 }, modifiers: ["Alt"] });
    await expect(
      live(page).filter({ hasText: "Arrow tool armed. Click a placed shape to set the source" }),
    ).toBeVisible();
    await card(page, "system-a").click();
    await expect(halo(page)).toBeVisible();
    await card(page, "person-a").click();
    await expect(
      live(page).filter({ hasText: "Arrow added from System A to Person A" }),
    ).toBeVisible();
    await expect(arrow(page, "arrow-2")).toBeVisible();

    // Container kind. The committed blank arrow is stroke-only here (the
    // inline label affordance is context-only), so it is asserted by its
    // deterministic id and description rather than a fragile visibility check.
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await commitArrow(page, "application-a", "data-store-a");
    await expect(arrow(page, "arrow-3")).toHaveAttribute(
      "aria-label",
      "Application A to Data Store A",
    );

    // Component kind: the fixture's labelled arrow renders its label.
    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();
    await expect(page.locator('[data-arrow-label="component-interface"]')).toContainText(
      "Uses the interface",
    );
    await commitArrow(page, "component-b", "component-a");
    await expect(arrow(page, "arrow-4")).toHaveAttribute(
      "aria-label",
      "Component B to Component A",
    );

    // In the empty code view there is no local target. A parent shape can
    // still be picked while Arrow is armed, and Escape disarms it.
    await card(page, "component-a").dblclick();
    await expect(heading(page, "Component A code")).toBeVisible();
    await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
    await expect(live(page).filter({ hasText: "Arrow tool armed" })).toBeVisible();
    await expect(palette(page).getByRole("button", { name: "Arrow", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await ghost(page, "component-b").click({ force: true });
    await expect(heading(page, "Component A code")).toBeVisible();
    await expect(palette(page).getByRole("button", { name: "Arrow", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.keyboard.press("Escape");
    await expect(live(page).filter({ hasText: "Arrow tool disarmed" })).toBeVisible();
  });

  test("a blank arrow's label and protocol fill later via Properties (R7-c, criteria 8/9)", async ({
    page,
  }) => {
    await commitArrow(page, "person-a", "system-b");
    // The committed arrow is selected; Properties shows the bare description
    // and the deterministic identifier.
    await expect(arrow(page, "arrow")).toHaveAttribute("aria-label", "Person A to System B");
    await expect(properties(page)).toContainText("Person A to System B");
    await expect(properties(page)).toContainText("arrow");

    const form = page.locator("form");
    await expect(form).toHaveCount(1);
    await expect(form.getByLabel("Label", { exact: true })).toHaveValue("");
    await expect(form.getByLabel("Protocol", { exact: true })).toHaveValue("");
    await expect(form.getByLabel("Identifier", { exact: true })).toHaveCount(0);
    await expect(form.getByRole("combobox").nth(0)).toHaveValue("person-a");
    await expect(form.getByRole("combobox").nth(1)).toHaveValue("system-b");

    const label = form.getByLabel("Label", { exact: true });
    await label.fill("Talks to");
    await label.press("Enter");
    await expect(arrow(page, "arrow")).toHaveAttribute(
      "aria-label",
      "Person A to System B, Talks to",
    );
    await form.getByLabel("Protocol", { exact: true }).fill("HTTPS");
    await expect(form.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
    await form.getByLabel("Protocol", { exact: true }).press("Enter");

    // The rendered arrow carries label and protocol (the protocol renders as a
    // second label line, so the label text holds both); Properties agrees.
    await expect(arrow(page, "arrow")).toHaveAttribute(
      "aria-label",
      "Person A to System B, Talks to, protocol HTTPS",
    );
    await expect(page.locator('[data-arrow-label="arrow"] text.arrow-label')).toContainText(
      "Talks to",
    );
    await expect(page.locator('[data-arrow-label="arrow"] text.arrow-label')).toContainText(
      "HTTPS",
    );
    await expect(properties(page).getByRole("heading", { name: "Talks to" })).toBeVisible();
  });

  test("an invalid arrow target explains and preserves the armed state", async ({ page }) => {
    await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
    await expect(live(page).filter({ hasText: "Arrow tool armed" })).toBeVisible();
    await card(page, "person-a").click();
    await expect(live(page).filter({ hasText: "Person A is the source" })).toBeVisible();

    // Clicking the source itself is rejected with an explanation; armed stays.
    await card(page, "person-a").click();
    await expect(
      live(page).filter({ hasText: "An arrow cannot start and end on Person A." }),
    ).toBeVisible();
    await expect(palette(page).getByRole("button", { name: "Arrow", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // A valid different placed target still commits.
    await card(page, "system-b").click();
    await expect(
      live(page).filter({ hasText: "Arrow added from Person A to System B" }),
    ).toBeVisible();
    await expect(arrow(page, "arrow")).toBeVisible();
  });

  test("the navigator tree shows one title, marks the current view, and omits branches for diagram-less elements", async ({
    page,
  }) => {
    // The dock header is the single "Model navigator" title.
    await expect(page.getByText("Model navigator", { exact: true })).toHaveCount(1);
    // The current diagram's entry is marked.
    await expect(
      dock(page).getByRole("button", { name: "System context", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    // System A owns a (collapsed) branch; System B is legacy with no diagram,
    // so it is an inspectable leaf and owns no branch.
    await expect(
      dock(page).getByRole("button", { name: "Expand System A", exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
    const leaf = dock(page).getByRole("button", { name: "System B", exact: true });
    await expect(leaf).toBeVisible();
    await expect(leaf).not.toHaveAttribute("aria-expanded");
  });

  test("adding the first shape to an empty container diagram keeps the boundary at its empty footprint", async ({
    page,
  }) => {
    // System B is legacy with no diagram: double-click creates its (empty)
    // containers view, which renders the default-geometry boundary.
    await card(page, "system-b").dblclick();
    await expect(live(page).filter({ hasText: "Expanded System B." })).toBeVisible();
    await expect(heading(page, "System B containers")).toBeVisible();
    await expect(scopeBoundaryRect(page)).toBeVisible();
    const before = await rect(scopeBoundaryRect(page));

    // Click-to-add lands the first container immediately (no form, default name).
    await palette(page).getByRole("button", { name: "Container", exact: true }).click();
    await expect(live(page).filter({ hasText: "Selected Container" })).toBeVisible();
    await expect(card(page, "container")).toBeVisible();

    // The boundary did NOT collapse to a tight box around the new shape: it
    // keeps the empty boundary's footprint and grows from there.
    const after = await rect(scopeBoundaryRect(page));
    expect(after.w).toBeGreaterThanOrEqual(before.w * 0.8);
    expect(after.h).toBeGreaterThanOrEqual(before.h * 0.8);
  });

  test("releasing a drag moves the card on the container diagram", async ({ page }) => {
    // System A's containers view is pre-populated with known ids.
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await expect(card(page, "application-a")).toBeVisible();

    // moveEnabled is no longer gated to context diagrams, so the drag gesture
    // is live here. Start from a painted body point (not the name text), drag,
    // and wait for the async model commit to re-render.
    const hit = await paintedBodyHit(page, "application-a");
    const before = await card(page, "application-a").boundingBox();
    expect(before, "Application A has a visible card before the drag").not.toBeNull();
    await page.mouse.move(hit.x, hit.y);
    await page.mouse.down();
    await page.mouse.move(hit.x + 130, hit.y + 80, { steps: 12 });
    await page.mouse.up();

    await expect
      .poll(
        async () => {
          const after = await card(page, "application-a").boundingBox();
          return after && before ? Math.hypot(after.x - before.x, after.y - before.y) : 0;
        },
        { timeout: 5000, message: "the drag actually moved Application A" },
      )
      .toBeGreaterThan(20);
  });
});
