import { expect, test, type Locator, type Page } from "@playwright/test";
import { card, drawing, heading, navigator } from "./support/shared-facts";
import { installWire, wireBaseline } from "./support/model-wire";

const creationCommands = ["New landscape…", "New dynamic diagram…", "New deployment diagram…"];

async function rightPressFromOtherFocus(row: Locator, prior: Locator) {
  await prior.focus();
  await expect(prior).toBeFocused();
  const { x, y, width, height } = (await row.boundingBox())!;
  await row.evaluate(
    (element, point) =>
      element.dispatchEvent(
        new MouseEvent("contextmenu", {
          button: 2,
          clientX: point.x,
          clientY: point.y,
          bubbles: true,
          cancelable: true,
        }),
      ),
    { x: x + width / 2, y: y + height / 2 },
  );
  return { x: x + width / 2, y: y + height / 2 };
}

async function expectClamped(page: Page, menu: Locator, anchor: { x: number; y: number }) {
  const menuRect = (await menu.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(menuRect.x).toBeGreaterThanOrEqual(0);
  expect(menuRect.y).toBeGreaterThanOrEqual(0);
  expect(menuRect.x + menuRect.width).toBeLessThanOrEqual(width);
  expect(menuRect.y + menuRect.height).toBeLessThanOrEqual(height);
  expect(Math.abs(menuRect.x - anchor.x)).toBeLessThanOrEqual(menuRect.width + 8);
  expect(Math.abs(menuRect.y - anchor.y)).toBeLessThanOrEqual(menuRect.height + 8);
}

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
});

test("wide pointer and keyboard menus return focus to the invoking drawing row", async ({
  page,
}) => {
  const dock = navigator(page);
  const row = dock.getByRole("button", { name: "Landscape A", exact: true });
  const prior = dock.getByRole("button", { name: "Landscape B", exact: true });
  const base = await wireBaseline(page);
  const pointer = await rightPressFromOtherFocus(row, prior);
  const menu = page.getByRole("menu", { name: "Diagram Landscape A" });
  await expect(menu.getByRole("menuitem", { name: "Rename…", exact: true })).toBeFocused();
  await expect(menu.getByRole("menuitem")).toHaveText(["Rename…", "Delete"]);
  await expectClamped(page, menu, pointer);
  if (process.env.ARCHIE_71_SCREENSHOT) {
    await page.screenshot({ path: process.env.ARCHIE_71_SCREENSHOT });
  }
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(row).toBeFocused();
  await row.press("Shift+F10");
  await expect(menu.getByRole("menuitem", { name: "Rename…", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  expect(await wireBaseline(page)).toEqual(base);
});

test("narrow right-click and Shift+F10 close one layer at a time", async ({ page }) => {
  await page.setViewportSize({ width: 680, height: 760 });
  const toggle = page.getByRole("button", { name: "Navigator", exact: true });
  await toggle.click();
  const dialog = page.getByRole("dialog", { name: "Drawings", exact: true });
  const row = dialog.getByRole("button", { name: "Landscape A", exact: true });
  const prior = dialog.getByRole("button", { name: "Landscape B", exact: true });
  const base = await wireBaseline(page);
  const pointer = await rightPressFromOtherFocus(row, prior);
  const menu = dialog.getByRole("menu", { name: "Diagram Landscape A" });
  await expect(menu.getByRole("menuitem", { name: "Rename…", exact: true })).toBeFocused();
  await expectClamped(page, menu, pointer);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(row).toBeFocused();
  await row.click({ button: "right" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await row.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(toggle).toBeFocused();
  expect(await wireBaseline(page)).toEqual(base);
});

test("structural branches open their owned view when placement is unavailable", async ({
  page,
}) => {
  const dock = navigator(page);
  const branch = dock.getByRole("button", { name: "System B", exact: true });
  await branch.press("ContextMenu");
  const menu = page.getByRole("menu", { name: "Diagram System B containers" });
  await expect(menu.getByRole("menuitem", { name: "Open diagram", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page, "System B containers")).toBeVisible();
  await expect(menu).toBeHidden();
  await expect(branch).toBeFocused();
});

test("a navigator click selects a depiction where it is; a double-click opens its structural home", async ({
  page,
}) => {
  await drawing(page, "Landscape A");
  const dock = navigator(page);
  const branch = dock.getByRole("button", { name: "System B", exact: true });
  const base = await wireBaseline(page);
  await branch.click();
  await expect(heading(page, "Landscape A")).toBeVisible();
  await expect(card(page, "system-b")).toHaveAttribute("aria-pressed", "true");
  await expect(branch).toHaveAttribute("aria-pressed", "true");
  await branch.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Element System B" });
  await expect(menu.getByRole("menuitem", { name: "Locate on this drawing" })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "Add to this drawing" })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "Remove from diagram" })).toBeVisible();
  await page.keyboard.press("Escape");
  await branch.dblclick();
  await expect(heading(page, "System context")).toBeVisible();
  await expect(card(page, "system-b")).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "system-b")).toBeFocused();
  expect(await wireBaseline(page)).toEqual(base);
});

test("narrow navigator leaves an absent element alone until an explicit parent open", async ({
  page,
}) => {
  await drawing(page, "Landscape B");
  await page.setViewportSize({ width: 680, height: 760 });
  await page.getByRole("button", { name: "Navigator", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Drawings", exact: true });
  const branch = dialog.getByRole("button", { name: "System C", exact: true });
  await branch.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(page.locator(".canvas-title")).toHaveText("Landscape B");
  await expect(branch).toHaveAttribute("aria-pressed", "false");
  await branch.press("Shift+Enter");
  await expect(dialog).toBeHidden();
  await expect(heading(page, "System context")).toBeVisible();
  await expect(card(page, "system-c")).toBeFocused();
});

test("navigator background and context row offer model-level creation", async ({ page }) => {
  const dock = navigator(page);
  await dock.click({ button: "right", position: { x: 6, y: 6 } });
  const menu = page.getByRole("menu", { name: "Model navigator" });
  await expect(menu.getByRole("menuitem")).toHaveText(creationCommands);
  await menu.getByRole("menuitem", { name: "New landscape…" }).click();
  const landscape = page.getByRole("dialog", { name: "New landscape" });
  await landscape.getByLabel("Landscape name").fill("Navigator landscape");
  await landscape.getByRole("button", { name: "Create", exact: true }).click();
  await expect(heading(page, "Navigator landscape")).toBeVisible();

  const row = dock.getByRole("button", { name: "System context", exact: true });
  await row.press("Shift+F10");
  const rowMenu = page.getByRole("menu", { name: "Diagram System context" });
  await expect(rowMenu.getByRole("menuitem")).toHaveText(["Open diagram", ...creationCommands]);
  await page.keyboard.press("ArrowUp");
  await expect(rowMenu.getByRole("menuitem", { name: "New deployment diagram…" })).toBeFocused();
  await page.keyboard.press("Enter");
  const deployment = page.getByRole("dialog", { name: "New deployment diagram" });
  await expect(deployment.getByLabel("Environment name")).toBeFocused();
  await deployment.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(row).toBeFocused();
  await expect(heading(page, "Navigator landscape")).toBeVisible();
});

test("the narrow navigator opens creation by keyboard and restores focus on cancel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 680, height: 760 });
  const toggle = page.getByRole("button", { name: "Navigator", exact: true });
  await toggle.click();
  const navigatorDialog = page.getByRole("dialog", { name: "Drawings" });
  const surface = navigatorDialog.getByRole("group", { name: "Model navigator" });
  await surface.press("Shift+F10");
  let menu = navigatorDialog.getByRole("menu", { name: "Model navigator" });
  await expect(menu.getByRole("menuitem")).toHaveText(creationCommands);
  await menu.getByRole("menuitem", { name: "New dynamic diagram…" }).click();
  const dynamic = page.getByRole("dialog", { name: "New dynamic diagram" });
  await expect(dynamic.getByLabel("Diagram name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dynamic).toBeHidden();
  await expect(navigatorDialog).toBeVisible();
  await expect(surface).toBeFocused();
  await navigatorDialog.getByRole("heading", { name: "Drawings" }).click({ button: "right" });
  menu = navigatorDialog.getByRole("menu", { name: "Model navigator" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "New dynamic diagram…" }).click();
  await dynamic.getByLabel("Diagram name").fill("Navigator sequence");
  await dynamic.getByRole("radio", { name: "Sequence (lifelines)" }).check();
  await dynamic.getByRole("button", { name: "Create", exact: true }).click();
  await expect(navigatorDialog).toBeHidden();
  await expect(heading(page, "Navigator sequence")).toBeVisible();
});

test("container and component drawing rows offer Dynamic but not Landscape or Deployment", async ({
  page,
}) => {
  const dock = navigator(page);
  await dock.getByRole("button", { name: "Expand System B", exact: true }).click();
  await dock.getByRole("button", { name: "Expand Application A", exact: true }).click();

  for (const title of ["System B containers", "Application A components"]) {
    const row = dock.getByRole("button", { name: title, exact: true });
    await row.click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Diagram " + title, exact: true });
    await expect(menu.getByRole("menuitem")).toHaveText(["Open diagram", "New dynamic diagram…"]);
    await menu.getByRole("menuitem", { name: "New dynamic diagram…" }).click();
    const form = page.getByRole("dialog", { name: "New dynamic diagram" });
    await expect(form.getByLabel("Diagram name")).toBeFocused();
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(row).toBeFocused();
  }

  await dock.getByRole("button", { name: "System B", exact: true }).click({ button: "right" });
  await expect(
    page.getByRole("menu", { name: "Diagram System B containers" }).getByRole("menuitem"),
  ).toHaveText(["Open diagram"]);
});
