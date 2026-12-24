import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, drawing, heading, navigator } from "./support/shared-facts";
import { instance, removeFirstInstance, step } from "./support/remove-depiction";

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

test("desktop saves and reopens two local removals, preserving the other view and host", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-20-desktop-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/remove-depiction.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    await drawing(page, "View A");
    const dock = navigator(page);
    await dock.getByRole("button", { name: "Expand System B", exact: true }).click();
    const app = dock.getByRole("button", { name: "Application B", exact: true });
    await app.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Remove from diagram", exact: true }).click();
    await expect(card(page, "app-b")).toHaveCount(0);
    await expect(app).toBeFocused();
    await expect(step(page, "notify")).toContainText("Notify");
    await drawing(page, "Environment B");
    await card(page, "host-a").dblclick();
    await expect(heading(page, "Host A deployment")).toBeVisible();
    await removeFirstInstance(page);
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const saved = decodeModel(await readFile(file));
        return {
          app: saved.elements.some((element) => element.id === "app-b"),
          steps: saved.diagrams.find((view) => view.id === "view-a")?.steps?.map((step) => step.id),
          instances: saved.diagrams.find((view) => view.id === "host-a-deployment")?.instances,
        };
      })
      .toEqual({ app: true, steps: ["notify"], instances: [] });
    await closeTestApp(first);
    application = undefined;
    const second = await launch(file, join(scratch, "second"));
    application = second.application;
    const reopened = second.page;
    await expect(heading(reopened, "System context")).toBeVisible();
    await drawing(reopened, "View A");
    await expect(card(reopened, "app-b")).toHaveCount(0);
    await expect(step(reopened, "start")).toHaveCount(0);
    await expect(step(reopened, "notify")).toContainText("Notify");
    await drawing(reopened, "View B");
    await expect(card(reopened, "app-b")).toBeVisible();
    await expect(step(reopened, "report")).toContainText("Report");
    await drawing(reopened, "Environment B");
    await card(reopened, "host-b").dblclick();
    await expect(heading(reopened, "Host B deployment")).toBeVisible();
    await expect(instance(reopened, "second-copy")).toContainText("×3");
    await drawing(reopened, "Environment B");
    await card(reopened, "host-a").dblclick();
    await expect(heading(reopened, "Host A deployment")).toBeVisible();
    await expect(instance(reopened, "first-copy")).toHaveCount(0);
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
