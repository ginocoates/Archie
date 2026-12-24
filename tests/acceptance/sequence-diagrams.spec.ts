import { placeExisting } from "./support/place-existing";
import { openNavigatorCreateForm } from "./support/canvas-menu";
import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #15 (sequence messages and dynamic-diagram lifecycle, ADR 0010)
// — rendered web acceptance suite. Features pinned:
//   features/dynamic-diagrams.feature
//     :14 Create a second dynamic diagram with lifelines
//     :20 Reopen a saved diagram in its original style
//     :26 Draw the first sequence message between shared participants
//     :50 Reorder a sequence by its message order
//     :77 Rename a dynamic diagram
//     :83 Delete a dynamic diagram
//   features/model-identity.feature
//     :8  Reuse an author-chosen element identifier
//
// The fixture (tests/acceptance/dynamic-numbered.yaml) carries the context, the
// numbered "View A" and the sequence-style "View C" with one authored message.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const step = (page: Page, id: string): Locator => page.locator(`[data-step="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const dock = (page: Page): Locator =>
  page.locator('aside.panel-right[aria-label="Model navigator"]');
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const dialog = (page: Page): Locator => page.locator("dialog");
const menu = (page: Page): Locator => page.locator('[role="menu"]');
const menuItem = (page: Page, name: string): Locator =>
  menu(page).getByRole("menuitem", { name, exact: true });

const NAMES: Record<string, string> = {
  "person-a": "Person A",
  "system-a": "System A",
  "system-b": "System B",
};

/** Create a dynamic diagram through the navigator form, choosing its style.
 * The created view activates immediately (archie #76): the heading check is
 * the pin. */
async function createDynamic(page: Page, title: string, style: "numbered" | "sequence") {
  await openNavigatorCreateForm(page, "New dynamic diagram…");
  await expect(dialog(page).getByLabel("Diagram name")).toBeVisible();
  await dialog(page).getByLabel("Diagram name").fill(title);
  await dialog(page).locator(`fieldset.dynamic-style input[value="${style}"]`).check();
  await dialog(page).getByRole("button", { name: "Create", exact: true }).click();
  await expect(live(page).filter({ hasText: `Created dynamic diagram ${title}` })).toBeVisible();
  // Navigate-on-create (bug #76): the app shows the new diagram straight away.
  await expect(heading(page, title)).toBeVisible();
}

/** Commit a sequence message with the two-stage palette tool: arm, source,
 * target. On a sequence diagram the commit is still an addStep (ADR 0010). */
async function commitMessage(page: Page, source: string, target: string) {
  await card(page, source).click();
  await palette(page).getByRole("button", { name: "Message", exact: true }).click();
  await expect(live(page).filter({ hasText: `${NAMES[source]} is the source` })).toBeVisible();
  await card(page, target).click();
  await expect(
    live(page).filter({ hasText: `Step added from ${NAMES[source]} to ${NAMES[target]}` }),
  ).toBeVisible();
}

/** Right-click a step's label backdrop and open its context menu (the #14 probe
 * pattern: find a point on the label rect whose hit chain reaches the group). */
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

/** The message labels as rendered, top to bottom by their visual position —
 * not DOM order: the fixture's authored message can sit above newly committed
 * ones while the steps array keeps its own order. */
async function messageLabels(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-step]"))
      .map((g) => ({
        top: g.getBoundingClientRect().top,
        label: g.querySelector(".arrow-label")?.textContent ?? "",
      }))
      .sort((a, b) => a.top - b.top)
      .map((m) => m.label),
  );
}

/** The vertical centre of each rendered message, top to bottom. */
async function messageTops(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-step]")).map((g) => g.getBoundingClientRect().top),
  );
}

/** The lifeline stems as rendered: one per participant, dashed and vertical. */
async function lifelines(page: Page): Promise<{ count: number; x: number[] }> {
  return page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll(".lifeline line"));
    return {
      count: lines.length,
      x: lines.map((l) => Number(l.getAttribute("x1"))),
    };
  });
}

async function editMessageInline(page: Page, id: string, text: string) {
  await step(page, id).press("F2");
  const input = page.getByRole("textbox", { name: "Edit arrow label", exact: true });
  await input.fill(text);
  await input.press("Enter");
  await expect(step(page, id).locator(".arrow-label")).toHaveText(text);
}

test.describe("sequence diagrams and dynamic lifecycle", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
  });

  test("reopens a saved sequence diagram in its original style", async ({ page }) => {
    // The fixture's View C was authored and saved as a sequence diagram.
    await dock(page).getByRole("button", { name: "View C", exact: true }).click();
    await expect(heading(page, "View C")).toBeVisible();
    // Every participant carries a lifeline stem.
    const lines = await lifelines(page);
    expect(lines.count).toBe(2);
    // The authored message connects the two lifelines in sequence style: no
    // numbered badge anywhere on this drawing.
    await expect(step(page, "seq-step-1")).toContainText("Requests a service");
    expect(await page.locator("[data-step] .step-number").count()).toBe(0);
  });

  test("keeps one-line and wrapped message captions above their strokes", async ({ page }) => {
    await dock(page).getByRole("button", { name: "View C", exact: true }).click();
    const message = step(page, "seq-step-1");
    async function expectClearance(minLines: number) {
      const clearance = await message.evaluate((group) => {
        const lines = group.querySelectorAll("text.arrow-label tspan");
        const path = group.querySelector<SVGPathElement>("path[marker-end]")!;
        const last = lines.item(lines.length - 1) as SVGTSpanElement;
        const box = last.getBBox();
        return { lines: lines.length, gap: path.getPointAtLength(0).y - box.y - box.height };
      });
      expect(clearance.lines).toBeGreaterThanOrEqual(minLines);
      expect(clearance.gap).toBeGreaterThan(3);
    }
    await expectClearance(1);
    await message.press("F2");
    const input = page.getByRole("textbox", { name: "Edit arrow label", exact: true });
    await input.fill("Return accepted, presented and saved flags for the requested edit");
    await input.press("Enter");
    await expect(message.locator(".arrow-label tspan").nth(2)).toBeVisible();
    await expectClearance(3);
  });

  test("creates a second dynamic diagram with lifelines", async ({ page }) => {
    // The numbered View A stays a distinct drawing (its badge renders).
    await dock(page).getByRole("button", { name: "View A", exact: true }).click();
    await expect(heading(page, "View A")).toBeVisible();
    await expect(step(page, "step-1").locator(".step-number text")).toHaveText("1");
    // A new sequence-style diagram shows lifelines once participants are placed.
    await createDynamic(page, "View D", "sequence");
    await placeExisting(page, "system-a", { x: 120, y: 100 });
    await placeExisting(page, "system-b", { x: 560, y: 100 });
    const lines = await lifelines(page);
    expect(lines.count).toBe(2);
    // View A remains numbered — a distinct drawing.
    await dock(page).getByRole("button", { name: "View A", exact: true }).click();
    await expect(step(page, "step-1").locator(".step-number text")).toHaveText("1");
  });

  test("draws the first sequence message between shared participants", async ({ page }) => {
    await dock(page).getByRole("button", { name: "View C", exact: true }).click();
    await expect(heading(page, "View C")).toBeVisible();
    // A fresh sequence diagram with no messages yet.
    await createDynamic(page, "View E", "sequence");
    await placeExisting(page, "system-a", { x: 120, y: 100 });
    await placeExisting(page, "system-b", { x: 560, y: 100 });
    // The first message runs from System A's lifeline to System B's.
    await commitMessage(page, "system-a", "system-b");
    await expect(page.getByRole("button", { name: "Add label", exact: true })).toHaveCount(0);
    const label = page.locator(".properties").getByRole("textbox", { name: "Label", exact: true });
    await label.fill("Requests a service");
    await label.press("Enter");
    await expect(step(page, "step").locator(".arrow-label")).toHaveText("Requests a service");
    expect(await messageLabels(page)).toEqual(["Requests a service"]);
  });

  test("reorders a sequence by its message order", async ({ page }) => {
    await dock(page).getByRole("button", { name: "View C", exact: true }).click();
    await expect(heading(page, "View C")).toBeVisible();
    // Two messages between the same lifelines: "Finish" first, "Start" second.
    await commitMessage(page, "system-a", "system-b");
    await editMessageInline(page, "step", "Finish");
    await commitMessage(page, "system-a", "system-b");
    await editMessageInline(page, "step-2", "Start");
    // "Finish" renders above "Start"; move "Start" before "Finish". The
    // fixture's authored message stays on top of both, so the readback is
    // scoped to the two messages this test commits.
    const before = (await messageTops(page)).slice(1);
    expect(before[1]).toBeGreaterThan(before[0]);
    await openStepMenu(page, "step-2");
    await menu(page).getByRole("menuitem", { name: "Move earlier", exact: true }).click();
    await expect(live(page).filter({ hasText: /Reorder|moved/i })).toBeVisible();
    // "Start" now appears above "Finish".
    expect(await messageLabels(page)).toEqual(["Requests a service", "Start", "Finish"]);
    const after = (await messageTops(page)).slice(1);
    expect(after[0]).toBeLessThan(after[1]);
  });

  test("renames a sequence participant and edits an existing message in the drawing", async ({
    page,
  }, info) => {
    await dock(page).getByRole("button", { name: "View C", exact: true }).click();
    const participant = card(page, "system-a");
    await participant.press("F2");
    const name = page.getByRole("textbox", { name: "Edit shape name", exact: true });
    await name.fill("Dispatch service");
    await name.press("Enter");
    await expect(participant.locator(".card-name")).toHaveText("Dispatch service");
    const message = step(page, "seq-step-1");
    const label = message.locator(".arrow-label");
    await label.dblclick();
    const editor = page.getByRole("textbox", { name: "Edit arrow label", exact: true });
    await expect(editor).toBeFocused();
    await expect(
      page.locator(".properties").getByRole("textbox", { name: "Label", exact: true }),
    ).toHaveValue("Requests a service");
    await page.screenshot({ path: info.outputPath("sequence-inline-and-properties.png") });
    await editor.fill("Dispatches order");
    await editor.press("Enter");
    await expect(label).toHaveText("Dispatches order");
    await expect(message.locator(".step-number")).toHaveCount(0);
  });

  test("renames a dynamic diagram in place", async ({ page }) => {
    // View C is the fixture's sequence diagram with the "Requests a service" step.
    await dock(page).getByRole("button", { name: "View C", exact: true }).click();
    await expect(heading(page, "View C")).toBeVisible();
    await dock(page)
      .getByRole("button", { name: "View C", exact: true })
      .click({ button: "right" });
    await expect(menuItem(page, "Rename…")).toBeVisible();
    await menuItem(page, "Rename…").click();
    const title = page
      .getByRole("form", { name: "Diagram properties", exact: true })
      .getByRole("textbox", { name: "Title", exact: true });
    await expect(title).toBeFocused();
    await expect(title).toHaveValue("View C");
    await expect(
      page.getByRole("dialog", { name: "Rename dynamic diagram", exact: true }),
    ).toHaveCount(0);
    await title.fill("Renamed View C");
    await title.press("Tab");
    await expect(heading(page, "Renamed View C")).toBeVisible();
    // The navigator shows the new title in place of the old.
    await expect(dock(page).getByRole("button", { name: "View C", exact: true })).toHaveCount(0);
    await expect(
      dock(page).getByRole("button", { name: "Renamed View C", exact: true }),
    ).toBeVisible();
    // It still contains the message in sequence style.
    await dock(page).getByRole("button", { name: "Renamed View C", exact: true }).click();
    await expect(heading(page, "Renamed View C")).toBeVisible();
    await expect(step(page, "seq-step-1")).toContainText("Requests a service");
    expect(await page.locator("[data-step] .step-number").count()).toBe(0);
  });

  test("deletes a dynamic diagram and keeps the other views intact", async ({ page }) => {
    // View C owns the authored message; deleting it retires view + steps only.
    await dock(page).getByRole("button", { name: "View C", exact: true }).click();
    await expect(heading(page, "View C")).toBeVisible();
    await dock(page)
      .getByRole("button", { name: "View C", exact: true })
      .click({ button: "right" });
    await expect(menuItem(page, "Delete")).toBeVisible();
    await menuItem(page, "Delete").click();
    // Deleting the current view races the guard effect's "That diagram was
    // closed" announcement into the same live region (the #13 readback note),
    // so the deletion is proved by the navigator entry itself.
    await expect(dock(page).getByRole("button", { name: "View C", exact: true })).toHaveCount(0);
    // The numbered View A still refers to the same elements.
    await dock(page).getByRole("button", { name: "View A", exact: true }).click();
    await expect(heading(page, "View A")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
    await expect(step(page, "step-1")).toContainText("Request");
  });

  test("reuses an author-chosen element identifier across diagrams", async ({ page }) => {
    // The context places system-a; placing it on a dynamic diagram reuses the
    // one definition — no duplicate element.
    await createDynamic(page, "View F", "sequence");
    await placeExisting(page, "system-a", { x: 120, y: 100 });
    // The same element id renders on the new drawing.
    await expect(card(page, "system-a")).toBeVisible();
    const count = await page.evaluate(() => {
      const svg = document.querySelector("svg.drawing");
      return svg ? svg.querySelectorAll('[data-element="system-a"]').length : 0;
    });
    expect(count).toBe(1);
  });
});

test("authors sequence notation from the palette and Properties without dialogs", async ({
  page,
}) => {
  await page.goto("/");
  await dock(page).getByRole("button", { name: "View C", exact: true }).click();
  const properties = page.locator("aside.properties");
  await palette(page).getByRole("button", { name: "Sequence frame", exact: true }).click();
  await expect(
    palette(page).getByRole("button", { name: "Sequence frame", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await palette(page).getByRole("button", { name: "Combined fragment", exact: true }).click();
  await expect(properties.getByLabel("Operator")).toHaveValue("alt");
  await properties.getByLabel("Operator").selectOption("loop");
  await expect(page.locator("[data-sequence-item]")).toContainText("loop");
  await palette(page).getByRole("button", { name: "Self message", exact: true }).click();
  await expect(properties.getByLabel("Message type")).toHaveValue("self");
  await properties.getByLabel("Guard").fill("retry");
  await properties.getByLabel("Guard").blur();
  await expect(page.locator("[data-step]").last()).toContainText("[retry]");
  await expect(dialog(page)).toHaveCount(0);
});

test("shows distinct sequence palette glyphs in the dock and narrow layout", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await dock(page).getByRole("button", { name: "View C", exact: true }).click();

  const tools = page.getByRole("group", { name: "Drawing tools" });
  const labels = [
    "Actor",
    "Lifeline",
    "Message",
    "Sequence frame",
    "Activation",
    "Termination marker",
    "Gate",
    "Combined fragment",
    "Interaction reference",
    "Duration constraint",
    "Time constraint",
    "Sequence note",
    "Self message",
    "Found message",
    "Lost message",
    "Sticky note",
  ];

  for (const width of [1440, 800]) {
    await page.setViewportSize({ width, height: 960 });
    const signatures = [];
    for (const label of labels) {
      const glyph = tools
        .getByRole("button", { name: label, exact: true })
        .locator(".palette-glyph[aria-hidden=true] svg");
      await expect(glyph).toBeVisible();
      signatures.push(await glyph.evaluate((svg) => svg.innerHTML));
    }
    expect(new Set(signatures).size).toBe(labels.length);
    await tools.screenshot({ path: testInfo.outputPath(`sequence-palette-${width}.png`) });
  }
});
