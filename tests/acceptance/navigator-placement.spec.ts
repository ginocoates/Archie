import { expect, test, type Page } from "@playwright/test";
import { openNavigatorCreateForm } from "./support/canvas-menu";
import {
  navigatorElement,
  placeFromNavigator,
  revealNavigatorElement,
} from "./support/place-existing";
import { editSettled, installWire, wireBaseline } from "./support/model-wire";

test("a model navigator drag records the release coordinate without duplicating a reference", async ({
  page,
}) => {
  await openContext(page);
  await page.locator('[data-element="system-a"]').dblclick();
  await page.locator('[data-element="application-a"]').dblclick();
  await expect(page.getByRole("heading", { name: "Application A components" })).toBeVisible();
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  await page.setViewportSize({ width: 1050, height: 740 });
  await canvas.evaluate((el) => (el.scrollLeft = 135));
  await expect.poll(() => canvas.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const offset = { x: 260, y: 215 };
  const expected = await canvas.evaluate((el, delta) => {
    const rect = el.getBoundingClientRect();
    const svg = el.querySelector<SVGSVGElement>("svg.drawing")!;
    const p = new DOMPoint(
      rect.x + el.clientLeft + delta.x,
      rect.y + el.clientTop + delta.y,
    ).matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: Math.round(p.x), y: Math.round(p.y) };
  }, offset);
  const row = page
    .getByRole("complementary", { name: "Model navigator" })
    .locator('button[data-nav-element="system-b"]')
    .first();
  const before = await wireBaseline(page);
  await row.dragTo(canvas, { targetPosition: offset });
  const result = await editSettled(page, before, (intent) => intent.type === "placeExisting");
  expect(result.intent).toMatchObject({ elementId: "system-b", position: expected });
  await expect(canvas.locator('[data-element="system-b"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status").filter({ hasText: "Placed System B" })).toHaveCount(1);
  const alreadyPlaced = await wireBaseline(page);
  await row.dragTo(canvas, { targetPosition: { x: 190, y: 165 } });
  await expect(page.getByRole("status").filter({ hasText: "Selected System B" })).toHaveCount(1);
  expect(await wireBaseline(page)).toEqual(alreadyPlaced);
  await expect(canvas.locator('[data-element="system-b"]')).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Place existing…", exact: true })).toHaveCount(0);
});

async function openContext(page: Page) {
  await installWire(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
}

for (const method of ["drag", "add"] as const) {
  test(`a Container placed by navigator ${method} stays outside the Component scope`, async ({
    page,
  }) => {
    await openContext(page);
    const canvas = page.getByLabel("Drawing canvas", { exact: true });
    await canvas.locator('[data-element="system-a"]').dblclick();
    await canvas.locator('[data-element="application-a"]').dblclick();
    await expect(page.getByRole("heading", { name: "Application A components" })).toBeVisible();
    const creation = await wireBaseline(page);
    await page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Component", exact: true })
      .click();
    await editSettled(page, creation, (intent) => intent.type === "addElement");
    await expect(canvas.locator('[data-element="component"]')).toBeVisible();
    const parts = canvas.locator(".scope-boundary:not(.parent-scope-boundary) rect");
    const baseline = await wireBaseline(page);
    if (method === "drag") {
      const region = (await parts.boundingBox())!;
      const viewport = (await canvas.boundingBox())!;
      const target = {
        x: region.x + region.width / 2 - viewport.x,
        y: region.y + region.height / 2 - viewport.y,
      };
      await navigatorElement(page, "data-store-a").dragTo(canvas, { targetPosition: target });
    } else {
      await placeFromNavigator(page, "data-store-a");
    }
    const change = await editSettled(page, baseline, (intent) => intent.type === "placeExisting");
    const model = change.reply.view.model!;
    expect(
      model.diagrams.find((d) => d.id === "components-application-a")?.placements,
    ).toContainEqual(expect.objectContaining({ element: "data-store-a", reference: true }));
    const boxes = await canvas.evaluate((viewport) => {
      const rect = (query: string) => {
        const { x, y, width, height } = viewport
          .querySelector<SVGGraphicsElement>(query)!
          .getBBox();
        return { x, y, right: x + width, bottom: y + height };
      };
      return {
        boundary: rect(".scope-boundary:not(.parent-scope-boundary) rect"),
        owned: rect('[data-element="component"] rect.card'),
        reference: rect('[data-element="data-store-a"] .card'),
      };
    });
    const { boundary, owned, reference } = boxes;
    expect(owned.x).toBeGreaterThanOrEqual(boundary.x);
    expect(owned.right).toBeLessThanOrEqual(boundary.right);
    expect(owned.y).toBeGreaterThanOrEqual(boundary.y);
    expect(owned.bottom).toBeLessThanOrEqual(boundary.bottom);
    expect(
      reference.right <= boundary.x ||
        reference.x >= boundary.right ||
        reference.bottom <= boundary.y ||
        reference.y >= boundary.bottom,
    ).toBe(true);
    const tree = page.getByRole("list", { name: "Model drawings", exact: true });
    await expect(tree.locator('[data-nav-element="data-store-a"]')).toHaveCount(1);
    const referenceRow = tree
      .getByRole("list", { name: "References", exact: true })
      .locator('[data-nav-reference="data-store-a"]');
    await expect(referenceRow).toBeVisible();
    await referenceRow.click();
    await expect(page.getByRole("heading", { name: "Application A components" })).toBeVisible();
    await expect(canvas.locator('[data-element="data-store-a"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await referenceRow.dblclick();
    await expect(page.getByRole("heading", { name: "System A containers" })).toBeVisible();
    await expect(canvas.locator('[data-element="data-store-a"]')).toBeFocused();
    expect(model.diagrams.find((d) => d.id === "containers-system-a")?.placements).toContainEqual({
      element: "data-store-a",
      x: 520,
      y: 160,
    });
  });
}

test("placing a linked parent element shows the local depiction instead of a duplicate ghost", async ({
  page,
}) => {
  await openContext(page);
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  await canvas.locator('[data-element="system-a"]').dblclick();
  await expect(page.getByRole("heading", { name: "System A containers" })).toBeVisible();
  const ghost = canvas.locator('[data-ghost="system-b"]');
  const local = canvas.locator('[data-element="system-b"]');
  await expect(ghost).toBeVisible();
  const before = await wireBaseline(page);
  await navigatorElement(page, "system-b").dragTo(canvas, { targetPosition: { x: 240, y: 280 } });
  await editSettled(page, before, (intent) => intent.type === "placeExisting");
  await expect(local).toHaveCount(1);
  await expect(ghost).toHaveCount(0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo/ }).click();
  await expect(local).toHaveCount(0);
  await expect(ghost).toBeVisible();
});

test("system context and scoped owner reject the navigator placement action", async ({ page }) => {
  await openContext(page);
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  const source = navigatorElement(page, "system-b");
  await expect(source).toHaveAttribute("draggable", "false");
  const before = await wireBaseline(page);
  await source.dragTo(canvas, { targetPosition: { x: 240, y: 235 } });
  await source.press("Shift+F10");
  await expect(page.getByRole("menu", { name: "Element System B" })).toHaveCount(0);
  expect(await wireBaseline(page)).toEqual(before);
  await canvas.locator('[data-element="system-a"]').dblclick();
  await expect(page.getByRole("heading", { name: "System A containers" })).toBeVisible();
  await expect(navigatorElement(page, "system-a")).toHaveAttribute("draggable", "false");
});

test("each deployment drop adds a distinct replica at its release coordinates", async ({
  page,
}) => {
  await openContext(page);
  await openNavigatorCreateForm(page, "New deployment diagram…");
  const form = page.getByRole("dialog");
  await form.getByLabel("Environment name").fill("Drop deployment");
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Drop deployment" })).toBeVisible();
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  for (const { id, x, y } of [
    { id: "instance", x: 240, y: 220 },
    { id: "instance-2", x: 450, y: 300 },
  ]) {
    const before = await wireBaseline(page);
    const point = await canvas.evaluate(
      (el, { x, y }) => {
        const bounds = el.getBoundingClientRect();
        const svg = el.querySelector<SVGSVGElement>("svg.drawing")!;
        const p = new DOMPoint(
          bounds.x + el.clientLeft + x,
          bounds.y + el.clientTop + y,
        ).matrixTransform(svg.getScreenCTM()!.inverse());
        return { x: Math.round(p.x), y: Math.round(p.y) };
      },
      { x, y },
    );
    await navigatorElement(page, "system-b").dragTo(canvas, { targetPosition: { x, y } });
    const result = await editSettled(page, before, (intent) => intent.type === "addInstance");
    expect(result.intent).toMatchObject({
      instance: { id, element: "system-b", count: 1, ...point },
    });
    await expect(canvas.locator(`[data-instance="${id}"]`)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(canvas.locator("g[data-instance]")).toHaveCount(2);
});

test.describe("narrow touch", () => {
  test.use({ hasTouch: true, viewport: { width: 700, height: 740 } });

  test("the labelled navigator action opens a one-step menu and returns focus to the placed card", async ({
    page,
  }) => {
    await openContext(page);
    const canvas = page.getByLabel("Drawing canvas", { exact: true });
    await canvas.locator('[data-element="system-a"]').dblclick();
    await expect(page.getByRole("heading", { name: "System A containers" })).toBeVisible();
    await page.getByRole("button", { name: "Navigator", exact: true }).tap();
    const drawings = page.getByRole("dialog", { name: "Drawings" });
    const action = drawings.getByRole("button", { name: "Actions for System B", exact: true });
    await action.tap();
    const menu = drawings.getByRole("menu", { name: "Element System B" });
    await expect(menu).toBeVisible();
    const before = await wireBaseline(page);
    await menu.getByRole("menuitem", { name: "Add to this drawing", exact: true }).tap();
    await editSettled(page, before, (intent) => intent.type === "placeExisting");
    await expect(drawings).toHaveCount(0);
    await expect(canvas.locator('[data-element="system-b"]')).toBeFocused();
    await expect(page.getByRole("button", { name: "Place existing…", exact: true })).toHaveCount(0);
  });
});

test("a cancelled drag does not survive navigation away and back", async ({ page }) => {
  await openContext(page);
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  await canvas.locator('[data-element="system-a"]').dblclick();
  await expect(page.getByRole("heading", { name: "System A containers" })).toBeVisible();
  const source = navigatorElement(page, "system-b");
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await source.dispatchEvent("dragstart", { dataTransfer: transfer });
  await expect(canvas).toHaveAttribute("data-navigator-drop", "active");
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: "System Context", exact: true })
    .click();
  await canvas.locator('[data-element="system-a"]').dblclick();
  await expect(page.getByRole("heading", { name: "System A containers" })).toBeVisible();
  await expect(canvas).not.toHaveAttribute("data-navigator-drop", "active");
  const before = await wireBaseline(page);
  const bounds = (await canvas.boundingBox())!;
  await canvas.dispatchEvent("drop", {
    dataTransfer: transfer,
    clientX: bounds.x + 240,
    clientY: bounds.y + 190,
  });
  expect(await wireBaseline(page)).toEqual(before);
  await expect(canvas.locator('[data-element="system-b"]')).toHaveCount(0);
});

test("hiding or narrowing the dock invalidates its active drag", async ({ page }) => {
  await openContext(page);
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  await canvas.locator('[data-element="system-a"]').dblclick();
  await expect(page.getByRole("heading", { name: "System A containers" })).toBeVisible();
  const before = await wireBaseline(page);
  for (const reason of ["hide", "narrow"] as const) {
    const transfer = await page.evaluateHandle(() => new DataTransfer());
    await navigatorElement(page, "system-b").dispatchEvent("dragstart", { dataTransfer: transfer });
    await expect(canvas).toHaveAttribute("data-navigator-drop", "active");
    if (reason === "hide") {
      await page.getByRole("button", { name: "Hide model navigator" }).click();
    } else {
      await page.setViewportSize({ width: 700, height: 760 });
    }
    await expect(canvas).not.toHaveAttribute("data-navigator-drop", "active");
    const bounds = (await canvas.boundingBox())!;
    await canvas.dispatchEvent("drop", {
      dataTransfer: transfer,
      clientX: bounds.x + 220,
      clientY: bounds.y + 180,
    });
    expect(await wireBaseline(page)).toEqual(before);
    if (reason === "hide") {
      await page.getByRole("button", { name: "View", exact: true }).click();
      await page.getByRole("menuitemcheckbox", { name: "Model navigator", exact: true }).click();
    }
  }
});

test("unlisted model elements remain reachable and same names identify distinct records", async ({
  page,
}) => {
  await openContext(page);
  await openNavigatorCreateForm(page, "New dynamic diagram…");
  const form = page.getByRole("dialog");
  await form.getByLabel("Diagram name").fill("Shared participants");
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Shared participants" })).toBeVisible();
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const before = await wireBaseline(page);
    await page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Software system", exact: true })
      .click();
    const result = await editSettled(page, before, (intent) => intent.type === "addElement");
    if (result.intent.type !== "addElement") throw Error("expected an element");
    ids.push(result.intent.element.id);
  }
  const nav = page.getByRole("complementary", { name: "Model navigator" });
  await expect(nav.getByText("Other elements", { exact: true })).toBeVisible();
  for (const id of ids) {
    await expect(navigatorElement(page, id)).toHaveAccessibleName(`Software System (${id})`);
  }
});

test("remove a scoped container reference from the navigator without removing its home or child diagram", async ({
  page,
}) => {
  await openContext(page);
  await page
    .locator('[data-element="system-a"] rect.card')
    .first()
    .dblclick({ position: { x: 10, y: 12 } });
  await page
    .locator('[data-element="application-a"] rect.card')
    .first()
    .dblclick({ position: { x: 10, y: 12 } });
  await expect(page.getByRole("heading", { name: "Application A components" })).toBeVisible();
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  const dock = page.getByRole("complementary", { name: "Model navigator" });
  const source = await revealNavigatorElement(page, "application-b");
  const before = await wireBaseline(page);
  await source.dragTo(canvas, {
    targetPosition: { x: 240, y: 240 },
  });
  const placed = await editSettled(page, before, (intent) => intent.type === "placeExisting");
  const model = placed.reply.view.model!;
  const view = model.diagrams.find((item) => item.title === "Application A components")!;
  const otherDrawings = model.diagrams.filter((item) => item.id !== view.id);
  expect(view.placements.find((item) => item.element === "application-b")?.reference).toBe(true);
  expect(otherDrawings.some((item) => item.scope?.element === "application-b")).toBe(true);
  // Placement hands focus to the new card on the next paint. Let that
  // handoff finish before opening a menu from its Navigator reference.
  await expect(canvas.locator('[data-element="application-b"]')).toBeFocused();
  const reference = dock.locator('button[data-nav-reference="application-b"]');
  const removalBaseline = await wireBaseline(page);
  await reference.focus();
  await expect(reference).toBeFocused();
  await reference.press("Shift+F10");
  await page
    .getByRole("menu", { name: "Element Application B", exact: true })
    .getByRole("menuitem", { name: "Remove from diagram", exact: true })
    .click();
  const removed = await editSettled(
    page,
    removalBaseline,
    (intent) => intent.type === "removeDepiction",
  );
  expect(removed.intent).toMatchObject({ elementId: "application-b", diagramId: view.id });
  expect(removed.reply.view.model?.diagrams.filter((item) => item.id !== view.id)).toEqual(
    otherDrawings,
  );
  expect(removed.reply.view.model?.elements).toEqual(model.elements);
  expect(removed.reply.view.model?.relationships).toEqual(model.relationships);
  await expect(reference).toHaveCount(0);
  await expect(navigatorElement(page, "application-b")).toBeFocused();
  await expect(canvas.locator('[data-element="application-b"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Undo Remove Application B from drawing" }).click();
  await expect(reference).toBeVisible();
  await expect(canvas.locator('[data-element="application-b"]')).toHaveCount(1);
});
