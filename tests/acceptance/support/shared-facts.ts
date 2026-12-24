import { expect, type Page } from "@playwright/test";

export const heading = (page: Page, title: string) =>
  page.getByRole("heading", { name: title, exact: true });
export const navigator = (page: Page) =>
  page.getByRole("complementary", { name: "Model navigator" });
export const properties = (page: Page) => navigator(page).locator(".properties");
export const card = (page: Page, id: string) =>
  page.locator(`svg [data-element="${id}"]:not([data-instance])`);
export const drawing = async (page: Page, name: string) => {
  await navigator(page).getByRole("button", { name, exact: true }).click();
  await expect(heading(page, name)).toBeVisible();
};

export async function editSharedApplication(page: Page) {
  await card(page, "system-a")
    .locator("rect.card")
    .first()
    .dblclick({ position: { x: 10, y: 12 } });
  await expect(heading(page, "System A containers")).toBeFocused();
  await card(page, "container-b").press("Enter");
  const pane = properties(page);
  for (const [label, value] of [
    ["Name", "Container B"],
    ["Technology", "Technology A"],
    ["Responsibility", "Handles requests and responses"],
  ]) {
    const field = pane.getByRole("textbox", { name: label, exact: true });
    await expect(field).toBeEditable();
    await field.fill(value);
    await page.keyboard.press("Tab");
    await expect(card(page, "container-b")).toContainText(value);
  }
}
