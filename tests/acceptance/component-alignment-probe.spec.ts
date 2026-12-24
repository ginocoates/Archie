// Diagnostic probe (not a gate suite): opens the real desktop app on the
// component-systems fixture, drills to Application B components and captures
// screenshots of the component cards for visual inspection.
import { createRequire } from "node:module";
import { mkdtemp, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolve } from "node:path";
import {
  expect,
  test,
  _electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";

const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const fixture = resolve("tests/acceptance/component-systems.yaml");

function childEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    if (key !== "ELECTRON_RUN_AS_NODE" && process.env[key] !== undefined) {
      env[key] = process.env[key] as string;
    }
  }
  return env;
}

async function openStudio(
  fixturePath: string,
): Promise<{ app: ElectronApplication; win: Page; folder: string }> {
  const folder = await mkdtemp(join(tmpdir(), "archie-probe-user-"));
  const app = await _electron.launch({
    executablePath: electron,
    args: ["--headless", "--user-data-dir=" + folder, main, fixturePath],
    env: childEnv(),
    timeout: 30000,
  });
  const win = await app.firstWindow();
  await win.waitForSelector(".workspace", { timeout: 15000 });
  await app.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1900, 900);
  });
  await expect(win.getByRole("complementary", { name: "Model navigator" })).toBeVisible();
  return { app, win, folder };
}

async function closeBounded(app: ElectronApplication, budgetMs = 5000): Promise<void> {
  const proc = app.process();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<void>((done) => {
    timer = setTimeout(done, budgetMs);
    timer.unref();
  });
  try {
    await Promise.race([app.close(), guard]);
  } catch {
    // window may already be destroyed
  }
  if (timer) clearTimeout(timer);
  if (proc && proc.exitCode === null) proc.kill("SIGKILL");
}

const card = (win: Page, id: string): Locator => win.locator(`[data-element="${id}"]`);
const heading = (win: Page): Locator => win.locator(".canvas-title");

test("capture component cards on desktop", async ({}, testInfo) => {
  const fixtureDir = await mkdtemp(join(tmpdir(), "archie-probe-"));
  const copiedFixture = join(fixtureDir, "component-systems.yaml");
  await copyFile(fixture, copiedFixture);
  const session = await openStudio(copiedFixture);
  try {
    const win = session.win;
    await expect(heading(win)).toHaveText("System context");
    // Drill: System B → containers → Application B components (pre-authored C/D).
    await card(win, "system-b").dblclick();
    await expect(heading(win)).toHaveText("System B containers");
    await card(win, "application-b").dblclick();
    await expect(heading(win)).toHaveText("Application B components");
    await expect(card(win, "component-c")).toBeVisible();
    // Full canvas capture plus a tight crop of one component card.
    await win.screenshot({ path: testInfo.outputPath("01-components-full.png") });
    const box = await card(win, "component-c").boundingBox();
    if (box) {
      await win.screenshot({
        path: testInfo.outputPath("02-component-c-crop.png"),
        clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 },
      });
    }
    // Same capture with the desktop's injected font stack neutralised, to see
    // whether the misalignment tracks the CJK fallback font.
    await win.evaluate(() => {
      const style = document.createElement("style");
      style.textContent =
        "body,.drawing text{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif !important}";
      document.head.appendChild(style);
    });
    await win.waitForTimeout(250);
    await win.screenshot({ path: testInfo.outputPath("03-component-c-no-fallback.png") });

    // Geometry readback for the record.
    const geometry = await win.evaluate(() => {
      const g = document.querySelector('[data-element="component-c"]');
      if (!g) return null;
      const rects = Array.from(g.querySelectorAll("rect")).map((r) => ({
        cls: r.getAttribute("class"),
        x: r.getAttribute("x"),
        y: r.getAttribute("y"),
        w: r.getAttribute("width"),
        h: r.getAttribute("height"),
      }));
      const texts = Array.from(g.querySelectorAll("text, tspan")).map((t) => ({
        tag: t.tagName,
        x: t.getAttribute("x"),
        y: t.getAttribute("y"),
        dy: t.getAttribute("dy"),
        text: t.textContent,
      }));
      return { rects, texts };
    });
    console.log(JSON.stringify(geometry, null, 2));
  } finally {
    await closeBounded(session.app);
    await rm(fixtureDir, { recursive: true, force: true });
  }
});
