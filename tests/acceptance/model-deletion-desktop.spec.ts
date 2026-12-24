import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, drawing, heading } from "./support/shared-facts";
import { instance, step } from "./support/remove-depiction";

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

test("desktop reviews, confirms and reopens one model-wide retirement", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-21-desktop-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/model-deletion.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    await card(page, "system-b").locator(".card-name").first().click();
    await page.keyboard.press("Backspace");
    const review = page.getByRole("dialog", { name: "Delete System B from model?" });
    await expect(review.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expect(review.getByRole("heading", { name: "Drawings to delete (3)" })).toBeVisible();
    await review.getByRole("button", { name: "Delete from model", exact: true }).click();
    await expect(review).toHaveCount(0);
    await expect(card(page, "system-b")).toHaveCount(0);
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const saved = decodeModel(await readFile(file));
        return {
          focal: saved.focalSystem,
          element: saved.elements.some((item) => item.id === "system-b"),
        };
      })
      .toEqual({ focal: null, element: false });
    await closeTestApp(first);
    application = undefined;

    const second = await launch(file, join(scratch, "second"));
    application = second.application;
    const reopened = second.page;
    await expect(heading(reopened, "System context")).toBeVisible();
    await expect(card(reopened, "system-b")).toHaveCount(0);
    await expect(card(reopened, "system-d")).toBeVisible();
    await drawing(reopened, "View A");
    await expect(card(reopened, "app-b")).toHaveCount(0);
    await expect(step(reopened, "start")).toHaveCount(0);
    await expect(step(reopened, "notify")).toContainText("Respond");
    await drawing(reopened, "Environment B");
    await card(reopened, "host-a").dblclick();
    await expect(heading(reopened, "Host A deployment")).toBeVisible();
    await expect(instance(reopened, "first-copy")).toHaveCount(0);
    await expect(instance(reopened, "independent-copy")).toBeVisible();
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
