import { expect, type Page } from "@playwright/test";

export const inlineNote = (page: Page) => page.getByRole("textbox", { name: "Edit note text" });

export async function fillInlineNote(page: Page, text: string) {
  const field = inlineNote(page);
  await expect(field).toBeFocused();
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sticky note: " + text })).toBeVisible();
}

export async function addNoteFromPalette(page: Page, text: string) {
  await page.getByRole("button", { name: "Sticky note", exact: true }).click();
  await fillInlineNote(page, text);
}
