import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, drawing, heading, properties } from "./support/shared-facts";

const executablePath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const entry = resolve("apps/desktop/dist/main.cjs");

async function launch(model: string, profile: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => key !== "ELECTRON_RUN_AS_NODE" && value !== undefined,
    ),
  ) as Record<string, string>;
  const app = await _electron.launch({
    executablePath,
    env,
    args: ["--headless", "--user-data-dir=" + profile, entry, model],
  });
  const page = await app.firstWindow();
  await app.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
  });
  return { app, page };
}
async function close(app: ElectronApplication) {
  const child = app.process();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      app.close(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 4000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

test("the actual hosted export opens on a fresh desktop with shared IDs and no sender history", async () => {
  const exported = process.env.ARCHIE_44_WEB_ARTIFACT;
  test.skip(!exported, "Run the hosted handoff and pass its downloaded file.");
  const scratch = await mkdtemp(join(tmpdir(), "archie-44-web-handoff-"));
  let running: ElectronApplication | undefined;
  try {
    const local = join(scratch, "Transferred model.archie.yaml");
    await copyFile(exported!, local);
    const { app, page } = await launch(local, join(scratch, "fresh-profile"));
    running = app;
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "system")).toContainText("System from sender");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Undo", exact: true })).toBeDisabled();
    await expect(page.getByRole("menuitem", { name: "Redo", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");

    await card(page, "system-a").dblclick();
    await expect(heading(page, "System A containers")).toBeVisible();
    await expect(card(page, "app-a")).toContainText("Application A");
    await drawing(page, "Production");
    await card(page, "host-a").dblclick();
    await expect(heading(page, "Host A")).toBeVisible();
    const instance = page.locator('svg [data-instance="app-a-instance"]');
    await expect(instance).toHaveAttribute("data-element", "app-a");
    await expect(instance).toContainText("Application A");
    if (process.env.ARCHIE_44_SCREENSHOT)
      await page.screenshot({ path: process.env.ARCHIE_44_SCREENSHOT });

    await drawing(page, "System context");
    await card(page, "system").press("Enter");
    await properties(page)
      .getByRole("textbox", { name: "Name", exact: true })
      .fill("Recipient's edit");
    await properties(page).getByLabel("Name", { exact: true }).press("Tab");
    await expect
      .poll(
        async () =>
          decodeModel(await readFile(local)).elements.find(({ id }) => id === "system")?.name,
      )
      .toBe("Recipient's edit");
    expect(
      decodeModel(await readFile(exported!)).elements.find(({ id }) => id === "system")?.name,
    ).toBe("System from sender");
  } finally {
    if (running) await close(running);
    await rm(scratch, { recursive: true, force: true });
  }
});

test("existing native Save As writes a separate portable file with the same facts", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-44-save-as-"));
  let running: ElectronApplication | undefined;
  try {
    const original = join(scratch, "Source.archie.yaml");
    const handoff = join(scratch, "Native handoff.archie.yaml");
    await copyFile(resolve("tests/acceptance/portable-handoff.yaml"), original);
    const before = await readFile(original);
    const { app, page } = await launch(original, join(scratch, "sender-profile"));
    running = app;
    await expect(heading(page, "System context")).toBeVisible();
    await app.evaluate((_electron, target) => {
      const { dialog } = process.mainModule!.require("electron");
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, handoff);
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save As…", exact: true }).click();
    await expect
      .poll(async () => await readFile(handoff, "utf8").catch(() => ""))
      .toContain("%YAML 1.2");
    expect(decodeModel(await readFile(handoff))).toEqual(decodeModel(before));
    expect(await readFile(original)).toEqual(before);
    if (process.env.ARCHIE_44_DESKTOP_ARTIFACT)
      await copyFile(handoff, process.env.ARCHIE_44_DESKTOP_ARTIFACT);
  } finally {
    if (running) await close(running);
    await rm(scratch, { recursive: true, force: true });
  }
});
