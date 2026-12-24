import { addDiagramKey, removeDiagramKey } from "./support/diagram-annotation";
import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
});

// Since Task 5 the editor has the Docked Studio layout: diagrams live in the
// right dock panel (aside aria-label="Model navigator"); since Task 8 they are
// a view tree, so closed branches must be expanded before a titled entry is
// reachable. openDiagram walks the tree deterministically: while the exact
// title is not visible and a closed expand button exists, click the first
// closed expand button, then click the title.
async function openDiagram(page: Page, title: string) {
  const tree = page.getByRole("complementary", { name: "Model navigator" });
  // After a reload the model loads asynchronously; wait for the tree to
  // render before deciding whether any branch needs expanding.
  await expect(tree.getByRole("button").first()).toBeVisible();
  const entry = tree.getByRole("button", { name: title, exact: true }).first();
  for (let i = 0; i < 10 && !(await entry.isVisible()); i++) {
    const closed = tree.locator('button[aria-expanded="false"]');
    if ((await closed.count()) === 0) break;
    await closed.first().click();
  }
  await entry.click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
}

test("fixture loads the order platform context diagram", async ({ page }) => {
  await expect(page.locator('[data-element="order-platform"]')).toBeVisible();
});

test("container diagram renders cylinders, boxes and a dashed scope boundary", async ({ page }) => {
  await openDiagram(page, "Order platform containers");
  await expect(page.locator('[data-element="storefront"]')).toBeVisible();
  await expect(page.locator('[data-element="orders-database"] path.card')).toBeVisible(); // cylinder
  await expect(
    page.locator('[data-element="storefront"] text', { hasText: "Next.js" }),
  ).toBeVisible();
  await expect(page.locator(".scope-boundary")).toBeVisible();
});

test("container cards carry per-kind role labels", async ({ page }) => {
  await openDiagram(page, "Order platform containers");
  await expect(page.locator('[data-element="orders-database"] .card-kind')).toHaveText(
    "<<Database>>",
  );
  await expect(page.locator('[data-element="storefront"] .card-kind')).toHaveText("<<Container>>");
});

test("empty component diagram shows a kind-aware hint", async ({ page }) => {
  // session-cache owns an empty component diagram (fixture, minor m1): the hint
  // must say "Add a component", not "Add a person or software system".
  await openDiagram(page, "Session cache components");
  await expect(page.getByText("Add a component")).toBeVisible();
  await expect(page.getByText("Add a person or software system")).toHaveCount(0);
  // The scoped view frames its emptiness with the dashed scope boundary and
  // the scope label (the parent boundary group renders after this one).
  await expect(page.locator(".scope-boundary-rect").first()).toBeVisible();
  await expect(page.locator(".scope-boundary-label").first()).toContainText("Session cache");
  // No kind-aware hint leaks into the context diagram. The unchanged empty-context
  // hint itself is pinned by authoring-authority.spec.ts:143 (test:authoring, part of
  // verify:studio); this fixture's context diagram is not empty.
  await openDiagram(page, "System context");
  await expect(page.getByText("Add a component")).toHaveCount(0);
  await expect(page.getByText("Add a container")).toHaveCount(0);
});

test("canvas drill on Storefront opens its component diagram", async ({ page }) => {
  await openDiagram(page, "Order platform containers");
  // Double-click is the navigation now (#8, R7-d): an expandable card drills
  // into its child diagram — the drill badge is gone.
  await page.locator('[data-element="storefront"]').dblclick();
  await expect(page.getByRole("heading", { name: "Storefront components" })).toBeVisible();
  await expect(page.locator('[data-element="cart-view"]')).toBeVisible();
  await expect(page.locator('[data-element="checkout-client"]')).toBeVisible();
});

test("double-click on Orders database creates and opens its component diagram", async ({
  page,
}) => {
  // orders-database has no child diagram in the fixture: the double-click
  // creates the scoped view on the spot, drills into it and announces the
  // expansion through the status region.
  await openDiagram(page, "Order platform containers");
  await page.locator('[data-element="orders-database"]').dblclick({ position: { x: 24, y: 28 } });
  await expect(page.getByRole("heading", { name: "Orders database components" })).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Expanded Orders database." }),
  ).toHaveCount(1);
});

test("double-click drills into Storefront without leaving a card selected", async ({ page }) => {
  await openDiagram(page, "Order platform containers");
  // The first click of the double-click selects the card (and announces
  // "Selected Storefront"); the drill navigation then switches diagram and
  // clears the selection, so no card rests pressed.
  await page.locator('[data-element="storefront"]').dblclick();
  await expect(page.getByRole("heading", { name: "Storefront components" })).toBeVisible();
  await expect(
    page.getByLabel("Drawing canvas", { exact: true }).locator('[aria-pressed="true"]'),
  ).toHaveCount(0);
});

test("breadcrumb separators have a small gap on both sides", async ({ page }) => {
  await openDiagram(page, "Storefront components");
  const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
  const ancestor = breadcrumb.getByRole("button", { name: "Containers", exact: true });
  const separator = ancestor.locator("+ [aria-hidden=true]");
  const current = breadcrumb.locator('[aria-current="page"]');

  for (const width of [1440, 970]) {
    await page.setViewportSize({ width, height: 900 });
    const before = (await ancestor.boundingBox())!;
    const between = (await separator.boundingBox())!;
    const after = (await current.boundingBox())!;
    expect(between.x - before.x - before.width, `before separator at ${width}px`).toBeCloseTo(6);
    expect(after.x - between.x - between.width, `after separator at ${width}px`).toBeCloseTo(6);
    expect(after.x + after.width).toBeLessThan(width);
  }

  await ancestor.press("Enter");
  await expect(page.getByRole("heading", { name: "Order platform containers" })).toBeVisible();

  await page.setViewportSize({ width: 700, height: 900 });
  await expect(breadcrumb).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Navigator", exact: true })).toBeVisible();
});

test("breadcrumb return restores the container view and highlights Storefront", async ({
  page,
}) => {
  await openDiagram(page, "Order platform containers");
  await page.locator('[data-element="storefront"]').dblclick();
  await expect(page.getByRole("heading", { name: "Storefront components" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: "Containers" })
    .click();
  await expect(page.getByRole("heading", { name: "Order platform containers" })).toBeVisible();
  await expect(page.locator('[data-element="storefront"]')).toHaveAttribute("aria-pressed", "true");
});

test("multi-level breadcrumb jump highlights the ancestor on that level", async ({ page }) => {
  await openDiagram(page, "Storefront components"); // via navigator
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: "System Context" })
    .click();
  await expect(page.getByRole("heading", { name: "System context" })).toBeVisible();
  await expect(page.locator('[data-element="order-platform"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("breadcrumb return refits the parent and highlights the drilled shape", async ({ page }) => {
  await openDiagram(page, "Order platform containers");
  const viewport = page.getByLabel("Drawing canvas", { exact: true });
  const zoom = page
    .getByRole("toolbar", { name: "Editor tools" })
    .getByRole("combobox", { name: "Zoom level" });
  const fitted = await zoom.inputValue();
  expect(Number(fitted)).toBeLessThan(1);
  await zoom.selectOption("1");
  const previousScroll = await viewport.evaluate((el) => {
    el.scrollLeft = 400;
    return el.scrollLeft;
  });
  expect(previousScroll).toBeGreaterThan(0);
  await page.locator('[data-element="orders-api"]').dblclick();
  await expect(page.getByRole("heading", { name: "Orders API components" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: "Containers" })
    .click();
  await expect(page.getByRole("heading", { name: "Order platform containers" })).toBeVisible();
  await expect(zoom).toHaveValue(fitted);
  await expect(page.locator('[data-element="orders-database"]')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-element="orders-api"]')).toHaveAttribute("aria-pressed", "true");
});

test("a diagram fits on first open after reload without restoring selection", async ({ page }) => {
  await openDiagram(page, "Order platform containers");
  await page.locator('[data-element="orders-database"]').click();
  await page.reload();
  await openDiagram(page, "Order platform containers");
  const database = page.locator('[data-element="orders-database"]');
  await expect(database).toBeInViewport({ ratio: 1 });
  await expect(database).toHaveAttribute("aria-pressed", "false");
});

test("navigator and canvas resolve the same view for Orders API", async ({ page }) => {
  // Navigator path: openDiagram walks the tree to the component view.
  await openDiagram(page, "Orders API components");
  await expect(page.getByRole("heading", { name: "Orders API components" })).toBeVisible();
  await expect(page.locator('[data-element="order-controller"]')).toBeVisible();
  await expect(page.locator('[data-element="order-service"]')).toBeVisible();
  // The tree entries themselves are titled buttons reachable by name;
  // verify the intermediate levels exist before navigating:
  await page.reload();
  await page.getByRole("button", { name: "Expand Order platform", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Order platform containers", exact: true }),
  ).toBeVisible();
  // and the canvas path lands on the identical diagram:
  await openDiagram(page, "Order platform containers");
  await page.locator('[data-element="orders-api"]').dblclick();
  await expect(page.getByRole("heading", { name: "Orders API components" })).toBeVisible();
});

test("current view and selected element carry distinct indicators (minor m4)", async ({ page }) => {
  await openDiagram(page, "Order platform containers");
  // Select the Orders API container (which owns a branch) on the canvas:
  await page.locator('[data-element="orders-api"]').click();
  const tree = page.getByRole("complementary", { name: "Model navigator" });
  // The current-view entry (the open container diagram) is aria-current:
  await expect(
    tree.getByRole("button", { name: "Order platform containers", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  // The selected element's branch label is aria-pressed — a different attribute,
  // so the two indicators can never be confused (design.md: distinct indicators):
  await expect(tree.getByRole("button", { name: "Orders API", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    tree.getByRole("button", { name: "Order platform containers", exact: true }),
  ).not.toHaveAttribute("aria-pressed", "true");
});

test("the docked Properties pane tracks the selection and hides with the dock", async ({
  page,
}) => {
  // Properties (#8, N7) is part of the Model navigator dock, stacked below
  // the view tree.
  const navigator = page.getByRole("complementary", { name: "Model navigator" });
  const properties = navigator.locator("aside.properties");
  await expect(properties).toBeVisible();
  await expect(properties.getByRole("heading", { name: "Properties", exact: true })).toBeVisible();
  await expect(properties.getByText("Nothing selected")).toBeVisible();
  // Selecting a card on the canvas fills the pane: the scoped heading and the
  // edit affordance. The lookups stay inside the pane because the studio
  // header also carries the model name.
  await page.locator('[data-element="order-platform"]').click();
  await expect(
    properties.getByRole("heading", { name: "Order platform", exact: true }),
  ).toBeVisible();
  await expect(properties.getByLabel("Name", { exact: true })).toBeVisible();
  // Closing the dock hides the Properties pane with it.
  await page.getByRole("button", { name: "Hide model navigator" }).click();
  await expect(navigator).toBeHidden();
  await expect(properties).toBeHidden();
});

test("fresh editor defaults to Charcoal & Amber", async ({ page }) => {
  // The ContextEditor root (.workspace) is the only element carrying
  // data-theme, so this locator matches exactly one element (review R5 F6).
  await expect(page.locator("[data-theme]")).toHaveAttribute("data-theme", "charcoal-amber");
});

test("theme switch preserves open diagram state and survives reload", async ({ page }) => {
  await openDiagram(page, "Storefront components");
  await page.locator('[data-element="cart-view"]').click(); // select
  // Theme lives in the top menu bar: View -> Theme -> options. The menu's
  // outside-mousedown away listener races real clicks, so expand and select
  // through the keyboard (focus() + Enter), the suite's reliable path.
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Theme" }).focus();
  await page.keyboard.press("Enter");
  const slate = page.getByRole("menuitemradio", { name: "Slate & Blue" });
  await slate.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-theme]")).toHaveAttribute("data-theme", "slate-blue");
  await expect(slate).toHaveAttribute("aria-checked", "true");
  // The switch is purely a data-theme change: diagram, selection persist.
  await expect(page.getByRole("heading", { name: "Storefront components" })).toBeVisible();
  await expect(page.locator('[data-element="cart-view"]')).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.locator("[data-theme]")).toHaveAttribute("data-theme", "slate-blue");
});

test("diagram key toggles without disturbing state and matches the current diagram's symbols", async ({
  page,
}) => {
  await openDiagram(page, "Order platform containers");
  // orders-database is placed at scene x=1160, beyond the ~918px wide-mode
  // viewport; scroll the card into view first so the click is deterministic
  // (same reasoning as the R4 MAJOR 3 scroll-cache test above).
  const viewport = page.locator('[aria-label="Drawing canvas"]');
  await viewport.evaluate((el) => {
    el.scrollLeft = 400;
  });
  await page.locator('[data-element="orders-database"]').click(); // select a card
  await addDiagramKey(page);
  const key = page.getByRole("region", { name: "Diagram key" });
  await expect(key.getByText("Database")).toBeVisible();
  await expect(key.getByText("Scope boundary")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Order platform containers" })).toBeVisible();
  await expect(page.locator('[data-element="orders-database"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await removeDiagramKey(page);
  await addDiagramKey(page);
});

test("Focus mode preserves the exact previous panel combination (design.md row 5)", async ({
  page,
}) => {
  await openDiagram(page, "Order platform containers");
  // Start from a known combination: hide the shape palette only.
  await page.getByRole("button", { name: "Hide shape palette" }).click();
  const palette = page.getByRole("complementary", { name: "Shape palette" });
  const navigator = page.getByRole("complementary", { name: "Model navigator" });
  await expect(palette).toBeHidden();
  await expect(navigator).toBeVisible();
  // Select an element so the preservation assertion covers selection too.
  await page.locator('[data-element="orders-api"]').click();
  // Enter Focus: both panels hide. Toggle through the keyboard — the
  // menu's outside-mousedown away listener races real menu-item clicks
  // (unmount between mousedown and mouseup); focus() + Enter is the
  // reliable activation path.
  await page.getByRole("button", { name: "View", exact: true }).click();
  const focusItem = page.getByRole("menuitemcheckbox", { name: "Focus mode" });
  await focusItem.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await expect(navigator).toBeHidden();
  // Exit Focus: the exact previous combination (palette hidden, navigator
  // visible) is restored, with view and selection unchanged.
  await page.getByRole("button", { name: "View", exact: true }).click();
  await focusItem.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await expect(navigator).toBeVisible();
  await expect(page.getByRole("heading", { name: "Order platform containers" })).toBeVisible();
  await expect(page.locator('[data-element="orders-api"]')).toHaveAttribute("aria-pressed", "true");
});

test("keyboard-only navigation reaches View controls, navigator entries and breadcrumbs", async ({
  page,
}) => {
  // View menu: open with the keyboard, Escape closes and returns focus.
  const viewButton = page.getByRole("button", { name: "View", exact: true });
  await viewButton.focus();
  await page.keyboard.press("Enter");
  const item = page.getByRole("menuitemcheckbox", { name: "Shape palette" });
  await expect(item).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewButton).toBeFocused();
  // Canvas drill is a double-click now (#8, R7-d), so the keyboard journey
  // reaches scoped views through the navigator tree instead.
  await openDiagram(page, "Orders API components");
  await expect(page.getByRole("heading", { name: "Orders API components" })).toBeVisible();
  // Breadcrumb ancestor: focusable and activatable with Enter.
  const crumb = page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: "Containers" });
  await crumb.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Order platform containers" })).toBeVisible();
  // Navigator entry: focusable and activatable with Enter from the tree.
  const tree = page.getByRole("complementary", { name: "Model navigator" });
  const entry = tree.getByRole("button", { name: "System context", exact: true }).first();
  await entry.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
});

test("element-form edit of orders-database technology updates the canvas label (minor m3)", async ({
  page,
}) => {
  await openDiagram(page, "Order platform containers");
  // orders-database (not storefront: it owns a scoped diagram, and changing
  // the kind of a scoped element can be rejected by validateModel; a
  // technology-only edit is always safe).
  await page.locator('[data-element="orders-database"]').click();
  const technology = page.getByLabel("Technology");
  await technology.fill("PostgreSQL 16");
  await page.getByLabel("Technology", { exact: true }).press("Tab");
  // The canvas label updates and the diagram survives the edit.
  await expect(
    page.locator('[data-element="orders-database"] text', { hasText: "PostgreSQL 16" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Order platform containers" })).toBeVisible();
  await expect(page.locator('[data-element="storefront"]')).toBeVisible();
});

test("docked palette and menu commands use compact rows with a visible keyboard focus", async ({
  page,
}) => {
  await openDiagram(page, "Order platform containers");
  const palette = page.getByRole("complementary", { name: "Shape palette" });
  const tool = palette.getByRole("button", { name: "Arrow", exact: true });
  await expect(tool).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(tool).toHaveCSS("border-top-width", "0px");
  await expect(tool).toHaveCSS("min-height", "32px");

  const view = page.getByRole("button", { name: "View", exact: true });
  await view.press("Enter");
  const menu = page.getByRole("menu", { name: "View", exact: true });
  const first = menu.getByRole("menuitemcheckbox").first();
  await expect(first).toBeFocused();
  await expect(first).toHaveCSS("outline-offset", "-2px");
  await first.press("ArrowDown");
  await expect(menu.getByRole("menuitemcheckbox").nth(1)).toBeFocused();
  await menu.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  const zoom = menu.getByRole("menuitem", { name: "Zoom In", exact: true });
  await expect(zoom).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(zoom).toHaveCSS("min-height", "32px");
  if (process.env.ARCHIE_MENUS_SCREENSHOT) {
    await page.screenshot({ path: process.env.ARCHIE_MENUS_SCREENSHOT });
  }
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
});

test.describe("touch menus", () => {
  test.use({ hasTouch: true, viewport: { width: 700, height: 820 } });

  test("flat menu rows retain full touch targets", async ({ page }) => {
    const view = page.getByRole("button", { name: "View", exact: true });
    await view.tap();
    const focus = page.getByRole("menuitemcheckbox", { name: "Focus mode", exact: true });
    await expect(focus).toHaveCSS("min-height", "44px");
    await focus.tap();
    await expect(focus).toHaveAttribute("aria-checked", "true");
  });
});

test("both dock edges resize and remember their width without crowding the canvas", async ({
  page,
}) => {
  await page.goto("/");
  const left = page.getByRole("complementary", { name: "Shape palette" });
  const right = page.getByRole("complementary", { name: "Model navigator" });
  const paletteEdge = page.getByRole("separator", { name: "Resize shape palette" });
  const navigatorEdge = page.getByRole("separator", { name: "Resize navigator and properties" });
  const width = async (element: typeof left) => Math.round((await element.boundingBox())!.width);
  const drag = async (element: typeof paletteEdge, dx: number) => {
    const edge = (await element.boundingBox())!;
    const x = edge.x + edge.width / 2;
    const y = edge.y + edge.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 5 });
    await page.mouse.up();
  };

  await expect(paletteEdge).toBeVisible();
  await expect(navigatorEdge).toBeVisible();
  const initialLeft = await width(left);
  const initialRight = await width(right);
  await drag(paletteEdge, 96);
  await drag(navigatorEdge, -130);
  await expect.poll(() => width(left)).toBe(initialLeft + 96);
  await expect.poll(() => width(right)).toBe(initialRight + 130);

  await paletteEdge.press("ArrowLeft");
  await expect.poll(() => width(left)).toBe(initialLeft + 84);
  await navigatorEdge.press("ArrowRight");
  await expect.poll(() => width(right)).toBe(initialRight + 118);
  const preferredLeft = await width(left);
  const preferredRight = await width(right);

  const grip = (await paletteEdge.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 32, grip.y + grip.height / 2, { steps: 4 });
  await expect.poll(() => width(left)).toBe(preferredLeft + 32);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => width(left)).toBe(preferredLeft);

  await page.getByRole("button", { name: "Hide shape palette" }).click();
  await expect(paletteEdge).toHaveCount(0);
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Shape palette", exact: true }).click();
  await expect.poll(() => width(left)).toBe(preferredLeft);

  await page.setViewportSize({ width: 980, height: 900 });
  await expect
    .poll(() => width(page.getByLabel("Drawing canvas", { exact: true })))
    .toBeGreaterThanOrEqual(360);
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.getByRole("separator")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Navigator", exact: true })).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => width(left)).toBe(preferredLeft);
  await expect.poll(() => width(right)).toBe(preferredRight);
  await page.reload();
  await expect(paletteEdge).toBeVisible();
  await expect.poll(() => width(left)).toBe(preferredLeft);
  await expect.poll(() => width(right)).toBe(preferredRight);
});
