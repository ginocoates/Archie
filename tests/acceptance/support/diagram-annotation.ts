import { expect, type Page } from "@playwright/test";

export async function addDiagramKey(page: Page) {
  const key = page.getByRole("region", { name: "Diagram key", exact: true });
  if (!(await key.isVisible())) {
    await page.getByRole("button", { name: "Diagram key", exact: true }).click();
  }
  await expect(key).toBeVisible();
}

export async function removeDiagramKey(page: Page) {
  const key = page.getByRole("region", { name: "Diagram key", exact: true });
  await key.press("Shift+F10");
  await page
    .getByRole("menu", { name: "Diagram key", exact: true })
    .getByRole("menuitem", { name: "Remove from diagram", exact: true })
    .click();
  await expect(key).toHaveCount(0);
}
