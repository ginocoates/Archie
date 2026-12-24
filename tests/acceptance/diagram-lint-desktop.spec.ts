import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, heading } from "./support/shared-facts";
import { drawingCanvas } from "./support/canvas-menu";

const electronPath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");

async function launch(file: string, profile: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => key !== "ELECTRON_RUN_AS_NODE" && value !== undefined,
    ),
  ) as Record<string, string>;
  const application = await _electron.launch({
    executablePath: electronPath,
    args: ["--headless", "--user-data-dir=" + profile, main, file],
    env,
    timeout: 30000,
  });
  const page = await application.firstWindow();
  page.setDefaultTimeout(10000);
  await application.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1760, 900);
  });
  return { application, page };
}

async function closeTestApp(app: ElectronApplication) {
  const child = app.process();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      app.close(),
      new Promise<void>((done) => {
        timer = setTimeout(done, 5000);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (child?.exitCode === null) child.kill("SIGKILL");
  }
}

test("desktop Save/Reopen does not fix or discard an unlabelled relationship reported by lint", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-28-desktop-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/lint-diagram.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    await card(page, "system-b").dblclick();
    await expect(heading(page, "View A")).toBeFocused();
    await openLint(page);
    await expect(missingLabel(page)).toContainText("Application C to Application B");
    await drawingCanvas(page).click({ position: { x: 6, y: 6 } });
    const title = page
      .getByRole("form", { name: "Diagram properties" })
      .getByRole("textbox", { name: "Title", exact: true });
    await title.fill("View A draft");
    await title.press("Enter");
    await expect(heading(page, "View A draft")).toBeVisible();
    await expect(missingLabel(page)).toBeVisible();
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const model = decodeModel(await readFile(file));
        return [
          model.diagrams.find((d) => d.id === "view-a")?.title,
          model.relationships.find((r) => r.id === "c-to-b")?.label,
        ];
      })
      .toEqual(["View A draft", ""]);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await closeTestApp(first);
    application = undefined;
    const reopened = await launch(file, join(scratch, "fresh"));
    application = reopened.application;
    const next = reopened.page;
    await expect(heading(next, "System context")).toBeVisible();
    await card(next, "system-b").dblclick();
    await expect(heading(next, "View A draft")).toBeFocused();
    await openLint(next);
    await expect(missingLabel(next)).toContainText("Add a relationship label.");
    const relationship = next.locator("[data-arrow=c-to-b]");
    const path = relationship.locator("path[marker-end]");
    await expect(relationship).toHaveAttribute("aria-label", "Application C to Application B");
    // A straight horizontal SVG path has zero geometric height even when its stroke paints.
    await expect(path).toHaveAttribute("d", /^M\d+ 220 L\d+ 220$/);
    await expect(path).toHaveAttribute("marker-end", /^url\(#.+\)$/);
    await expect(path).toHaveCSS("stroke-width", "2px");
    await expect(relationship.locator("[data-arrow-label]")).toHaveCount(0);
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
type BrowserPage = Awaited<ReturnType<typeof launch>>["page"];
const missingLabel = (page: BrowserPage) =>
  page
    .getByRole("region", { name: "Diagram lint" })
    .locator("[data-lint-rule=relationship-label][data-lint-target=c-to-b]");
async function openLint(page: BrowserPage) {
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Diagram lint", exact: true }).press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Diagram lint" })).toBeVisible();
}
