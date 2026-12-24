import { expect, type Page } from "@playwright/test";
import { card } from "./shared-facts";

export const instance = (page: Page, id: string) => page.locator(`svg [data-instance="${id}"]`);
export const step = (page: Page, id: string) => page.locator(`svg [data-step="${id}"]`);

export async function removeApplication(page: Page, method: "keyboard" | "mouse" = "mouse") {
  const application = card(page, "app-b");
  if (method === "keyboard") await application.press("Shift+F10");
  else await application.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Shape Application B", exact: true });
  await menu.getByRole("menuitem", { name: "Remove from drawing", exact: true }).click();
  await expect(application).toHaveCount(0);
}

export async function removeFirstInstance(page: Page) {
  const first = instance(page, "first-copy");
  await first.click({ button: "right" });
  await page
    .getByRole("menu", { name: "Instance of Application B" })
    .getByRole("menuitem", { name: "Remove instance from drawing", exact: true })
    .click();
  await expect(first).toHaveCount(0);
}
