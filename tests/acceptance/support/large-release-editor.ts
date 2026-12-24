import { expect, type Page } from "@playwright/test";
import { card, heading } from "./shared-facts";

export const codeDrawing = "code-module-1-1-1";
export const codeTitle = "Module 1.1.1 code";

export async function drillToCode(page: Page) {
  await card(page, "system-1").dblclick();
  await expect(heading(page, "System 1 containers")).toBeVisible();
  await card(page, "service-1-1").dblclick();
  await expect(heading(page, "Service 1.1 components")).toBeVisible();
  await card(page, "module-1-1-1").dblclick();
  await expect(heading(page, codeTitle)).toBeVisible();
  const existing = card(page, "construct-1-1-1-1");
  await expect(existing).toHaveText(/Construct 1\.1\.1\.1/);
  const painted = await existing.locator(".card").boundingBox();
  expect(painted?.width).toBeGreaterThan(0);
  expect(painted?.height).toBeGreaterThan(0);
}

export async function editorCommand(page: Page, menu: "File" | "Edit", command: string | RegExp) {
  await page.getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menuitem", { name: command, exact: typeof command === "string" }).click();
}
