import { addNoteFromPalette } from "./support/inline-note";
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

test("desktop Save and reopen retain notes and named visual group membership", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-25-desktop-"));
  const file = join(scratch, "model.yaml");
  const note = "External interface under review";
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/canvas-layout.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    await card(page, "system-b").dblclick();
    await expect(heading(page, "System B containers")).toBeVisible();
    await card(page, "application-b").press("Enter");
    await card(page, "data-store-b").press("Shift+Enter");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: "Group Selection…", exact: true }).click();
    const groupForm = page.getByRole("dialog", { name: "Group selection" });
    await groupForm.getByLabel("Label").fill("Group A");
    await groupForm.getByRole("button", { name: "Group", exact: true }).click();
    await expect(page.getByRole("button", { name: "Group A", exact: true })).toBeVisible();
    await addNoteFromPalette(page, note);
    await expect(page.locator("[data-diagram-note]")).toBeVisible();
    await page.locator("[data-diagram-note]").press("Enter");
    const formatting = page.getByRole("group", { name: "Note formatting" });
    await formatting.getByLabel("Text alignment").selectOption("center");
    await expect(page.locator("[data-diagram-note] text")).toHaveAttribute("text-anchor", "middle");
    await formatting.getByRole("button", { name: "Teal #258780" }).click();
    await expect(page.locator("[data-diagram-note] .note-paper")).toHaveAttribute(
      "fill",
      "#258780",
    );
    await formatting.getByRole("button", { name: "Icon: No icon" }).click();
    await formatting.getByRole("searchbox", { name: "Search icons" }).fill("database");
    await formatting.getByRole("button", { name: "Database", exact: true }).click();
    await expect(
      page.locator('[data-diagram-note] [data-depiction-icon="database"]'),
    ).toBeVisible();
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const drawing = decodeModel(await readFile(file)).diagrams.find(
          (d) => d.id === "containers-system-b",
        );
        return { groups: drawing?.visualGroups, notes: drawing?.notes };
      })
      .toMatchObject({
        groups: [{ label: "Group A", members: ["application-b", "data-store-b"] }],
        notes: [{ text: note, alignment: "center", fill: "#258780", icon: "database" }],
      });
    await closeTestApp(first);
    application = undefined;
    const second = await launch(file, join(scratch, "second"));
    application = second.application;
    const reopened = second.page;
    await expect(heading(reopened, "System context")).toBeVisible();
    await card(reopened, "system-b").dblclick();
    await expect(reopened.getByRole("button", { name: "Group A", exact: true })).toBeVisible();
    await expect(reopened.locator("[data-diagram-note]")).toContainText("External interface");
    await expect(reopened.locator("[data-diagram-note] .note-paper")).toHaveAttribute(
      "fill",
      "#258780",
    );
    await expect(
      reopened.locator('[data-diagram-note] [data-depiction-icon="database"]'),
    ).toBeVisible();
    await reopened.locator("[data-diagram-note]").press("Shift+F10");
    await reopened
      .getByRole("menu", { name: "Sticky note", exact: true })
      .getByRole("menuitem", { name: "Delete", exact: true })
      .press("Enter");
    await expect(reopened.locator("[data-diagram-note]")).toHaveCount(0);
    await reopened.getByRole("button", { name: "File", exact: true }).click();
    await reopened.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(
        async () =>
          decodeModel(await readFile(file)).diagrams.find(({ id }) => id === "containers-system-b")
            ?.notes,
      )
      .toBeUndefined();
    await reopened.getByRole("button", { name: "Edit", exact: true }).click();
    await reopened.getByRole("menuitem", { name: "Undo Delete sticky note", exact: true }).click();
    await expect(reopened.locator("[data-diagram-note] .note-paper")).toHaveAttribute(
      "fill",
      "#258780",
    );
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
