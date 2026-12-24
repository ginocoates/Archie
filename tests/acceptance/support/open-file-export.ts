import type { Page } from "@playwright/test";

export async function openFileExport(page: Page) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  const file = page.getByRole("menu", { name: "File", exact: true });
  await file.getByRole("menuitem", { name: "Export", exact: true }).click();
  return page.getByRole("menu", { name: "Export", exact: true });
}
