import { expect, type Page } from "@playwright/test";

export function navigatorElement(page: Page, id: string) {
  return page.locator(`button[data-nav-element="${id}"]:visible`).first();
}

export async function revealNavigatorElement(page: Page, id: string) {
  const dock = page.getByRole("complementary", { name: "Model navigator" });
  if (!(await dock.isVisible())) {
    const navigator = page.getByRole("dialog", { name: "Drawings", exact: true });
    if (!(await navigator.isVisible())) {
      await page.getByRole("button", { name: "Navigator", exact: true }).click();
    }
  }
  const row = navigatorElement(page, id);
  const collapsed = page.locator('button.nav-branch-toggle[aria-expanded="false"]:visible');
  // Tests express the reference by ID. Real users expand the named branch.
  while (!(await row.isVisible()) && (await collapsed.first().isVisible())) {
    await collapsed.first().click();
  }
  return row;
}

export async function openPlacementMenu(page: Page, id: string) {
  await (await revealNavigatorElement(page, id)).press("Shift+F10");
  const menu = page.getByRole("menu", { name: /^Element / });
  await expect(menu).toBeVisible();
  return menu;
}

export async function placeFromNavigator(
  page: Page,
  id: string,
  action: "Add to this drawing" | "Add instance to this drawing" = "Add to this drawing",
) {
  const menu = await openPlacementMenu(page, id);
  await menu.getByRole("menuitem", { name: action, exact: true }).press("Enter");
  await expect(menu).toHaveCount(0);
}

export async function placeExisting(page: Page, id: string, at?: { x: number; y: number }) {
  await placeFromNavigator(page, id);
  await expect(page.locator(`svg [data-element="${id}"]`)).toHaveAttribute("aria-pressed", "true");
  if (!at) return;

  // The keyboard action places centrally. Older scenarios needing authored
  // geometry set it through Properties after placement, not inside a picker.
  const panel = page.getByRole("complementary", { name: "Model navigator" }).locator(".properties");
  const form = panel.locator("form");
  const x = form.getByLabel("X", { exact: true });
  const y = form.getByLabel("Y", { exact: true });
  await x.fill(String(at.x));
  await y.fill(String(at.y));
  await expect(x).toHaveValue(String(at.x));
  await expect(y).toHaveValue(String(at.y));
  await form.getByLabel("Y", { exact: true }).press("Tab");
  await expect(form).toHaveAttribute("aria-busy", "false");
  await expect(page.locator(`svg [data-element="${id}"]`)).toHaveAttribute("aria-pressed", "true");
}
