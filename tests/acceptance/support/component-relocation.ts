import { expect, type Page } from "@playwright/test";

export const diagramHeading = (page: Page, title: string) =>
  page.getByRole("heading", { name: title, exact: true });
export const card = (page: Page, id: string) => page.locator(`[data-element="${id}"]`);
export const moveDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Move Component C", exact: true });

export async function enterSource(page: Page) {
  await card(page, "system-a").dblclick();
  await expect(diagramHeading(page, "System A containers")).toBeVisible();
  await card(page, "application-c").dblclick();
  await expect(diagramHeading(page, "Application C components")).toBeVisible();
}

export async function chooseDestination(page: Page, keyboard = false) {
  const component = card(page, "component-c");
  if (keyboard) await component.press("Shift+F10");
  else await component.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to another container…" }).click();
  const dialog = moveDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Destination container").selectOption("application-d");
  return dialog;
}

export async function verifyMoved(page: Page) {
  await expect(diagramHeading(page, "Application D components")).toBeVisible();
  await expect(card(page, "component-c")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-arrow="collaborates"]')).toContainText("Calls collaborator");
  await expect(page.locator('[data-arrow="detail"]')).toContainText(/Writes to\s*Data Store B/);
  await card(page, "component-c")
    .locator("rect.card")
    .first()
    .dblclick({ position: { x: 10, y: 12 } });
  await expect(diagramHeading(page, "Component C code")).toBeVisible();
  await expect(card(page, "class-c")).toBeVisible();
}
