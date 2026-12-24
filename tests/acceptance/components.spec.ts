import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #9 (component authoring and interface connections) — rendered web
// acceptance suite.
//
// The fixture (tests/acceptance/component-systems.yaml) is a two-system
// hierarchy: System context (focal System A, System B) → System A containers
// (Application A with NO components, Data Store A) → Application A components
// (empty — the tests author components there live); System B → containers
// (Application B) → Application B components (Component C, Component D and
// their protocol-only Interface B relationship, pre-authored). Readback is the
// DOM itself: role-based locators and data attributes only, no wire recording.
//
// Every test starts from the freshly seeded System context (the hosted fixture
// is a stateless seed and each test gets a fresh browser context, so edits
// never leak between tests).
//
// The fixture's geometry deliberately triggers the ADR 0015 ghost displacement:
// Data Store A (520, 160) sits within the empty component boundary's footprint
// (x -80..480 anchored on Application A at 200, 160), so the :77 drill proves
// the parent shapes render OUTSIDE the scope boundary rather than avoiding the
// overlap case.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const properties = (page: Page): Locator => page.locator("aside.properties");
// The scoped boundary label/rect only — a scoped view whose parent is itself
// scoped renders a second, read-only parent boundary that also carries these
// classes, so exclude .parent-scope-boundary to stay strict-safe (#8 pattern).
const scopeLabel = (page: Page): Locator =>
  page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-label");
const parentScopeLabel = (page: Page): Locator =>
  page.locator(".parent-scope-boundary .scope-boundary-label");
const scopeBoundaryRect = (page: Page): Locator =>
  page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-rect");

// Display names for the announcement strings (the canvas locators key on ids).
const NAMES: Record<string, string> = {
  "component-a": "Component A",
  "component-b": "Component B",
};

// Properties submits edits when a field loses focus. Wait for that write before
// editing the next field so a refreshed form cannot interrupt the input.
async function fillProperties(
  form: Locator,
  fields: { role: "textbox" | "spinbutton"; label: string; value: string }[],
): Promise<void> {
  for (const field of fields) {
    const input = form.getByRole(field.role, { name: field.label, exact: true });
    await expect(form).toHaveAttribute("aria-busy", "false");
    await input.fill(field.value);
    await input.press("Tab");
    await expect(form).toHaveAttribute("aria-busy", "false");
    await expect(input).toHaveValue(field.value);
  }
}

/** Commit an arrow with the two-stage palette tool: arm, source, target. The
 * commit is immediate and lands blank until edited via Properties (#8 pattern). */
async function commitArrow(page: Page, source: string, target: string) {
  await card(page, source).click();
  await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
  await expect(live(page).filter({ hasText: `${NAMES[source]} is the source` })).toBeVisible();
  await card(page, target).click();
  await expect(
    live(page).filter({ hasText: `Arrow added from ${NAMES[source]} to ${NAMES[target]}` }),
  ).toBeVisible();
}

/** Click-to-add a component and fill the readable fields through Properties:
 * one palette click places a real card selected, then the edit form sets the
 * name, the author-chosen identifier, the responsibility and the coordinates
 * (add() places at the viewport centre, so the form is the deterministic
 * placement). */
async function addComponent(
  page: Page,
  fields: {
    name: string;
    identifier: string;
    responsibility: string;
    x: number;
    y: number;
  },
) {
  await palette(page).getByRole("button", { name: "Component", exact: true }).click();
  await expect(live(page).filter({ hasText: "Selected Component" })).toBeVisible();
  const form = properties(page).locator("form");
  await fillProperties(form, [
    { role: "textbox", label: "Name", value: fields.name },
    { role: "textbox", label: "Identifier", value: fields.identifier },
    { role: "textbox", label: "Responsibility", value: fields.responsibility },
    { role: "spinbutton", label: "X", value: String(fields.x) },
    { role: "spinbutton", label: "Y", value: String(fields.y) },
  ]);
}

type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("locator has no bounding box");
  return box;
};
/** Screen-space containment: a inside b. */
const inside = (a: Box, b: Box): boolean =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
/** Screen-space disjointness: a and b do not overlap (the 24px figure-space
 * clearance of ADR 0015 dwarfs any stroke width, so screen space agrees). */
const disjoint = (a: Box, b: Box): boolean =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

test.describe("components", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
    await expect(card(page, "system-b")).toBeVisible();
  });

  test("drilling into the focal system keeps the neighbouring system outside its boundary (criteria 35-39)", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    // The container view is scoped: Application A and Data Store A own the
    // labelled boundary, System B renders as a read-only ghost.
    await expect(scopeLabel(page)).toHaveText("System A");
    await expect(card(page, "application-a")).toBeVisible();
    await expect(card(page, "data-store-a")).toBeVisible();
    await expect(ghost(page, "system-b")).toBeVisible();
    // ...and the ghost sits outside the boundary (ADR 0015): System B was
    // authored at (560, 140), within the grown container boundary's footprint,
    // so it renders displaced clear of it.
    expect(
      disjoint(await boxOf(ghost(page, "system-b")), await boxOf(scopeBoundaryRect(page))),
    ).toBe(true);
  });

  test("drilling into a container with no components shows the empty view with the store outside the boundary (criteria 77-81)", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();
    // The empty component diagram is active inside the Application A boundary:
    // the default-geometry boundary with its add-component hint.
    await expect(scopeLabel(page)).toHaveText("Application A");
    await expect(page.locator("text.empty-hint-svg")).toContainText("Add a component");
    // Data Store A is visible outside that boundary (the fixture's deliberate
    // overlap case: authored at 520,160 inside the empty boundary's footprint,
    // displaced right to clear it).
    await expect(ghost(page, "data-store-a")).toBeVisible();
    expect(
      disjoint(await boxOf(ghost(page, "data-store-a")), await boxOf(scopeBoundaryRect(page))),
    ).toBe(true);
  });

  test("the first component lands inside its container with its responsibility (criteria 83-86)", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();

    await addComponent(page, {
      name: "Component A",
      identifier: "component-a",
      responsibility: "Receives requests",
      x: 200,
      y: 160,
    });
    const added = card(page, "component-a");
    await expect(added).toBeVisible();
    // The card shows the responsibility the scenario names.
    await expect(added).toContainText("Receives requests");
    // ...inside the owning container's boundary.
    expect(inside(await boxOf(added), await boxOf(scopeBoundaryRect(page)))).toBe(true);
  });

  test("a second component beside the first joins the container and shows its responsibility (criteria 88-91)", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();

    await addComponent(page, {
      name: "Component A",
      identifier: "component-a",
      responsibility: "Receives requests",
      x: 200,
      y: 160,
    });
    await addComponent(page, {
      name: "Component B",
      identifier: "component-b",
      responsibility: "Stores data",
      x: 520,
      y: 160,
    });
    const second = card(page, "component-b");
    await expect(second).toBeVisible();
    await expect(second).toContainText("Stores data");
    // Application A owns both: the boundary grew around them and holds both.
    const boundary = await boxOf(scopeBoundaryRect(page));
    expect(inside(await boxOf(card(page, "component-a")), boundary)).toBe(true);
    expect(inside(await boxOf(second), boundary)).toBe(true);
  });

  test("a component-to-component arrow carries its label and names the interface (criteria 93-96)", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();
    await addComponent(page, {
      name: "Component A",
      identifier: "component-a",
      responsibility: "Receives requests",
      x: 200,
      y: 160,
    });
    await addComponent(page, {
      name: "Component B",
      identifier: "component-b",
      responsibility: "Stores data",
      x: 520,
      y: 160,
    });

    // The arrow commits immediately, blank; the deterministic id is "arrow"
    // (the fixture's only relationship is component-c-interface).
    await commitArrow(page, "component-a", "component-b");
    await expect(arrow(page, "arrow")).toHaveAttribute("aria-label", "Component A to Component B");
    // "Passes data" through Interface A fills via Properties: the protocol
    // renders as a second label line, so the arrow identifies both.
    const form = page.locator("form");
    await fillProperties(form, [
      { role: "textbox", label: "Label", value: "Passes data" },
      { role: "textbox", label: "Protocol", value: "Interface A" },
    ]);

    await expect(arrow(page, "arrow")).toHaveAttribute(
      "aria-label",
      "Component A to Component B, Passes data, protocol Interface A",
    );
    await expect(page.locator('[data-arrow-label="arrow"] text.arrow-label')).toContainText(
      "Passes data",
    );
    await expect(page.locator('[data-arrow-label="arrow"] text.arrow-label')).toContainText(
      "Interface A",
    );
  });

  test("Application B's component diagram shows C, D and their Interface B relationship inside the System B boundary (criteria 139-144)", async ({
    page,
  }) => {
    await card(page, "system-b").dblclick();
    await expect(heading(page, "System B containers")).toBeVisible();
    await card(page, "application-b").dblclick();
    await expect(heading(page, "Application B components")).toBeVisible();

    // The pre-authored components and their interface relationship render.
    await expect(card(page, "component-c")).toBeVisible();
    await expect(card(page, "component-d")).toBeVisible();
    await expect(arrow(page, "component-c-interface")).toHaveAttribute(
      "aria-label",
      "Component C to Component D, protocol Interface B",
    );
    await expect(
      page.locator('[data-arrow-label="component-c-interface"] text.arrow-label'),
    ).toContainText("Interface B");
    // The surrounding System B boundary remains visible: the parent scope
    // boundary wraps Application B's card around the component view.
    await expect(parentScopeLabel(page)).toHaveText("System B");
    // And both components are owned by Application B: inside the boundary.
    const boundary = await boxOf(scopeBoundaryRect(page));
    expect(inside(await boxOf(card(page, "component-c")), boundary)).toBe(true);
    expect(inside(await boxOf(card(page, "component-d")), boundary)).toBe(true);
  });
});
