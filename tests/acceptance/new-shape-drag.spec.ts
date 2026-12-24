import { placeFromNavigator } from "./support/place-existing";
import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";
import {
  attachWireOnFailure,
  editSettled,
  installWire,
  latestView,
  placementSettled,
  readModelView as readView,
  wireBaseline,
} from "./support/model-wire";

// Archie #77 (shapes placed on the canvas are not immediately draggable) —
// rendered web acceptance suite. The probes proved every placement route
// already drags immediately; the shipped fault was the affordance: cards only
// advertised `cursor: pointer` and the viewport could scroll a touch press
// before beginDrag claimed it. This pin covers all three placement routes with
// wire readback (a committed moveElement, not just a painted delta) plus the
// grab-cursor assertion for every route's fresh card.

const GRAB_OFFSET = { x: 96, y: 38 };

// Element NAMES for the live announcements (the app announces by name, not id —
// archie #8 convention). The identity fixture ships "System A"; a fresh palette
// placement takes its kind's default name.
const NAMES: Record<string, string> = {
  "system-a": "System A",
  system: "Software System",
  person: "Person",
};

interface Point {
  readonly x: number;
  readonly y: number;
}

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);

function contextDiagram(model: Awaited<ReturnType<typeof readView>>["model"]) {
  const diagram = model.diagrams.find((candidate) => candidate.kind === "context");
  if (!diagram) throw new Error("The model does not contain a context diagram");
  return diagram;
}

async function placementOf(page: Page, diagramId: string, elementId: string) {
  return (
    (await readView(page)).model.diagrams
      .find((diagram) => diagram.id === diagramId)
      ?.placements.find((placement) => placement.element === elementId) ?? null
  );
}

// The card's rendered centre in viewport coordinates — what the eye sees.
async function centreOf(page: Page, elementId: string): Promise<Point> {
  const b = await card(page, elementId).locator("rect.card").boundingBox();
  expect(b, `the ${elementId} card is measurable`).not.toBeNull();
  return { x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 };
}

// A press-drag from a verified body point on the card (the centre can sit on
// name text, which beginDrag treats as inert) by a clear delta. The grab point
// off the centre is kept only when the true hit there is the card body;
// otherwise a grid of candidates well inside the rendered body is scanned.
async function pressDrag(page: Page, elementId: string, dx: number, dy: number): Promise<void> {
  const centre = await centreOf(page, elementId);
  const grab = { x: centre.x + GRAB_OFFSET.x, y: centre.y + GRAB_OFFSET.y };
  const hit = await page.evaluate(
    ({ id, point }) => {
      const el = document.elementFromPoint(point.x, point.y) as Element | null;
      return el !== null && el.closest(`g[data-element="${id}"]`) !== null;
    },
    { id: elementId, point: grab },
  );
  let from = grab;
  if (!hit) {
    const box = await card(page, elementId).locator("rect.card").boundingBox();
    expect(box, "the card body is measurable").not.toBeNull();
    let found: Point | null = null;
    for (const probe of [
      { fx: 0.8, fy: 0.5 },
      { fx: 0.5, fy: 0.8 },
      { fx: 0.2, fy: 0.5 },
      { fx: 0.5, fy: 0.65 },
    ]) {
      const candidate = { x: box!.x + box!.width * probe.fx, y: box!.y + box!.height * probe.fy };
      const ok = await page.evaluate(
        ({ id, point }) => {
          const el = document.elementFromPoint(point.x, point.y) as Element | null;
          return el !== null && el.closest(`g[data-element="${id}"]`) !== null;
        },
        { id: elementId, point: candidate },
      );
      if (ok) {
        found = candidate;
        break;
      }
    }
    expect(found, `a card-body press point exists for ${elementId}`).not.toBeNull();
    from = found!;
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
  await page.mouse.up();
}

async function openContext(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context" })).toBeVisible();
  // The fixture import is injected into the worker before the app's first read.
  // Wait until the worker holds the model — the revision stays 0 until the
  // first edit, so poll the model, not the revision.
  await expect
    .poll(async () => (await latestView(page))?.model != null, {
      message: "the fixture model is loaded into the worker",
    })
    .toBe(true);
}

async function lastMoveSettled(
  page: Page,
  before: Awaited<ReturnType<typeof wireBaseline>>,
  diagramId: string,
  elementId: string,
) {
  const { intent } = await editSettled(
    page,
    before,
    (intent) =>
      intent.type === "moveElement" &&
      intent.diagramId === diagramId &&
      intent.elementId === elementId,
  );
  if (intent.type !== "moveElement") throw new Error("Expected a moveElement edit");
  return intent;
}

// The two-stage palette arrow tool: arm, click the source shape, click the
// target shape. The commit is immediate — no form (archie #8 convention). The
// live announcement uses element NAMES, not ids ("System A is the source").
async function commitArrow(page: Page, source: string, target: string): Promise<void> {
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", { name: "Arrow", exact: true })
    .click();
  await card(page, source).click();
  await expect(page.locator('span[role="status"].sr-only').last()).toContainText(
    `${NAMES[source]} is the source`,
  );
  await card(page, target).click();
  await expect(page.locator("g[data-arrow]").first()).toBeVisible();
}

test.describe("Dragging newly placed shapes", () => {
  test.afterEach(async ({ page }, info) => attachWireOnFailure(page, info));

  test("palette placement on the context diagram drags immediately (wire-verified)", async ({
    page,
  }) => {
    await installWire(page);
    await openContext(page);

    // Snapshot the revision BEFORE the placement edit is issued — the worker's
    // reply can already be recorded when the card becomes visible.
    const context = contextDiagram((await readView(page)).model);
    const beforePlacement = await wireBaseline(page);

    // Place a software system through the palette.
    await page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Software system", exact: true })
      .click();
    const fresh = card(page, "system");
    await expect(fresh).toBeVisible();

    // The fresh card advertises the grab affordance before any interaction.
    await expect(fresh).toHaveCSS("cursor", "grab");

    // Immediately press-drag it by a clear delta. Poll the placement until the
    // async commit settles (the worker reply races a synchronous read).
    const before = await placementSettled(page, beforePlacement, context.id, "system");
    expect(before, "the palette placement is committed on the wire").not.toBeNull();
    // Snapshot the wire state BEFORE the drag — the release reply can land
    // before this helper reads its baselines.
    const beforeDrag = await wireBaseline(page);
    await pressDrag(page, "system", -140, -90);

    // The move committed as a moveElement against this diagram.
    const moved = await lastMoveSettled(page, beforeDrag, context.id, "system");
    expect(moved, "a moveElement intent was sent for the fresh card").not.toBeNull();
    const after = await placementOf(page, context.id, "system");
    expect(after, "the placement moved on the wire").not.toBeNull();
    expect(
      Math.abs(after!.x - before!.x) + Math.abs(after!.y - before!.y),
      "the committed position changed by a clear delta",
    ).toBeGreaterThan(50);

    // A second immediate drag also commits.
    const beforeSecondDrag = await wireBaseline(page);
    await pressDrag(page, "system", 60, -40);
    const movedAgain = await lastMoveSettled(page, beforeSecondDrag, context.id, "system");
    expect(movedAgain, "the second moveElement intent was sent").not.toBeNull();
  });

  test("An element placed from the navigator on an empty landscape drags immediately (wire-verified)", async ({
    page,
  }) => {
    await installWire(page);
    await openContext(page);

    // The fixture already places System A; the Second drawing is empty.
    await page.getByRole("button", { name: "Second drawing" }).click();
    await expect(page.getByRole("heading", { name: "Second drawing" })).toBeVisible();
    const second = (await readView(page)).model.diagrams.find((d) => d.title === "Second drawing")!;

    // Snapshot the revision BEFORE the placement edit is issued — the worker's
    // reply can already be recorded when the card becomes visible.
    const beforePlacement = await wireBaseline(page);

    await placeFromNavigator(page, "system-a");
    const fresh = card(page, "system-a");
    await expect(fresh).toBeVisible();

    // The reused card advertises the grab affordance before any interaction.
    await expect(fresh).toHaveCSS("cursor", "grab");

    const before = await placementSettled(page, beforePlacement, second.id, "system-a");
    expect(before, "the placeExisting placement is committed on the wire").not.toBeNull();
    // Snapshot the wire state BEFORE the drag — the release reply can land
    // before this helper reads its baselines.
    const beforeDrag = await wireBaseline(page);
    await pressDrag(page, "system-a", -140, -90);

    const moved = await lastMoveSettled(page, beforeDrag, second.id, "system-a");
    expect(moved, "a moveElement intent was sent for the reused card").not.toBeNull();
    expect(moved!.diagramId).toBe(second.id);
    const after = await placementOf(page, second.id, "system-a");
    expect(
      Math.abs(after!.x - before!.x) + Math.abs(after!.y - before!.y),
      "the committed position changed by a clear delta",
    ).toBeGreaterThan(50);
  });

  test("expandable placement inside the drilled child view drags immediately (wire-verified)", async ({
    page,
  }) => {
    await installWire(page);
    await openContext(page);

    // Place a system on the context diagram — an expandable kind, so the model
    // auto-creates its scoped child view in the same changeset.
    await page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Software system", exact: true })
      .click();
    const fresh = card(page, "system");
    await expect(fresh).toBeVisible();

    // Drill into the auto-created child view. A fresh system's default name is
    // "Software System", so its scoped child view is titled "Software System
    // containers" (the hierarchy suite pins the same convention).
    await fresh.dblclick();
    await expect(page.getByRole("heading", { name: "Software System containers" })).toBeVisible();
    const child = (await readView(page)).model.diagrams.find(
      (d) => d.title === "Software System containers",
    )!;
    expect(child, "the auto-created child view exists on the wire").toBeDefined();

    // Place an expandable container on the child view. The Container palette
    // button exists only on container diagrams, so this is the real route.
    // Snapshot the revision BEFORE the placement edit is issued — the worker's
    // reply can already be recorded when the card becomes visible.
    const beforePlacement = await wireBaseline(page);
    await page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Container", exact: true })
      .click();
    const placed = card(page, "container");
    await expect(placed).toBeVisible();

    // The fresh container advertises the grab affordance before any interaction.
    await expect(placed).toHaveCSS("cursor", "grab");

    const before = await placementSettled(page, beforePlacement, child.id, "container");
    expect(before, "the container placement is committed on the wire").not.toBeNull();
    // Snapshot the wire state BEFORE the drag — the release reply can land
    // before this helper reads its baselines.
    const beforeDrag = await wireBaseline(page);
    await pressDrag(page, "container", -140, -90);

    const moved = await lastMoveSettled(page, beforeDrag, child.id, "container");
    expect(moved, "a moveElement intent was sent for the fresh container").not.toBeNull();
    expect(moved!.diagramId).toBe(child.id);
    const after = await placementOf(page, child.id, "container");
    expect(
      Math.abs(after!.x - before!.x) + Math.abs(after!.y - before!.y),
      "the committed position changed by a clear delta",
    ).toBeGreaterThan(50);
  });

  test("arrows keep the click cursor; ghosts keep grab (no affordance regression)", async ({
    page,
  }) => {
    await installWire(page);
    await openContext(page);

    // The fixture's placed System A is a real card: grab.
    await expect(card(page, "system-a")).toHaveCSS("cursor", "grab");

    // The identity fixture ships no arrows, so commit one on the context
    // diagram with the two-stage palette tool (System A → Person). This also
    // places a second element on the context — which later renders as the
    // ghost in System A's child view.
    await page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Person", exact: true })
      .click();
    const person = card(page, "person");
    await expect(person).toBeVisible();
    await card(page, "system-a").click();
    await page.getByRole("button", { name: "Arrow", exact: true }).click();
    await card(page, "person").click();

    // Arrows on the context diagram keep the click cursor: select, open their
    // menu and take an armed connect click — not a drag.
    const arrow = page.locator("g[data-arrow]").first();
    await expect(arrow).toBeVisible();
    await expect(arrow).toHaveCSS("cursor", "pointer");

    // Drill into System A's child view to reach the ghost route: a scoped view
    // renders its parent-context placements as ghosts — every placement except
    // the scope element itself, so the fresh Person is the ghost here.
    await card(page, "system-a").dblclick();
    await expect(page.getByRole("heading", { name: "System A containers" })).toBeVisible();
    const ghost = page.locator('[data-ghost="person"]');
    await expect(ghost).toBeVisible();
    await expect(ghost).toHaveCSS("cursor", "grab");
  });
});
