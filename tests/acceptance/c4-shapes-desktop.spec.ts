import { addDiagramKey } from "./support/diagram-annotation";
// Ticket #54 (C4 container silhouettes) — desktop surface. Drives the real
// Electron app (apps/desktop/dist/main.cjs) with the c4-shapes fixture and
// asserts the same rendering contract as the web spec
// (c4-shapes.spec.ts). Both surfaces share @archie/editor, so the
// shapes are identical by construction; these tests pin that parity holds
// through the desktop bundle, including the menu bar and theme switching.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { expectPaddedShapeText } from "./support/shape-text-padding";
import { _electron } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Playwright transpiles specs to CommonJS, so import.meta is unavailable;
// createRequire anchored at __dirname resolves the electron binary the same way.
const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const fixture = resolve("tests/acceptance/c4-shapes.yaml");

// Launch the real desktop app on a fresh user-data dir, then force the wide
// docked-studio layout: headless windows report an 800px client width, which
// would put the studio in narrow mode. setContentSize from the main process
// flips the renderer's (max-width: 960px) media query to wide.
async function openStudio(): Promise<{ app: ElectronApplication; win: Page; folder: string }> {
  const folder = await mkdtemp(join(tmpdir(), "archie-shapes-"));
  // ELECTRON_RUN_AS_NODE would make the child run as plain Node instead of
  // Electron (same guard as the desktop-quit suite).
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RUN_AS_NODE") env[key] = value;
  }
  const file = join(folder, "Test model.archie.yaml");
  await copyFile(fixture, file);
  const app = await _electron.launch({
    executablePath: electron,
    args: ["--headless", "--user-data-dir=" + join(folder, "profile"), main, file],
    env,
    timeout: 30000,
  });
  const win = await app.firstWindow();
  await win.waitForSelector(".workspace", { timeout: 15000 });
  await app.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1400, 900);
  });
  // Wide mode is confirmed end to end: the Model navigator only renders in
  // the wide docked-studio layout.
  await expect(win.getByRole("complementary", { name: "Model navigator" })).toBeVisible();
  return { app, win, folder };
}

async function closeStudio(session: { app: ElectronApplication; folder: string }) {
  const child = session.app.process();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      session.app.close(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 3000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (child.exitCode === null) child.kill("SIGKILL");
    await rm(session.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

// Same deterministic tree walk as the web suite.
async function openDiagram(win: Page, title: string) {
  const tree = win.getByRole("complementary", { name: "Model navigator" });
  await expect(tree.getByRole("button").first()).toBeVisible();
  const entry = tree.getByRole("button", { name: title, exact: true }).first();
  for (let i = 0; i < 10 && !(await entry.isVisible()); i++) {
    const closed = tree.locator('button[aria-expanded="false"]');
    if ((await closed.count()) === 0) break;
    await closed.first().click();
  }
  await entry.click();
  await expect(win.getByRole("heading", { name: title, exact: true })).toBeVisible();
}

test("desktop renders the context diagram with person and system cards", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    await expect(win.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
    await expect(win.locator('[data-element="shopper"]')).toBeVisible();
    // C4 person silhouette: circular head on a rounded body.
    await expect(win.locator('[data-element="shopper"] circle')).toHaveCount(1);
    await expect(win.locator('[data-element="shopper"]')).toContainText("Person");
    await expect(win.locator('[data-element="shop"]')).toContainText("System");
  } finally {
    await closeStudio(session);
  }
});

test("desktop container diagram renders every C4 silhouette with its role", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    await openDiagram(win, "Shop platform containers");
    const shapes: [string, string][] = [
      ["web-ui", "browser"],
      ["api", "shell"],
      ["assets", "folder"],
      ["orders-db", "cylinder"],
      ["media-store", "bucket"],
      ["legacy-job", "box"],
    ];
    for (const [id, shape] of shapes) {
      await expect(win.locator('[data-element="' + id + '"]')).toHaveAttribute("data-shape", shape);
    }
    await expect(win.locator('[data-element="web-ui"]')).toContainText("Single-page application");
    await expect(win.locator('[data-element="api"]')).toContainText("Server application");
    await expect(win.locator('[data-element="assets"]')).toContainText("Static files");
    await expect(win.locator('[data-element="orders-db"]')).toContainText("Database");
    await expect(win.locator('[data-element="media-store"]')).toContainText("Object store");
    await expect(win.locator('[data-element="legacy-job"] .card-kind')).toHaveText("<<Container>>");
  } finally {
    await closeStudio(session);
  }
});

test("desktop Properties does not offer a Kind dropdown", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    await openDiagram(win, "Shop platform containers");
    await win.locator('[data-element="api"]').press("Enter");
    const inspector = win.locator(".properties");
    await expect(inspector.getByRole("combobox", { name: "Shape", exact: true })).toHaveValue(
      "shell",
    );
    await expect(inspector.getByRole("combobox", { name: "Kind", exact: true })).toHaveCount(0);
  } finally {
    await closeStudio(session);
  }
});

test("desktop shape text has padding above and below", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    await expectPaddedShapeText(win, "shopper", "circle.card");
    await openDiagram(win, "Shop platform containers");
    await expectPaddedShapeText(win, "orders-db", ".cylinder-seam");
    await expectPaddedShapeText(win, "web-ui", "path.shape-chrome");
  } finally {
    await closeStudio(session);
  }
});

test("desktop scope boundary groups containers and leaves the person outside", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    await openDiagram(win, "Warehouse containers");
    await expect(win.locator(".scope-boundary-rect")).toBeVisible();
    const layout = await win.evaluate(() => {
      const box = (selector: string) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right };
      };
      return {
        boundary: box(".scope-boundary-rect"),
        staff: box('[data-element="warehouse-staff"]'),
        scanner: box('[data-element="scanner-ui"]'),
        stock: box('[data-element="stock-db"]'),
      };
    });
    expect(layout.boundary).not.toBeNull();
    expect(layout.staff).not.toBeNull();
    expect(layout.scanner).not.toBeNull();
    expect(layout.stock).not.toBeNull();
    expect(layout.staff!.right).toBeLessThan(layout.boundary!.left);
    expect(layout.scanner!.left).toBeGreaterThan(layout.boundary!.left);
    expect(layout.scanner!.right).toBeLessThan(layout.boundary!.right);
    expect(layout.stock!.left).toBeGreaterThan(layout.boundary!.left);
    expect(layout.stock!.right).toBeLessThan(layout.boundary!.right);
  } finally {
    await closeStudio(session);
  }
});

test("desktop menu bar exposes View with theme options", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    await expect(win.locator(".menu-bar")).toBeVisible();
    await win.getByRole("button", { name: "View" }).click();
    const themeMenu = win.getByRole("menuitem", { name: "Theme", exact: true });
    await themeMenu.click();
    const slate = win.getByRole("menuitemradio", { name: "Slate & Blue" });
    await slate.click();
    await expect(win.locator("[data-theme]")).toHaveAttribute("data-theme", "slate-blue");
    if (!(await slate.isVisible())) {
      await win.getByRole("button", { name: "View", exact: true }).click();
      await themeMenu.click();
    }
    await expect(slate).toHaveAttribute("aria-checked", "true");
  } finally {
    await closeStudio(session);
  }
});

test("desktop shape palette buttons carry their silhouette glyph", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    for (const name of ["Person", "Software system", "Arrow"]) {
      await expect(win.getByRole("button", { name, exact: true }).locator("svg")).toBeVisible();
    }
    await openDiagram(win, "Shop platform containers");
    for (const name of ["Container", "Database"]) {
      await expect(win.getByRole("button", { name, exact: true }).locator("svg")).toBeVisible();
    }
    await expect(win.getByRole("button", { name: "Place existing…" }).locator("svg")).toHaveCount(
      0,
    );
  } finally {
    await closeStudio(session);
  }
});

test("desktop diagram key shows the container silhouettes", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    await openDiagram(win, "Shop platform containers");
    await win.locator("svg.drawing").click({ position: { x: 6, y: 6 } });
    await addDiagramKey(win);
    const key = win.getByRole("region", { name: "Diagram key" });
    await expect(key).toBeVisible();
    for (const label of [
      "Browser",
      "Server application",
      "Static files",
      "Database",
      "Object store",
    ]) {
      await expect(key.getByText(label, { exact: true })).toBeVisible();
    }
  } finally {
    await closeStudio(session);
  }
});

test("Mac can resize both docked panes", async () => {
  const session = await openStudio();
  try {
    const { win } = session;
    const left = win.getByRole("complementary", { name: "Shape palette" });
    const right = win.getByRole("complementary", { name: "Model navigator" });
    const width = async (pane: typeof left) => Math.round((await pane.boundingBox())!.width);
    const baseLeft = await width(left);
    const baseRight = await width(right);
    const palette = win.getByRole("separator", { name: "Resize shape palette" });
    const navigator = win.getByRole("separator", { name: "Resize navigator and properties" });
    const edge = (await palette.boundingBox())!;
    const x = edge.x + edge.width / 2;
    const y = edge.y + edge.height / 2;
    await win.mouse.move(x, y);
    await win.mouse.down();
    await win.mouse.move(x + 75, y, { steps: 6 });
    await win.mouse.up();
    await expect.poll(() => width(left)).toBe(baseLeft + 75);
    await navigator.press("ArrowLeft");
    await expect.poll(() => width(right)).toBe(baseRight + 12);
  } finally {
    await closeStudio(session);
  }
});
