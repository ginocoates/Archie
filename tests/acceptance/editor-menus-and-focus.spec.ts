import {
  navigatorElement,
  openPlacementMenu,
  placeFromNavigator,
  revealNavigatorElement,
} from "./support/place-existing";
import { expect, test, type Locator, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  await expect(page.locator('[data-element="system-a"]')).toBeVisible();
});

async function openNavigator(page: Page) {
  // The menu bar is [File][Edit][View], so the narrow-only Navigator toggle
  // is focused directly rather than reached by Tab.
  const toggle = page.getByRole("button", { name: "Navigator", exact: true });
  await toggle.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Drawings" });
  await expect(dialog).toBeVisible();
  return { toggle, dialog };
}

for (const action of ["Escape", "Close"] as const) {
  test(`Navigator returns focus to its button after ${action}`, async ({ page }) => {
    const { toggle, dialog } = await openNavigator(page);
    if (action === "Escape") await page.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: "Close", exact: true }).press("Enter");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Person", exact: true })).toBeFocused();
  });
}

test("the File menu renders on the web surface with New Model, Open…, Save and Save As…", async ({
  page,
}) => {
  // Bug #73: the browser port exposes files but no library, so the File menu
  // gate accepts either capability. The four file commands are present; Open
  // Recent stays absent without a library.
  const file = page.getByRole("button", { name: "File", exact: true });
  await expect(file).toBeVisible();
  await file.click();
  const menu = page.getByRole("menu", { name: "File" });
  await expect(menu).toBeVisible();
  for (const label of ["New Model", "Open…", "Save", "Save As…"])
    await expect(menu.getByRole("menuitem", { name: label, exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Open Recent", exact: true })).toHaveCount(0);
});

test("choosing a drawing focuses its heading, then Tab reaches the canvas", async ({ page }) => {
  const { dialog } = await openNavigator(page);
  // Exact name: the navigator entry also carries Rename/Delete action buttons
  // whose accessible names contain the drawing title ("Rename Second drawing"),
  // so a loose match is a strict-mode violation.
  await dialog.getByRole("button", { name: "Second drawing", exact: true }).press("Enter");
  const title = page.getByRole("heading", { name: "Second drawing", exact: true });
  await expect(dialog).toBeHidden();
  await expect(title).toBeVisible();
  await expect(title).toBeFocused();
  // R7-d / M2: the canvas-title heading is the nav-focus target and renders
  // after the narrow toolbar, so Tab now moves into the drawing canvas.
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Drawing canvas", { exact: true })).toBeFocused();
});

function cardBounds(canvas: Locator, id: string) {
  return canvas.evaluate((port, id) => {
    const card = port.querySelector(`[data-element="${CSS.escape(id)}"] rect.card`);
    if (!card) throw new Error(`Missing canvas card: ${id}`);
    const rect = card.getBoundingClientRect();
    const frame = port.getBoundingClientRect();
    const left = frame.left + port.clientLeft;
    const top = frame.top + port.clientTop;
    return {
      drawingX: card.getAttribute("x"),
      drawingY: card.getAttribute("y"),
      cardLeft: rect.left,
      cardTop: rect.top,
      viewportRight: left + port.clientWidth,
      viewportBottom: top + port.clientHeight,
      fullyVisible:
        rect.width > 0 &&
        rect.height > 0 &&
        rect.left >= left - 1 &&
        rect.right <= left + port.clientWidth + 1 &&
        rect.top >= top - 1 &&
        rect.bottom <= top + port.clientHeight + 1,
    };
  }, id);
}

// #58 r7 removed "Place existing…" from the context palette surfaces, so the
// Locate and cancel journeys run on the fixture's landscape "Second drawing"
// instead of System context. Seeding System A there at the exact coordinates
// System context holds carries every offscreen-coordinate expectation over
// unchanged: the scene frames, card counts and edge checks are identical.
async function openSecondDrawing(page: Page) {
  const { dialog } = await openNavigator(page);
  // Exact name: the navigator entry also carries Rename/Delete action buttons
  // whose accessible names contain the drawing title ("Rename Second drawing"),
  // so a loose match is a strict-mode violation.
  await dialog.getByRole("button", { name: "Second drawing", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Second drawing", exact: true })).toBeVisible();
}

async function seedSecondDrawing(page: Page) {
  await openSecondDrawing(page);
  await placeFromNavigator(page, "system-a");
  await expect(page.locator('[data-element="system-a"]')).toBeFocused();

  const properties = page.getByRole("complementary", { name: "Properties", exact: true });
  const x = properties.getByLabel("X", { exact: true });
  const y = properties.getByLabel("Y", { exact: true });
  await x.fill("320");
  await y.fill("200");
  await expect(x).toHaveValue("320");
  await expect(y).toHaveValue("200");
  await properties.getByLabel("Y", { exact: true }).press("Tab");
  await expect(properties.locator("form")).toHaveAttribute("aria-busy", "false");
  await expect(properties.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
  await expect(page.locator('[data-element="system-a"]')).toBeVisible();
}

for (const { name, x, y, target, other } of [
  { name: "right of the viewport", x: 1500, y: 274, target: "person", other: "system-a" },
  {
    name: "right and below with a negative drawing origin",
    x: -680,
    y: -720,
    target: "system-a",
    other: "person",
  },
]) {
  test(`Locate reveals the card ${name} and focuses it`, async ({ page }) => {
    await seedSecondDrawing(page);
    // Click-to-place (#8): Enter on Person adds it immediately at the viewport
    // centre with its default name — no editor dialog — selected and focused.
    await page.getByRole("button", { name: "Person", exact: true }).press("Enter");
    const canvas = page.getByLabel("Drawing canvas", { exact: true });
    const added = canvas.locator('[data-element="person"]');
    await expect(added).toBeVisible();
    await expect(added).toContainText("Person");
    await expect(added).toBeFocused();
    await expect(added).toHaveAttribute("aria-pressed", "true");
    // The footer status bar renders on the web surface too (archie #73), so
    // the announcement is matched by its sr-only span rather than a bare
    // role query.
    await expect(page.locator('[role="status"].sr-only')).toContainText("Selected Person");
    // The compact inspector moves the new person to the coordinates under test.
    const properties = page.getByRole("complementary", { name: "Properties", exact: true });
    await properties.getByLabel("X", { exact: true }).fill(String(x));
    await properties.getByLabel("Y", { exact: true }).fill(String(y));
    await properties.getByLabel("Y", { exact: true }).press("Tab");
    await expect(properties.locator("form")).toHaveAttribute("aria-busy", "false");
    await expect(properties.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
    // The canvas cards are the selection surface: focus lands on the card
    // itself, and Enter/Space on a card selects it.
    const item = canvas.locator(`[data-element="${target}"]`);
    const otherCard = canvas.locator(`[data-element="${other}"]`);
    const cards = canvas.locator("[data-element]");
    await expect(cards).toHaveCount(2);
    await otherCard.press("Enter");
    await expect(item).toHaveAttribute("aria-pressed", "false");
    await canvas.evaluate((el) => el.scrollTo(0, 0));
    const before = await cardBounds(canvas, target);
    expect(before.cardLeft, "Target must start beyond the right edge").toBeGreaterThan(
      before.viewportRight,
    );
    if (y < 0) expect(before.cardTop).toBeGreaterThan(before.viewportBottom);

    await (await revealNavigatorElement(page, target)).click();
    await page.keyboard.press("Escape");
    await expect(item).toHaveAttribute("aria-pressed", "true");
    await expect(cards).toHaveCount(2);
    await expect
      .poll(() => cardBounds(canvas, target))
      .toMatchObject({
        drawingX: before.drawingX,
        drawingY: before.drawingY,
        fullyVisible: true,
      });
  });
}

// #58 r7 scoped "Place existing…" to context diagrams, and the narrow palette
// is one of the two surfaces it left: the creation tools stay, the button is
// gone, and nothing new replaces it.
test("the context palette has no Place existing… at narrow width", async ({ page }) => {
  const tools = page.getByRole("group", { name: "Drawing tools" });
  await expect(tools).toBeVisible();
  await expect(tools.getByRole("button", { name: "Person", exact: true })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Software system", exact: true })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Arrow", exact: true })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Place existing…" })).toHaveCount(0);
});

test("dismissing an element menu returns focus and preserves the drawing", async ({ page }) => {
  await seedSecondDrawing(page);
  const row = await revealNavigatorElement(page, "system-a");
  await row.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Element System A", exact: true });
  await expect(menu.getByRole("menuitem", { name: "Remove from diagram" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(row).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("svg [data-element]")).toHaveCount(1);
  await expect(page.locator('[data-element="system-a"]')).toBeVisible();
});

test("Properties commits on blur without Apply and Undo restores the previous name", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Person", exact: true }).press("Enter");
  const properties = page.getByRole("complementary", { name: "Properties", exact: true });
  const name = properties.getByLabel("Name", { exact: true });
  await name.fill("Edited person");
  const edited = page.locator("[data-element]").filter({ hasText: "Edited person" });
  await expect(edited).toHaveCount(0);
  const nextField = properties.getByLabel("Responsibility", { exact: true });
  await nextField.focus();
  await expect(edited).toBeVisible();
  await expect(properties.locator("form")).toHaveAttribute("aria-busy", "false");
  await expect(nextField).toBeFocused();
  await expect(properties.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: "Undo Edit Edited person", exact: true }).press("Enter");
  await expect(edited).toHaveCount(0);
  await expect(page.locator('[data-element="person"] .card-name')).toHaveText("Person");
  await expect(page.locator("[data-element]")).toHaveCount(2);
});
