import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, heading } from "./support/shared-facts";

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

test("desktop saves one atomic alignment and reopens without an active selection", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-24-desktop-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/selection-layout.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    await card(page, "platform").dblclick();
    await expect(heading(page, "Order platform containers")).toBeFocused();
    for (const [i, id] of ["app-a", "app-b", "app-c"].entries()) {
      await card(page, id).press(i ? "Shift+Enter" : "Enter");
      await expect(card(page, id)).toHaveAttribute("aria-pressed", "true");
    }
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: "Align Left", exact: true }).click();
    await expect(card(page, "app-c").locator("rect.card")).toHaveAttribute("x", "10");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(
      page.getByRole("menuitem", { name: "Undo Align left", exact: true }),
    ).toBeEnabled();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const saved = decodeModel(await readFile(file));
        return saved.diagrams
          .find((d) => d.id === "containers-platform")
          ?.placements.map((p) => p.x - p.size!.width / 2);
      })
      .toEqual([10, 10, 10]);
    await closeTestApp(first);
    application = undefined;

    const second = await launch(file, join(scratch, "second"));
    application = second.application;
    const reopened = second.page;
    await card(reopened, "platform").dblclick();
    await expect(heading(reopened, "Order platform containers")).toBeFocused();
    for (const id of ["app-a", "app-b", "app-c"]) {
      await expect(card(reopened, id).locator("rect.card")).toHaveAttribute("x", "10");
      await expect(card(reopened, id)).toHaveAttribute("aria-pressed", "false");
    }
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
