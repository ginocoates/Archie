import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #11 (navigate and collapse the structural hierarchy) — rendered web
// acceptance suite. Features pinned (features/c4-hierarchy.feature):
//   :170 Go up exactly one level              (code -> components)
//   :175 Go up from components to containers
//   :180 Go up from containers to system context
//   :185 Return directly to authored code from the navigator
//   :197 Restore an element displaced by expansion      (render-only, ADR 0015)
//   :202 Preserve a deliberate move made while expanded (the ghost drag)
//
// The fixture is the #8 hierarchy-systems.yaml: System context (Person A,
// System A, System B) → System A containers → Application A components →
// empty code views. Readback is the DOM itself: role-based locators and the
// rendered geometry through the live screen CTM.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const crumb = (page: Page): Locator => page.locator('nav[aria-label="Breadcrumb"]');
// The docked navigator window (wide mode): the aside carries the aria-label
// and stacks the NavigatorPanel plus the Properties aside below it.
const dock = (page: Page): Locator =>
  page.locator('aside.panel-right[aria-label="Model navigator"]');
// The scoped boundary label only — the parent ghosts' read-only boundary
// carries a .scope-boundary-label too, so a bare locator would match both.
const scopeLabel = (page: Page): Locator =>
  page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-label");
const parentScopeLabel = (page: Page): Locator =>
  page.locator(".parent-scope-boundary .scope-boundary-label");

type Point = { x: number; y: number };

/**
 * The rendered centre of a card body in diagram coordinates — what the eye
 * sees — through the live screen CTM (the archie-58 renderedCentre pattern).
 * For a person/box card the rect.card spans the full body, so its centre is
 * the card's authored (x, y).
 */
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
const ghostCentre = (page: Page, id: string): Promise<Point> =>
  centreOf(page, `g[data-ghost="${id}"] rect.card`);

/** A screen point through the live screen CTM into diagram coordinates. */
async function toDiagram(page: Page, p: Point): Promise<Point> {
  return page.evaluate(({ x, y }) => {
    const svg = document.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM();
    if (!matrix || !svg) throw new Error("drawing svg or CTM missing");
    const local = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  }, p);
}

/**
 * A drag start point the ghost drag accepts: probe the ghost's own rect.card
 * box and keep the first point where elementFromPoint resolves to a painted
 * body shape belonging to this ghost. The name <text> is excluded — the
 * ghost's beginDrag treats a press on the text as inert for move (onBody).
 */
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

/** Expect a rendered centre to match the expected diagram point (±1px). */
async function expectCentre(actual: Point, expected: Point, what: string) {
  expect(Math.abs(actual.x - expected.x), `${what}: x`).toBeLessThanOrEqual(1);
  expect(Math.abs(actual.y - expected.y), `${what}: y`).toBeLessThanOrEqual(1);
}

test.describe("hierarchy navigation and collapse", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("the breadcrumb moves up one level from code, components, and containers", async ({
    page,
  }) => {
    // Drill the full chain: System A containers → Application A components →
    // Component A code.
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await card(page, "application-a").dblclick();
    await expect(heading(page, "Application A components")).toBeVisible();
    await card(page, "component-a").dblclick();
    await expect(heading(page, "Component A code")).toBeVisible();

    // Up one level: the code diagram closes to the component diagram
    // (feature :170 — the code diagram's parent, containing Component A).
    await crumb(page).getByRole("button", { name: "Components", exact: true }).click();
    await expect(heading(page, "Application A components")).toBeVisible();
    await expect(card(page, "component-a")).toBeVisible();
    await expect(card(page, "component-b")).toBeVisible();

    // Up one level: components → containers (feature :175 — System A's
    // container diagram active with Application A and Data Store A visible).
    await crumb(page).getByRole("button", { name: "Containers", exact: true }).click();
    await expect(heading(page, "System A containers")).toBeVisible();
    await expect(card(page, "application-a")).toBeVisible();
    await expect(card(page, "data-store-a")).toBeVisible();

    // Up one level: containers → system context (feature :180).
    await crumb(page).getByRole("button", { name: "System Context", exact: true }).click();
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "person-a")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
    await expect(card(page, "system-b")).toBeVisible();
  });

  test("breadcrumb shows structural levels from a freshly loaded saved model", async ({ page }) => {
    const trail = crumb(page);
    const levels = trail.locator("button, [aria-current=page]");
    const steps = [
      ["system-a", "System A containers"],
      ["application-a", "Application A components"],
      ["component-a", "Component A code"],
    ];
    await expect(levels).toHaveText(["System Context"]);
    const names = ["System Context", "Containers", "Components", "Code"];
    for (const [index, [id, title]] of steps.entries()) {
      await card(page, id).dblclick();
      await expect(heading(page, title)).toBeVisible();
      await expect(levels).toHaveText(names.slice(0, index + 2));
    }
    await expect(trail.locator("[aria-current=page]")).toHaveText("Code");
    await expect(trail.getByRole("button", { name: "Code", exact: true })).toHaveCount(0);
    await trail.getByRole("button", { name: "Containers", exact: true }).click();
    await expect(heading(page, "System A containers")).toBeVisible();
    await expect(levels).toHaveText(["System Context", "Containers"]);
    await trail.getByRole("button", { name: "System Context", exact: true }).click();
    await expect(levels).toHaveText(["System Context"]);
  });

  test("return directly to authored code from the navigator", async ({ page }) => {
    // The navigator's branch chain from the context: System A → Application A
    // → Component A, each branch collapsed until opened.
    const systemBranch = dock(page).getByRole("button", { name: "System A", exact: true });
    await expect(
      dock(page).getByRole("button", { name: "Expand System A", exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
    await systemBranch.press("ArrowRight");
    await expect(
      dock(page).getByRole("button", { name: "Collapse System A", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");

    const applicationBranch = dock(page).getByRole("button", {
      name: "Application A",
      exact: true,
    });
    await applicationBranch.press("ArrowRight");
    await expect(
      dock(page).getByRole("button", { name: "Collapse Application A", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");

    const componentBranch = dock(page).getByRole("button", { name: "Component A", exact: true });
    await componentBranch.press("ArrowRight");
    await expect(
      dock(page).getByRole("button", { name: "Collapse Component A", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");

    const codeRow = dock(page).getByRole("button", { name: "Component A code", exact: true });
    await codeRow.press("Shift+F10");
    const codeMenu = page.getByRole("menu", { name: "Diagram Component A code", exact: true });
    await expect(codeMenu.getByRole("menuitem")).toHaveText(["Open diagram"]);
    await page.keyboard.press("Escape");
    await expect(codeRow).toBeFocused();

    // The authored code view is reachable in one click from the navigator,
    // without drilling the canvas (feature :185).
    await dock(page).getByRole("button", { name: "Component A code", exact: true }).click();
    await expect(heading(page, "Component A code")).toBeVisible();
    await expect(scopeLabel(page)).toHaveText("Component A");
    await expect(parentScopeLabel(page)).toHaveText("Application A");
    // The sibling component renders as read-only parent context.
    await expect(ghost(page, "component-b")).toBeVisible();
  });

  test("collapsing restores the authored position of a shape displaced by expansion", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();

    // Person A is authored at (80, 120) on the context. Expanding System A
    // displaces the ghost render-only, clear of the scope boundary: the
    // boundary fits (left 52, top -90, 688×420) and the 24px clearance pushes
    // the ghost 160 left, so it renders at (-80, 120) — visibly displaced
    // from the authored position.
    const displaced = await ghostCentre(page, "person-a");
    expect(displaced.x).toBeLessThan(0);
    await expectCentre(displaced, { x: -80, y: 120 }, "displaced person-a ghost");

    // Collapsing restores the authored position: the displacement never
    // touched the model, so Person A is back at (80, 120) on the context.
    await crumb(page).getByRole("button", { name: "System Context", exact: true }).click();
    await expect(heading(page, "System context")).toBeVisible();
    await expectCentre(await elementCentre(page, "person-a"), { x: 80, y: 120 }, "person-a card");
  });

  test("collapsing preserves the authored move made by dragging a parent shape", async ({
    page,
  }) => {
    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();

    // The ghost renders displaced at (-80, 120) (see the restore test). A
    // deliberate drag on the ghost commits a move against the PARENT view, in
    // the parent-view coordinates the ghost already renders: dragging
    // +240/+60 screen px lands Person A at rendered position + delta =
    // (160, 180) on the context — NOT at the authored position plus the
    // delta, which would be (320, 180).
    await ghost(page, "person-a").locator("rect.card").scrollIntoViewIfNeeded();
    const before = await ghostCentre(page, "person-a");
    await expectCentre(before, { x: -80, y: 120 }, "displaced person-a ghost");
    const press = await ghostBodyHit(page, "person-a");
    const release = { x: press.x + 240, y: press.y + 60 };
    const pressDiagram = await toDiagram(page, press);
    const releaseDiagram = await toDiagram(page, release);
    const expected = {
      x: Math.round(before.x + (releaseDiagram.x - pressDiagram.x)),
      y: Math.round(before.y + (releaseDiagram.y - pressDiagram.y)),
    };

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(release.x, release.y, { steps: 8 });
    await page.mouse.up();

    // Collapse and read the authored position: the deliberate move survived
    // the collapse (the commit may still be in flight when the crumb click
    // lands, so the position is polled).
    await crumb(page).getByRole("button", { name: "System Context", exact: true }).click();
    await expect(heading(page, "System context")).toBeVisible();
    await expect
      .poll(
        async () => {
          const after = await elementCentre(page, "person-a");
          return Math.abs(after.x - expected.x) <= 1 && Math.abs(after.y - expected.y) <= 1;
        },
        { message: "the authored move survived the collapse", timeout: 5000 },
      )
      .toBe(true);
    // The move is the ghost's rendered position plus the delta — deliberately
    // not the authored position plus the delta.
    const after = await elementCentre(page, "person-a");
    expect(Math.abs(after.x - 320), "not authored + delta").toBeGreaterThan(1);
  });
});

test("navigator uses canvas silhouettes and a separate drawing icon", async ({ page }) => {
  await page.goto("/");
  const tree = dock(page).getByRole("list", { name: "Model drawings" });
  const row = (name: string) => tree.getByRole("button", { name, exact: true });
  await expect(row("Person A").locator('[data-entity-symbol="person"] circle')).toBeVisible();
  await expect(row("System A").locator('[data-entity-symbol="system"] rect')).toBeVisible();
  await expect(row("System context").locator(".nav-drawing-icon svg")).toBeVisible();
  const disclosure = row("Expand System A");
  await expect(disclosure).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await disclosure.click();
  await expect(row("Collapse System A")).toHaveAttribute("aria-expanded", "true");
  await expect(row("System A containers").locator(".nav-drawing-icon svg")).toBeVisible();
  await expect(
    row("Data Store A").locator('[data-entity-symbol="database"] path').first(),
  ).toBeVisible();
  await row("Application A").press("ArrowRight");
  await expect(row("Component A").locator('[data-entity-symbol="component"] rect')).toHaveCount(3);
});

test("only the status bar shows the model name, including in narrow mode", async ({ page }) => {
  await page.goto("/");
  const name = "Expansion fixture";
  await expect(
    page.locator(".editor-status-bar").getByRole("heading", { name, level: 1 }),
  ).toBeVisible();
  await expect(page.locator("header").getByText(name, { exact: true })).toHaveCount(0);
  await expect(dock(page).getByRole("list", { name: "Model drawings" })).toBeVisible();
  await expect(page.getByText(name, { exact: true })).toHaveCount(1);

  await page.setViewportSize({ width: 850, height: 760 });
  await page.getByRole("button", { name: "Navigator", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Drawings" });
  await expect(dialog.getByRole("list", { name: "Model drawings" })).toBeVisible();
  await expect(dialog.getByText(name, { exact: true })).toHaveCount(0);
});

test("toolbar gives the canvas its space back, remembers visibility, and controls the live drawing", async ({
  page,
}) => {
  await page.goto("/");
  const toolbar = page.getByRole("toolbar", { name: "Editor tools" });
  const viewport = page.getByLabel("Drawing canvas", { exact: true });
  await expect(toolbar).toBeVisible();
  const openHeight = (await viewport.boundingBox())!.height;
  const toggle = async () => {
    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("menuitemcheckbox", { name: "Toolbar", exact: true }).click();
    await page.keyboard.press("Escape");
  };
  await toggle();
  await expect(toolbar).toHaveCount(0);
  expect((await viewport.boundingBox())!.height).toBeGreaterThan(openHeight + 24);
  await page.reload();
  await expect(viewport).toBeVisible();
  await expect(toolbar).toHaveCount(0);
  await toggle();
  await expect(toolbar).toBeVisible();

  const zoom = toolbar.getByRole("combobox", { name: "Zoom level" });
  await zoom.selectOption("1");
  await toolbar.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(zoom).toHaveValue("1.25");
  await zoom.selectOption("1");
  await expect(zoom).toHaveValue("1");
  await toolbar.getByRole("button", { name: "Fit to diagram" }).click();
  await expect(viewport.locator("svg.drawing")).toBeVisible();

  await toolbar.getByRole("button", { name: "Pan tool" }).click();
  await expect(viewport).toHaveAttribute("data-hand-pan", "ready");
  const before = await elementCentre(page, "person-a");
  const from = await card(page, "person-a").locator("rect.card").boundingBox();
  const canvas = (await viewport.boundingBox())!;
  const x =
    from && from.x >= canvas.x && from.x + from.width <= canvas.x + canvas.width
      ? from.x + from.width / 2
      : canvas.x + canvas.width / 2;
  const y =
    from && from.y >= canvas.y && from.y + from.height <= canvas.y + canvas.height
      ? from.y + from.height / 2
      : canvas.y + canvas.height / 2;
  const initial = await viewport.evaluate((element) => [element.scrollLeft, element.scrollTop]);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 95, y - 60, { steps: 5 });
  await page.mouse.up();
  expect(await viewport.evaluate((element) => [element.scrollLeft, element.scrollTop])).not.toEqual(
    initial,
  );
  const after = await elementCentre(page, "person-a");
  expect(after.x).toBeCloseTo(before.x, 0);
  expect(after.y).toBeCloseTo(before.y, 0);
  await toolbar.getByRole("button", { name: "Arrow tool" }).click();
  await expect(toolbar.getByRole("button", { name: "Arrow tool" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(viewport).not.toHaveAttribute("data-hand-pan", "ready");
  await toolbar.getByRole("button", { name: "Select tool" }).click();
  await expect(toolbar.getByRole("button", { name: "Select tool" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
