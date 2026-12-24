import { expect, type Page } from "@playwright/test";

export const drawingCanvas = (page: Page) => page.getByLabel("Drawing canvas", { exact: true });
export const canvasMenu = (page: Page) => page.getByRole("menu", { name: "Drawing canvas" });

export async function setCanvasZoom(page: Page, percent: number) {
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  await page.getByRole("menuitemradio", { name: percent + "%", exact: true }).click();
  await page.keyboard.press("Escape");
}

export async function openNavigatorCreateForm(
  page: Page,
  action: "New landscape…" | "New dynamic diagram…" | "New deployment diagram…",
) {
  await expect(drawingCanvas(page)).toBeVisible();
  const dock = page.getByRole("complementary", { name: "Model navigator" });
  const drawer = page.getByRole("group", { name: "Model navigator", exact: true });
  if (!(await dock.isVisible()) && !(await drawer.isVisible())) {
    await page.getByRole("button", { name: "Navigator", exact: true }).click();
  }
  const surface = dock.or(drawer);
  await expect(surface).toBeVisible();
  await surface.press("Shift+F10");
  await page
    .getByRole("menu", { name: "Model navigator", exact: true })
    .getByRole("menuitem", { name: action, exact: true })
    .click();
}
