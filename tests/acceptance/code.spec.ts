import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openFileExport } from "./support/open-file-export";

import type { Locator, Page } from "@playwright/test";

// Archie #10 (design code constructs inside a component) — rendered web
// acceptance suite.
//
// The fixture (tests/acceptance/code-design.yaml) is a one-system hierarchy:
// System context (focal System A) → System A containers (Application A) →
// Application A components — five components, each owning its single code
// diagram (the C4 hierarchy floor):
//   Component A — code view with Class D (drill target, criterion 146).
//   Component C — code view with Class B and Interface B ("apply(value):
//                 Result"); the implements arrow is drawn live (criterion 152).
//   Component E — code view with TableA (primary key id) and TableB
//                 (parent_id); the foreign-key relationship is drawn live
//                 (criterion 159).
//   Component F — code view with the type Result; the function is added live
//                 (criterion 165).
//   Component G — code view ships EMPTY (criterion 105); the interface, the
//                 class and their implements relationship are authored there
//                 live (criteria 110/115/120).
// Component G sits between the other four on the component diagram, so its
// code view's ghosts (connected parent depictions) straddle the empty
// code boundary's footprint — Component C's and Component F's ghosts overlap
// it and exercise ADR 0015's render-time displacement at the code level.
//
// Every test starts from the freshly seeded System context (the hosted fixture
// is a stateless seed and each test gets a fresh browser context, so edits
// never leak between tests). Readback is the DOM itself: role-based locators
// and data attributes only, no wire recording.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const properties = (page: Page): Locator => page.locator("aside.properties");
const nav = (page: Page): Locator => page.locator('aside[aria-label="Model navigator"]');
// The scoped boundary label/rect only — a scoped view whose parent is itself
// scoped renders a second, read-only parent boundary that also carries these
// classes, so exclude .parent-scope-boundary to stay strict-safe (#8 pattern).
const scopeLabel = (page: Page): Locator =>
  page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-label");
const scopeBoundaryRect = (page: Page): Locator =>
  page.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-rect");

// Display names for the announcement strings (the canvas locators key on ids).
const NAMES: Record<string, string> = {
  applier: "Applier",
  "order-handler": "OrderHandler",
  "class-b": "Class B",
  "interface-b": "Interface B",
  "table-a": "TableA",
  "table-b": "TableB",
};

// Back-to-back programmatic fills race the controlled form two ways (the #9
// suite's long comment): focus can move mid-fill and land one field's text in
// another, and a <textarea> mirrors its content into a child text node that
// joins the wrapping <label>'s textContent — so getByLabel(..., { exact: true })
// stops matching once the field holds text. Role + name locators plus a
// read-back-and-refill loop handle both races.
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

// Drill from the System context to a component's code diagram: the fixture's
// single chain System A → Application A → components → code.
async function drillToCode(page: Page, componentId: string): Promise<void> {
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
  await card(page, "application-a").dblclick();
  await expect(heading(page, "Application A components")).toBeVisible();
  await card(page, componentId).dblclick();
}

// Click-to-place a code construct (archie #10): one palette click places a
// real card with the kind's default name and selects it; the readable
// name/identifier/detail and coordinates then fill through Properties. The
// detail field's label follows the kind (Attributes, Operations, Signature,
// Definition, Columns) — the model field stays responsibility.
async function addCodeConstruct(
  page: Page,
  kind: "Interface" | "Class" | "Function" | "Type" | "Table",
  fields: {
    name: string;
    identifier: string;
    detailLabel: string;
    detail: string;
    x: number;
    y: number;
  },
): Promise<void> {
  await palette(page).getByRole("button", { name: kind, exact: true }).click();
  // The new card lands selected, with its fields in Properties.
  const form = properties(page).locator("form");
  await fillVerified(form, [
    { role: "textbox", label: "Name", value: fields.name },
    { role: "textbox", label: "Identifier", value: fields.identifier },
    { role: "textbox", label: fields.detailLabel, value: fields.detail },
    { role: "spinbutton", label: "X", value: String(fields.x) },
    { role: "spinbutton", label: "Y", value: String(fields.y) },
  ]);
  await form.getByLabel("Y", { exact: true }).press("Tab");
}

// Commit an arrow with the two-stage palette tool (R7-c): arm, click the
// source shape, click the target shape. The commit is immediate — no form —
// and lands blank until edited via Properties. The fixture carries no
// relationships, so the deterministic id is "arrow".
async function commitArrow(page: Page, source: string, target: string): Promise<void> {
  await card(page, source).click();
  await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
  await expect(live(page).filter({ hasText: `${NAMES[source]} is the source` })).toBeVisible();
  await card(page, target).click();
  await expect(
    live(page).filter({ hasText: `Arrow added from ${NAMES[source]} to ${NAMES[target]}` }),
  ).toBeVisible();
}

// Fill a committed arrow's label through Properties (the committed arrow is
// selected, so Properties shows it).
async function editArrowLabel(page: Page, label: string): Promise<void> {
  const form = properties(page).locator("form");
  await fillVerified(form, [{ role: "textbox", label: "Label", value: label }]);
  await form.getByRole("textbox", { name: "Label", exact: true }).press("Enter");
}

type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("locator has no bounding box");
  return box;
};
// Screen-space disjointness: a and b do not overlap (the 24px figure-space
// clearance of ADR 0015 dwarfs any stroke width, so screen space agrees).
const disjoint = (a: Box, b: Box): boolean =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("drilling into a component with no code elements activates its empty code diagram (criteria 105-108)", async ({
  page,
}) => {
  await drillToCode(page, "component-g");

  // The empty code diagram is active for editing: its title is the canvas
  // heading, the boundary is labelled with the component, and the hint names
  // the constructs the code palette offers.
  await expect(heading(page, "Component G code")).toBeVisible();
  await expect(scopeLabel(page)).toHaveText("Component G");
  await expect(page.getByText("Add a class, interface, function, type or table")).toBeVisible();

  // The code palette offers exactly the construct kinds.
  for (const kind of ["Interface", "Class", "Function", "Type", "Table"] as const) {
    await expect(palette(page).getByRole("button", { name: kind, exact: true })).toBeVisible();
  }

  // The navigator lists one code diagram for that component, marked current.
  const entry = nav(page).getByRole("button", { name: "Component G code", exact: true });
  await expect(entry).toBeVisible();
  await expect(entry).toHaveAttribute("aria-current", "page");
  await expect(
    nav(page).getByRole("button", { name: "Component G code", exact: true }),
  ).toHaveCount(1);

  // Connected parent components sit outside the code boundary; unrelated
  // components and the earlier system context do not leak into it.
  const boundary = await boxOf(scopeBoundaryRect(page));
  for (const id of ["component-c", "component-f"]) {
    await expect(ghost(page, id)).toBeVisible();
    expect(disjoint(await boxOf(ghost(page, id)), boundary)).toBe(true);
  }
  for (const id of ["component-a", "component-e", "other-system"]) {
    await expect(ghost(page, id)).toHaveCount(0);
  }
});

test("drawing an interface with an operation signature identifies it on the code diagram (criteria 110-113)", async ({
  page,
}) => {
  await drillToCode(page, "component-g");
  await expect(heading(page, "Component G code")).toBeVisible();

  await addCodeConstruct(page, "Interface", {
    name: "Applier",
    identifier: "applier",
    detailLabel: "Operations",
    detail: "apply(value): Result",
    x: 160,
    y: 280,
  });

  // The card identifies the construct (name + Interface kind label) and shows
  // the operation signature.
  await expect(card(page, "applier")).toBeVisible();
  await expect(card(page, "applier")).toContainText("Applier");
  await expect(card(page, "applier")).toContainText("Interface");
  await expect(card(page, "applier")).toContainText("apply(value): Result");
});

test("drawing a class with an attribute shows it alongside the interface (criteria 115-118)", async ({
  page,
}) => {
  await drillToCode(page, "component-g");
  await addCodeConstruct(page, "Interface", {
    name: "Applier",
    identifier: "applier",
    detailLabel: "Operations",
    detail: "apply(value): Result",
    x: 160,
    y: 280,
  });
  await addCodeConstruct(page, "Class", {
    name: "OrderHandler",
    identifier: "order-handler",
    detailLabel: "Attributes",
    detail: "name: String",
    x: 400,
    y: 280,
  });

  await expect(card(page, "applier")).toContainText("Interface");
  await expect(card(page, "applier")).toContainText("apply(value): Result");
  await expect(card(page, "order-handler")).toBeVisible();
  await expect(card(page, "order-handler")).toContainText("OrderHandler");
  await expect(card(page, "order-handler")).toContainText("Class");
  await expect(card(page, "order-handler")).toContainText("name: String");
});

test("connecting the implementing class to its interface draws the implements relationship (criteria 120-123)", async ({
  page,
}) => {
  await drillToCode(page, "component-g");
  await addCodeConstruct(page, "Interface", {
    name: "Applier",
    identifier: "applier",
    detailLabel: "Operations",
    detail: "apply(value): Result",
    x: 160,
    y: 280,
  });
  await addCodeConstruct(page, "Class", {
    name: "OrderHandler",
    identifier: "order-handler",
    detailLabel: "Attributes",
    detail: "name: String",
    x: 400,
    y: 280,
  });

  await commitArrow(page, "order-handler", "applier");
  await expect(arrow(page, "arrow")).toHaveAttribute("aria-label", "OrderHandler to Applier");
  await editArrowLabel(page, "implements");
  // The diagram identifies the class as the implementer and the interface as
  // the target: the arrow names both ends and carries the implements label.
  await expect(arrow(page, "arrow")).toBeVisible();
  await expect(arrow(page, "arrow")).toHaveAttribute(
    "aria-label",
    "OrderHandler to Applier, implements",
  );
  await expect(page.locator('[data-arrow-label="arrow"] .arrow-label')).toContainText("implements");
});

test("double-clicking a component reaches its single code diagram with Class D (criteria 146-150)", async ({
  page,
}) => {
  await drillToCode(page, "component-a");
  await expect(heading(page, "Component A code")).toBeVisible();
  await expect(scopeLabel(page)).toHaveText("Component A");

  await expect(card(page, "class-d")).toBeVisible();
  await expect(card(page, "class-d")).toContainText("Class D");
  await expect(card(page, "class-d")).toContainText("Class");
  await expect(card(page, "class-d")).toContainText("orderId: string");

  // Exactly one code diagram is listed for the component, and it is current.
  await expect(
    nav(page).getByRole("button", { name: "Component A code", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    nav(page).getByRole("button", { name: "Component A code", exact: true }),
  ).toHaveCount(1);
});

test("edits a code shape name in place without changing its signature or identity", async ({
  page,
}) => {
  await drillToCode(page, "component-a");
  const shape = card(page, "class-d");
  await shape.locator(".card-name").first().dblclick();
  const name = page.getByRole("textbox", { name: "Edit shape name", exact: true });
  await name.fill("Order snapshot");
  await name.press("Enter");
  await expect(shape.locator(".card-name")).toHaveText("Order snapshot");
  await expect(shape).toContainText("orderId: string");
});

test("designing an interface before implementing the component shows Class B implementing Interface B (criteria 152-157)", async ({
  page,
}) => {
  await drillToCode(page, "component-c");
  await expect(heading(page, "Component C code")).toBeVisible();

  // The pre-authored constructs render with their detail.
  await expect(card(page, "class-b")).toContainText("Class B");
  await expect(card(page, "class-b")).toContainText("Class");
  await expect(card(page, "class-b")).toContainText("value: number");
  await expect(card(page, "interface-b")).toContainText("Interface B");
  await expect(card(page, "interface-b")).toContainText("Interface");
  await expect(card(page, "interface-b")).toContainText("apply(value): Result");

  // The architect connects the implementing class to its interface.
  await commitArrow(page, "class-b", "interface-b");
  await editArrowLabel(page, "implements");
  await expect(arrow(page, "arrow")).toHaveAttribute(
    "aria-label",
    "Class B to Interface B, implements",
  );
});

test("a relational design identifies the two tables, their keys, and the relationship (criteria 159-163)", async ({
  page,
}) => {
  await drillToCode(page, "component-e");
  await expect(heading(page, "Component E code")).toBeVisible();

  // The two tables render with their columns and keys.
  await expect(card(page, "table-a")).toContainText("TableA");
  await expect(card(page, "table-a")).toContainText("Table");
  await expect(card(page, "table-a")).toContainText("id (PK)");
  await expect(card(page, "table-b")).toContainText("TableB");
  await expect(card(page, "table-b")).toContainText("Table");
  await expect(card(page, "table-b")).toContainText("parent_id");

  // The architect relates TableB.parent_id to TableA.id.
  await commitArrow(page, "table-b", "table-a");
  await editArrowLabel(page, "foreign key");
  await expect(arrow(page, "arrow")).toHaveAttribute("aria-label", "TableB to TableA, foreign key");
});

test("adding a function with its signature shows it beside the type Result (criteria 165-168)", async ({
  page,
}) => {
  await drillToCode(page, "component-f");
  await expect(heading(page, "Component F code")).toBeVisible();

  // The pre-authored type renders with its definition.
  await expect(card(page, "type-result")).toContainText("Result");
  await expect(card(page, "type-result")).toContainText("Type");
  await expect(card(page, "type-result")).toContainText("value: number");

  // The architect adds the function transform(value): Result.
  await addCodeConstruct(page, "Function", {
    name: "transform",
    identifier: "transform",
    detailLabel: "Signature",
    detail: "value: Result",
    x: 200,
    y: 310,
  });
  await expect(card(page, "transform")).toBeVisible();
  await expect(card(page, "transform")).toContainText("transform");
  await expect(card(page, "transform")).toContainText("Function");
  await expect(card(page, "transform")).toContainText("value: Result");
  // The type still renders beside the new function.
  await expect(card(page, "type-result")).toBeVisible();
});

test("the code palette has five distinct icons and cards reuse the matching badge", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true }),
  );
  await page.goto("/");
  await drillToCode(page, "component-a");
  const icons = await Promise.all(
    ["Class", "Interface", "Function", "Type", "Table"].map(async (name) => {
      const glyph = palette(page)
        .getByRole("button", { name, exact: true })
        .locator(".palette-glyph");
      await expect(glyph).toBeVisible();
      await expect(glyph).toHaveAttribute("aria-hidden", "true");
      return glyph.locator("svg").innerHTML();
    }),
  );
  expect(new Set(icons).size).toBe(5);
  const existingClass = card(page, "class-d");
  const glyph = existingClass.locator('[data-code-glyph="class"] path');
  await expect(glyph).toBeVisible();
  await expect(glyph).toHaveAttribute(
    "d",
    (await palette(page)
      .getByRole("button", { name: "Class", exact: true })
      .locator("svg path")
      .getAttribute("d"))!,
  );
  await expect(existingClass.locator(".card-kind")).toHaveText("<<Class>>");

  const menu = await openFileExport(page);
  await menu.getByRole("menuitem", { name: "Diagram…", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Export diagram", exact: true });
  await form.getByRole("combobox", { name: "Format", exact: true }).selectOption("svg");
  await form.getByRole("button", { name: "Prepare export", exact: true }).click();
  const download = page.waitForEvent("download");
  await form.getByRole("button", { name: "Save export…", exact: true }).click();
  const svg = await readFile(await (await download).path(), "utf8");
  expect(svg).toContain('data-code-glyph="class"');
  expect(svg).toContain((await glyph.getAttribute("d"))!);
});
