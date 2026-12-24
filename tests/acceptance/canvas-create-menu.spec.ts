import { expect, test } from "@playwright/test";
import { canvasMenu, drawingCanvas, openNavigatorCreateForm } from "./support/canvas-menu";
import { holdWorkerEdit, installWire, wireBaseline } from "./support/model-wire";

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
});

test("the navigator menu creates all three kinds of drawings and announces them", async ({
  page,
}) => {
  const navigator = page.getByRole("complementary", { name: "Model navigator" });
  await expect(navigator).toBeVisible();
  await expect(navigator.getByRole("button", { name: /^New / })).toHaveCount(0);

  for (const [label, field, title, announcement] of [
    ["New landscape…", "Landscape name", "Retail estate", "Created landscape"],
    ["New dynamic diagram…", "Diagram name", "Checkout flow", "Created dynamic diagram"],
    ["New deployment diagram…", "Environment name", "Production", "Created deployment diagram"],
  ] as const) {
    await openNavigatorCreateForm(page, label);
    const form = page.getByRole("dialog");
    await form.getByLabel(field, { exact: true }).fill(title);
    await form.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: announcement + " " + title }),
    ).toHaveCount(1);
    const row = navigator.getByRole("button", { name: title, exact: true });
    await row.press("Shift+F10");
    const rowMenu = page.getByRole("menu", { name: "Diagram " + title, exact: true });
    await expect(rowMenu.getByRole("menuitem")).toHaveText(["Rename…", "Delete"]);
    await expect(rowMenu.getByRole("menuitem", { name: "Rename…" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(rowMenu).toBeHidden();
    await expect(row).toBeFocused();
  }
});

test("blank canvas never offers diagram creation, by mouse or keyboard", async ({ page }) => {
  const canvas = drawingCanvas(page);
  for (const width of [1200, 700]) {
    await page.setViewportSize({ width, height: 700 });
    await canvas.click({ button: "right", position: { x: 8, y: 8 } });
    await expect(canvasMenu(page)).toHaveCount(0);
    await canvas.press("Shift+F10");
    await expect(canvasMenu(page)).toHaveCount(0);
    await canvas.press("ContextMenu");
    await expect(canvasMenu(page)).toHaveCount(0);
    await expect(
      page.getByRole("menuitem", { name: /^New (landscape|dynamic|deployment)/ }),
    ).toHaveCount(0);
  }
});

test("keyboard focus does not outline the whole canvas", async ({ page }) => {
  const canvas = drawingCanvas(page);
  const titleBorder = page.locator(".canvas-title-hit");
  await canvas.focus();
  await expect(canvas).toBeFocused();
  await expect(canvas).toHaveCSS("outline-style", "none");
  await expect(titleBorder).toHaveCSS("stroke-width", "2px");
  await expect(titleBorder).not.toHaveCSS("stroke", "rgba(0, 0, 0, 0)");

  await page.keyboard.press("Tab");
  await expect(canvas).not.toBeFocused();
  await expect(titleBorder).toHaveCSS("stroke", "rgba(0, 0, 0, 0)");
});

test("right-click on a shape keeps its own menu instead of offering diagram creation", async ({
  page,
}) => {
  await page.locator('[data-element="shop"] .card-name').click({ button: "right" });
  const shapeMenu = page.getByRole("menu", { name: "Shape Shop platform" });
  await expect(shapeMenu.getByRole("menuitem")).toHaveText(["Delete from model…"]);
  await expect(canvasMenu(page)).toHaveCount(0);
});

test("navigator creation cannot interrupt an armed arrow", async ({ page }) => {
  const navigator = page.getByRole("complementary", { name: "Model navigator" });
  const menu = page.getByRole("menu", { name: "Model navigator" });
  const arm = page.getByRole("button", { name: "Arrow", exact: true });
  await arm.click();
  await navigator.press("Shift+F10");
  await expect(menu).toHaveCount(0);
  await expect(arm).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await navigator.press("Shift+F10");
  await expect(menu).toBeVisible();
});

test("pending palette placement cannot turn the previous inspector into a stale edit", async ({
  page,
}) => {
  await holdWorkerEdit(page, "addElement");
  await page.reload();
  const canvas = drawingCanvas(page);
  const shape = canvas.locator('[data-element="shop"]');
  await shape.click();
  const inspector = page.locator(".properties");
  const name = inspector.getByLabel("Name", { exact: true });
  await expect(name).toBeEditable();
  const previousName = await name.inputValue();

  await page.getByRole("button", { name: "Person", exact: true }).click();
  await expect(name).toHaveCount(0);
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(name).toHaveValue("Person");
  await name.fill("New buyer");
  await inspector.getByLabel("Name", { exact: true }).press("Tab");
  await expect(canvas.getByText("New buyer", { exact: true })).toBeVisible();
  await expect(shape).toContainText(previousName);
});

test("Escape cannot cancel an already submitted ordinary Properties edit", async ({ page }) => {
  await holdWorkerEdit(page, "editElement");
  await page.reload();
  const shape = drawingCanvas(page).locator('[data-element="shop"]');
  await shape.click();
  const inspector = page.locator(".properties");
  const name = inspector.getByLabel("Name", { exact: true });
  await name.fill("Updated storefront");
  await inspector.getByLabel("Name", { exact: true }).press("Tab");
  await expect(inspector.locator("form")).toHaveAttribute("aria-busy", "true");
  await page.keyboard.press("Escape");
  await expect(name).toHaveValue("Updated storefront");
  await expect(inspector.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(shape).toContainText("Updated storefront");
  await expect(inspector.locator("form")).toHaveAttribute("aria-busy", "false");
});

test("shape fields commit on blur, leave focus in the next field, and ignore unchanged values", async ({
  page,
}) => {
  const shape = drawingCanvas(page).locator('[data-element="shop"]');
  await shape.click();
  const inspector = page.locator(".properties");
  const name = inspector.getByLabel("Name", { exact: true });
  const initial = await name.inputValue();
  const baseline = await wireBaseline(page);
  await name.press("Tab");
  expect(await wireBaseline(page)).toEqual(baseline);
  await expect(inspector.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);

  await name.fill("The new storefront");
  await expect(shape).not.toContainText("The new storefront");
  await name.press("Tab");
  await expect(shape).toContainText("The new storefront");
  await expect(name).not.toBeFocused();
  await expect(inspector.locator("form")).toHaveAttribute("aria-busy", "false");

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo/ }).click();
  await expect(shape).toContainText(initial);
});

test("duplicate shape identifiers are rejected without changing the model", async ({ page }) => {
  const shape = drawingCanvas(page).locator('[data-element="shop"]');
  await shape.click();
  const inspector = page.locator(".properties");
  const id = inspector.getByLabel("Identifier", { exact: true });
  const baseline = await wireBaseline(page);
  await id.fill("payments");
  await id.press("Tab");
  await expect(id).toHaveValue("shop");
  await expect(inspector).toContainText(/already.*(exists|used)/i);
  expect(await wireBaseline(page)).toEqual(baseline);
});

test("typing into the next shape field while its sibling saves preserves both edits", async ({
  page,
}) => {
  await holdWorkerEdit(page, "editElement");
  await page.reload();
  const shape = drawingCanvas(page).locator('[data-element="shop"]');
  await shape.click();
  const inspector = page.locator(".properties");
  const name = inspector.getByLabel("Name", { exact: true });
  const responsibility = inspector.getByRole("textbox", { name: "Responsibility", exact: true });
  await name.fill("The new storefront");
  await name.press("Tab");
  await expect(inspector.locator("form")).toHaveAttribute("aria-busy", "true");
  await responsibility.fill("Handles new orders");
  await responsibility.press("Tab");
  await page.evaluate(() => {
    const release = window.archieReleaseHeldEdit;
    window.archieReleaseHeldEdit = undefined;
    release?.();
  });
  await expect(shape).toContainText("The new storefront");
  await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(shape).toContainText("Handles new orders");
  await expect(inspector.locator("form")).toHaveAttribute("aria-busy", "false");
});

for (const method of ["pointer", "keyboard", "navigator"] as const) {
  test(`shape selection via ${method} waits for a pending Properties write`, async ({ page }) => {
    await holdWorkerEdit(page, "editElement", "reply");
    await page.reload();
    const canvas = drawingCanvas(page);
    const original = canvas.locator('[data-element="shop"]');
    const target = canvas.locator('[data-element="payments"]');
    const inspector = page.locator(".properties");
    const name = inspector.getByLabel("Name", { exact: true });
    const responsibility = inspector.getByRole("textbox", { name: "Responsibility", exact: true });
    await original.click();
    await name.fill("Renamed storefront");

    if (method === "pointer")
      await target.click(); // Blurs and submits the first edit.
    else if (method === "keyboard") {
      await target.focus();
      await target.press("Enter");
    } else {
      await page.getByRole("button", { name: "Payments provider", exact: true }).click();
    }

    await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
    await expect(name).toHaveCount(0);
    await page.evaluate(() => {
      const release = window.archieReleaseHeldEdit;
      window.archieReleaseHeldEdit = undefined;
      release?.();
    });
    await expect(original).toContainText("Renamed storefront");
    await expect(target).toHaveAttribute("aria-pressed", "true");
    await responsibility.fill("Processes subscriptions");
    await responsibility.press("Tab");
    await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
    await page.evaluate(() => window.archieReleaseHeldEdit?.());
    await expect(target).toContainText("Processes subscriptions");
    await expect(original).not.toContainText("Processes subscriptions");
  });
}

test("the most recent shape selection wins while an edit is pending", async ({ page }) => {
  await holdWorkerEdit(page, "editElement", "reply");
  await page.reload();
  const canvas = drawingCanvas(page);
  const original = canvas.locator('[data-element="shop"]');
  const firstTarget = canvas.locator('[data-element="payments"]');
  const finalTarget = canvas.locator('[data-element="warehouse"]');
  await original.click();
  const name = page.locator(".properties").getByLabel("Name", { exact: true });
  await name.fill("Renamed storefront");
  await firstTarget.click();
  await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
  await finalTarget.click();
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(finalTarget).toHaveAttribute("aria-pressed", "true");
  await expect(firstTarget).toHaveAttribute("aria-pressed", "false");
  await expect(name).toHaveValue("Warehouse");
});

test("a rejected Properties write still hands selection to the requested target", async ({
  page,
}) => {
  await holdWorkerEdit(page, "editElement", "reply");
  await page.reload();
  const canvas = drawingCanvas(page);
  const original = canvas.locator('[data-element="shop"]');
  const target = canvas.locator('[data-element="payments"]');
  const inspector = page.locator(".properties");
  await original.click();
  const name = inspector.getByLabel("Name", { exact: true });
  await name.fill("Renamed storefront");
  await name.press("Tab");
  await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
  await inspector.getByLabel("Identifier", { exact: true }).fill("payments");
  await target.click();
  await expect(name).toHaveCount(0);
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await expect(original).toHaveAttribute("aria-pressed", "false");
  await expect(inspector.getByLabel("Identifier", { exact: true })).toHaveValue("payments");
  await expect(inspector).toContainText(/already.*(exists|used)/i);
});

test("shape lists commit without leaving focus", async ({ page }) => {
  await drawingCanvas(page).locator('[data-element="shop"]').dblclick();
  const shape = drawingCanvas(page).locator('[data-element="api"]');
  await shape.click();
  const inspector = page.locator(".properties");
  await inspector
    .getByRole("combobox", { name: "Text alignment", exact: true })
    .selectOption("right");
  await expect(shape.locator("text").first()).toHaveAttribute("text-anchor", "end");
});
