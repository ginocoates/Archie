import { placeExisting } from "./support/place-existing";
import { openNavigatorCreateForm } from "./support/canvas-menu";
import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #14 (numbered interactions in a fixed-style dynamic diagram, ADR 0010)
// — rendered web acceptance suite. Features pinned (features/dynamic-diagrams.feature):
//   :3  Create a dynamic diagram with numbered arrows
//   :8  The style of an existing dynamic diagram is fixed
//   :31 Create an interaction absent from the container diagram
//   :38 Use the same two participants twice
//   :43 Reorder a numbered interaction without moving its participants
//   :55 Edit a dynamic message independently of a static arrow
//   :62 Remove one of several messages between the same participants
//
// The fixture (tests/acceptance/dynamic-numbered.yaml) carries the context plus
// "View A" as a numbered-arrow diagram with System A at (60, 80), System B at
// (280, 140) and one authored step ("Request"). Readback is the DOM itself:
// role-based locators, data attributes, the rendered geometry through the live
// CTM and the live region.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const step = (page: Page, id: string): Locator => page.locator(`[data-step="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
// The docked navigator window (wide mode): the aside carries the aria-label.
const dock = (page: Page): Locator =>
  page.locator('aside.panel-right[aria-label="Model navigator"]');
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const dialog = (page: Page): Locator => page.locator("dialog");
const menu = (page: Page): Locator => page.locator('[role="menu"]');

// Display names for the announcement strings (the canvas locators key on ids).
const NAMES: Record<string, string> = {
  "person-a": "Person A",
  "system-a": "System A",
  "system-b": "System B",
};

type Point = { x: number; y: number };

/** The rendered centre of a card body in diagram coordinates through the live
 * screen CTM (the archie-11/13 centreOf pattern). */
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

/** Create a dynamic diagram through the navigator menu's "New dynamic diagram…"
 * form. The numbered-arrow style is fixed at creation — no style choice exists. */
async function createDynamic(page: Page, title: string) {
  await openNavigatorCreateForm(page, "New dynamic diagram…");
  await expect(dialog(page).getByLabel("Diagram name")).toBeVisible();
  await dialog(page).getByLabel("Diagram name").fill(title);
  await dialog(page).getByRole("button", { name: "Create", exact: true }).click();
  await expect(live(page).filter({ hasText: `Created dynamic diagram ${title}` })).toBeVisible();
}

/** Commit a numbered interaction with the two-stage palette tool: arm, source,
 * target. On a dynamic diagram the commit is an addStep (ADR 0010). */
async function commitStep(page: Page, source: string, target: string) {
  await card(page, source).click();
  await palette(page).getByRole("button", { name: "Step", exact: true }).click();
  await expect(live(page).filter({ hasText: `${NAMES[source]} is the source` })).toBeVisible();
  await card(page, target).click();
  await expect(
    live(page).filter({ hasText: `Step added from ${NAMES[source]} to ${NAMES[target]}` }),
  ).toBeVisible();
}

/** Right-click a step's label backdrop and open its context menu. The probe
 * mirrors the #12 clickArrow strategy: find a point on the label rect whose hit
 * chain reaches the step's own group, then click there. */
async function openStepMenu(page: Page, id: string) {
  const rect = step(page, id).locator("rect");
  await expect(rect).toBeVisible();
  const position = await rect.first().evaluate((el) => {
    const g = el.closest("[data-step]");
    if (!g) return null;
    const r = el.getBoundingClientRect();
    const probes: [number, number][] = [
      [r.left + 2, r.top + 2],
      [r.right - 2, r.top + 2],
      [r.left + 2, r.bottom - 2],
      [r.right - 2, r.bottom - 2],
      [(r.left + r.right) / 2, r.top + 2],
      [(r.left + r.right) / 2, r.bottom - 2],
      [r.left + 2, (r.top + r.bottom) / 2],
      [r.right - 2, (r.top + r.bottom) / 2],
    ];
    for (const [x, y] of probes) {
      let n: Element | null = document.elementFromPoint(x, y);
      while (n) {
        if (n === g) return { x: x - r.left, y: y - r.top };
        n = n.parentElement;
      }
    }
    return null;
  });
  if (position) await rect.first().click({ position, button: "right" });
  else await rect.first().dispatchEvent("contextmenu", { button: 2 });
  await expect(menu(page)).toBeVisible();
}

/** The step numbers as rendered, in diagram order. */
async function stepNumbers(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-step] .step-number text")).map(
      (n) => n.textContent ?? "",
    ),
  );
}

/** The step labels as rendered, in diagram order. */
async function stepLabels(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-step] .arrow-label")).map(
      (n) => n.textContent ?? "",
    ),
  );
}

async function editStepInline(page: Page, id: string, text: string) {
  await step(page, id).press("F2");
  const input = page.getByRole("textbox", { name: "Edit arrow label", exact: true });
  await input.fill(text);
  await input.press("Enter");
  await expect(step(page, id).locator(".arrow-label")).toHaveText(text);
}

test.describe("numbered dynamic diagrams", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
  });

  test("the saved dynamic diagram renders the numbered arrow and authored participant positions", async ({
    page,
  }) => {
    // The fixture's View A already carries the authored layout.
    await openDiagram(page, "View A");
    await expectCentre(await elementCentre(page, "system-a"), { x: 60, y: 80 }, "System A");
    await expectCentre(await elementCentre(page, "system-b"), { x: 280, y: 140 }, "System B");
    // The authored step renders as a numbered interaction.
    await expect(step(page, "step-1")).toBeVisible();
    await expect(step(page, "step-1")).toContainText("Request");
    await expect(step(page, "step-1").locator(".step-number text")).toHaveText("1");
  });

  test("inspecting a numbered interaction leaves its style unchanged", async ({ page }) => {
    await openDiagram(page, "View A");
    // No conversion action anywhere: the palette offers no sequence tool and
    // the Properties panel carries no style control for the selected step.
    await expect(palette(page).getByRole("button", { name: /sequence/i })).toHaveCount(0);
    // The fixture's label rect sits between two overlapping cards, so the group
    // click lands on a card; select through the keyboard instead (the step group
    // is tabbable and Enter selects exactly like a click).
    await step(page, "step-1").focus();
    await page.keyboard.press("Enter");
    await expect(live(page).filter({ hasText: "Selected interaction step." })).toBeVisible();
    await expect(page.locator("aside.properties")).toContainText("Step 1 of 1");
    // The numbered arrow is untouched by the inspection.
    await expect(step(page, "step-1")).toContainText("Request");
    await expect(step(page, "step-1").locator(".step-number text")).toHaveText("1");
  });

  test("create an interaction absent from the container diagram", async ({ page }) => {
    // A second dynamic diagram with its own participants and first step.
    await createDynamic(page, "View B");
    await openDiagram(page, "View B");
    await placeExisting(page, "system-a", { x: 120, y: 160 });
    await placeExisting(page, "system-b", { x: 640, y: 160 });
    await commitStep(page, "system-a", "system-b");
    // The new step is the first (and only) one.
    await expect(step(page, "step")).toBeVisible();
    await expect(step(page, "step").locator(".step-number text")).toHaveText("1");
    // No structural arrow was created between them: the context keeps its own
    // single relationship and View B carries no data-arrow at all.
    await expect(page.locator("[data-arrow]")).toHaveCount(0);
    await openDiagram(page, "System context");
    await expect(page.locator("[data-arrow]")).toHaveCount(1);
  });

  test("two interactions between the same participants display distinct numbered arrows", async ({
    page,
  }) => {
    await createDynamic(page, "View B");
    await openDiagram(page, "View B");
    await placeExisting(page, "system-a", { x: 120, y: 160 });
    await placeExisting(page, "system-b", { x: 640, y: 160 });
    await commitStep(page, "system-a", "system-b");
    await expect(page.getByRole("button", { name: "Add label", exact: true })).toHaveCount(0);
    await editStepInline(page, "step", "Initiate operation");
    await commitStep(page, "system-a", "system-b");
    await editStepInline(page, "step-2", "Complete operation");
    // View A numbers "Initiate operation" first and "Complete operation" second.
    expect(await stepNumbers(page), "each interaction has its own sequence number").toEqual([
      "1",
      "2",
    ]);
    expect(await stepLabels(page), "both interactions keep their own labels").toEqual([
      "Initiate operation",
      "Complete operation",
    ]);
  });

  test("reorder a numbered interaction without moving its participants", async ({ page }) => {
    await createDynamic(page, "View B");
    await openDiagram(page, "View B");
    await placeExisting(page, "system-a", { x: 120, y: 160 });
    await placeExisting(page, "system-b", { x: 640, y: 160 });
    await commitStep(page, "system-a", "system-b");
    await editStepInline(page, "step", "Finish");
    await commitStep(page, "system-a", "system-b");
    await editStepInline(page, "step-2", "Start");
    // "Finish" is numbered 1 and "Start" 2; move "Start" ahead of "Finish".
    expect(await stepLabels(page)).toEqual(["Finish", "Start"]);
    await openStepMenu(page, "step-2");
    await menu(page).getByRole("menuitem", { name: "Move earlier", exact: true }).click();
    await expect(live(page).filter({ hasText: "Reordered the interaction" })).toBeVisible();
    // "Start" is numbered 1 and "Finish" 2.
    expect(await stepLabels(page)).toEqual(["Start", "Finish"]);
    expect(await stepNumbers(page)).toEqual(["1", "2"]);
    // Both participants remain at their authored positions.
    await expectCentre(await elementCentre(page, "system-a"), { x: 120, y: 160 }, "System A");
    await expectCentre(await elementCentre(page, "system-b"), { x: 640, y: 160 }, "System B");
  });

  test("edit a dynamic message independently of a static arrow", async ({ page }) => {
    // The context's structural arrow is authored here; View A's step is separate.
    await openDiagram(page, "View A");
    await expect(step(page, "step-1")).toContainText("Request");
    // Relabel the step through its right-click menu (WSYWIG-first).
    await openStepMenu(page, "step-1");
    await menu(page).getByRole("menuitem", { name: "Relabel…", exact: true }).click();
    const label = page.getByRole("textbox", { name: "Edit arrow label", exact: true });
    await label.fill("Start operation");
    await label.press("Enter");
    // View A shows "Start operation".
    await expect(step(page, "step-1")).toContainText("Start operation");
    // The context's structural arrow still reads "Uses the system".
    await openDiagram(page, "System context");
    await expect(page.locator('[data-arrow="arrow-1"]')).toContainText("Uses the system");
  });

  test("remove one of several messages between the same participants", async ({ page }) => {
    await createDynamic(page, "View B");
    await openDiagram(page, "View B");
    await placeExisting(page, "system-a", { x: 120, y: 160 });
    await placeExisting(page, "system-b", { x: 640, y: 160 });
    for (const [id, label] of [
      ["step", "Start"],
      ["step-2", "Finish"],
      ["step-3", "Notify"],
    ] as const) {
      await commitStep(page, "system-a", "system-b");
      await editStepInline(page, id, label);
    }
    expect(await stepLabels(page)).toEqual(["Start", "Finish", "Notify"]);
    // Remove the "Finish" step through its right-click menu.
    await openStepMenu(page, "step-2");
    await menu(page).getByRole("menuitem", { name: "Delete step", exact: true }).click();
    await expect(live(page).filter({ hasText: "Deleted the step" })).toBeVisible();
    // View A shows "Start" followed by "Notify"; the participants remain.
    expect(await stepLabels(page)).toEqual(["Start", "Notify"]);
    expect(await stepNumbers(page)).toEqual(["1", "2"]);
    await expect(card(page, "system-a")).toBeVisible();
    await expect(card(page, "system-b")).toBeVisible();
  });
});
