import { expect, test } from "@playwright/test";

// Archie #73 visual evidence: the File menu on the web surface (bug — it was
// desktop-only because the gate checked port.library). Screenshots land in
// .scratch/verification/archie-73/screenshots for review.

const fileButton = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "File", exact: true });

test("web File menu shows the file actions and Save reports success", async ({ page }) => {
  const out = ".scratch/verification/archie-73/screenshots";
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context" })).toBeVisible();

  // 1. The File menu button is present in the web menu bar.
  await expect(fileButton(page)).toBeVisible();

  // 2. Opening it shows New Model, Open…, Save and Save As… — no Open Recent
  // (the browser port has no library).
  await fileButton(page).click();
  const menu = page.getByRole("menu", { name: "File" });
  await expect(menu).toBeVisible();
  for (const label of ["New Model", "Open…", "Save", "Save As…"])
    await expect(menu.getByRole("menuitem", { name: label, exact: true })).toBeVisible();
  await page.screenshot({ path: `${out}/01-file-menu-web.png` });

  // 3. Save runs the browser save: with a stubbed picker the write succeeds
  // and the status bar shows the saved file.
  await page.evaluate(() => {
    const w = window as unknown as { showSaveFilePicker?: unknown };
    w.showSaveFilePicker = async () => ({
      name: "identity.yaml",
      getFile: async () => new File([], "identity.yaml"),
      createWritable: async () => ({
        write: async () => undefined,
        close: async () => undefined,
      }),
    });
  });
  await menu.getByRole("menuitem", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "identity.yaml · Saved" })).toBeVisible();
  await page.screenshot({ path: `${out}/02-saved-status.png` });
});
