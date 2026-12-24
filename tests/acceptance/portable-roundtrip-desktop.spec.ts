import { _electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { drawing, heading } from "./support/shared-facts";
import { assertPortableFacts, inspectRenderedModel } from "./support/portable-roundtrip-facts";

const electronPath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");

async function launch(input: string, profile: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => key !== "ELECTRON_RUN_AS_NODE" && value !== undefined,
    ),
  ) as Record<string, string>;
  const app = await _electron.launch({
    executablePath: electronPath,
    env,
    args: [
      "--headless",
      "--disable-background-networking",
      "--user-data-dir=" + profile,
      main,
      input,
    ],
  });
  const page = await app.firstWindow();
  await app.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1500, 920);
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
        timer = setTimeout(resolve, 5000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}
async function relabel(page: Page, id: string, text: string) {
  await page.locator(`svg [data-step="${id}"]`).press("Shift+F10");
  await page.getByRole("menuitem", { name: "Relabel…", exact: true }).click();
  const input = page.getByRole("textbox", { name: "Edit arrow label", exact: true });
  await input.fill(text);
  await input.press("Enter");
  await expect(page.locator(`svg [data-step="${id}"]`)).toContainText(text);
}

test("native Save As writes the source artifact with all seven diagram kinds", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-46-source-"));
  let run: ElectronApplication | undefined;
  try {
    const fixture = resolve("tests/acceptance/portable-roundtrip.yaml");
    const input = join(dir, "Original model.yaml");
    const output = process.env.ARCHIE_46_NATIVE_INPUT || join(dir, "Native export.archie.yaml");
    await copyFile(fixture, input);
    const before = await readFile(input);
    const { app, page } = await launch(input, join(dir, "source-profile"));
    run = app;
    await expect(heading(page, "System context")).toBeVisible();
    await app.evaluate((_electron, target) => {
      const { dialog } = process.mainModule!.require("electron");
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, output);
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save As…", exact: true }).click();
    await expect
      .poll(async () => await readFile(output, "utf8").catch(() => ""))
      .toContain("%YAML 1.2");
    const wire = decodeModel(await readFile(output));
    expect(wire).toEqual(decodeModel(before));
    assertPortableFacts(wire);
    expect(await readFile(input)).toEqual(before);
  } finally {
    if (run) await close(run);
    await rm(dir, { recursive: true, force: true });
  }
});

test("a fresh offline desktop opens the returned web artifact and edits both interaction styles independently", async () => {
  const returned = process.env.ARCHIE_46_WEB_OUTPUT;
  const native = process.env.ARCHIE_46_NATIVE_INPUT;
  test.skip(!returned || !native, "Run the native and hosted transfer first.");
  const dir = await mkdtemp(join(tmpdir(), "archie-46-return-"));
  let run: ElectronApplication | undefined;
  try {
    const sourceBytes = await readFile(native!);
    const hostedBytes = await readFile(returned!);
    expect(decodeModel(hostedBytes)).toEqual(decodeModel(sourceBytes));
    assertPortableFacts(decodeModel(hostedBytes));
    const input = join(dir, "Returned model.archie.yaml");
    await copyFile(returned!, input);
    const { app, page } = await launch(input, join(dir, "fresh-recipient"));
    run = app;
    await page.context().setOffline(true);
    await inspectRenderedModel(page);
    if (process.env.ARCHIE_46_SCREENSHOT)
      await page.screenshot({ path: process.env.ARCHIE_46_SCREENSHOT });
    await drawing(page, "View A");
    await relabel(page, "start", "Offline start");
    await drawing(page, "View B");
    await relabel(page, "check", "Offline check");

    await expect
      .poll(async () => {
        const final = decodeModel(await readFile(input));
        return final.diagrams
          .filter(({ id }) => id === "view-a" || id === "view-b")
          .map(({ steps }) => steps?.[0].label);
      })
      .toEqual(["Offline start", "Offline check"]);
    expect(await readFile(native!)).toEqual(sourceBytes);
    expect(await readFile(returned!)).toEqual(hostedBytes);
  } finally {
    if (run) await close(run);
    await rm(dir, { recursive: true, force: true });
  }
});
