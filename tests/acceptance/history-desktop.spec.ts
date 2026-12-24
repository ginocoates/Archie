// Ticket #7 (undo/redo of completed edits) — desktop surface for feature
// scenarios 38 ("Opening another file starts a fresh history") and 44
// ("Reopening a saved file starts a fresh history"). Mirrors the
// canvas-gestures-desktop.spec.ts conventions: the real Electron app
// (apps/desktop/dist/main.cjs) launches on private copies of the fixtures and
// is driven with actual pointer events; the original fixtures are never
// edited. Scenario 38 exercises the OS file-association path — a second
// instance launched with the same --user-data-dir triggers second-instance →
// openPath → activate — after autosave has settled, so no unsaved-changes
// decision dialog may appear. Scenario 44 quits and relaunches on the
// autosaved copy: the move persists on disk and both history controls start
// with no entry. Teardown is bounded and child-scoped, same guard as #58.
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { _electron } from "@playwright/test";
import { createRequire } from "node:module";
import { spawn, type ChildProcess } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";

// Playwright does not export BoundingBox; local structural stand-in.
type BoundingBox = { x: number; y: number; width: number; height: number };

// Playwright transpiles specs to CommonJS, so import.meta is unavailable;
// createRequire anchored at __dirname resolves the electron binary the same
// way as the #54/#58 desktop suites.
const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const fixture = resolve("tests/acceptance/c4-shapes.yaml");
const identity = resolve("tests/acceptance/identity.yaml");
const SHOP_ROOT = '[data-element="shop"]';

// ELECTRON_RUN_AS_NODE would make a child run as plain Node instead of
// Electron (same guard as the #58 suite).
function childEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    if (key !== "ELECTRON_RUN_AS_NODE" && process.env[key] !== undefined) {
      env[key] = process.env[key] as string;
    }
  }
  return env;
}

// Launch the real desktop app on a fresh user-data dir with the given fixture
// path, then force the wide docked-studio layout, exactly like the #58 suite.
async function openStudio(
  fixturePath: string,
): Promise<{ app: ElectronApplication; win: Page; folder: string }> {
  const folder = await mkdtemp(join(tmpdir(), "archie-7-user-"));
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
    BrowserWindow.getAllWindows()[0].setContentSize(1400, 900);
  });
  await expect(win.getByRole("complementary", { name: "Model navigator" })).toBeVisible();
  return { app, win, folder };
}

// Bounded, child-scoped teardown (same guard as #58): graceful close first;
// if the unsaved-changes lifecycle blocks it, terminate ONLY the Electron
// child this test launched via app.process().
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
    // close() can reject when the window was already destroyed; the kill
    // below is the fallback either way.
  }
  if (timer) clearTimeout(timer);
  if (proc && proc.exitCode === null) proc.kill("SIGKILL");
}

// Actual hit verification for the shop card: probe points inside the card's
// bounding box and keep the first where elementFromPoint resolves to a painted
// body shape belonging to this card's own [data-element] subtree.
async function verifiedBodyHit(
  win: Page,
  card: Locator,
  rootSelector: string,
): Promise<{ x: number; y: number }> {
  const box = await card.boundingBox({ timeout: 5000 });
  if (!box) throw new Error("card has no bounding box");
  const probes = [
    { fx: 0.5, fy: 0.8 },
    { fx: 0.2, fy: 0.5 },
    { fx: 0.5, fy: 0.65 },
    { fx: 0.8, fy: 0.5 },
    { fx: 0.5, fy: 0.5 },
  ];
  for (const probe of probes) {
    const x = box.x + box.width * probe.fx;
    const y = box.y + box.height * probe.fy;
    const hit = await win.evaluate(
      ({ x, y, root }) => {
        const el = document.elementFromPoint(x, y);
        if (!el) return { onCard: false, painted: false };
        const painted = /^(rect|path|circle|ellipse|polygon|line|g|svg)$/.test(
          el.tagName.toLowerCase(),
        );
        return { onCard: !!el.closest(root), painted };
      },
      { x, y, root: rootSelector },
    );
    if (hit.onCard && hit.painted) return { x, y };
  }
  throw new Error(`no unobscured painted-body hit found for ${rootSelector}`);
}

// Pick a drag target for the card: an approved short delta, tried in several
// directions, kept only when the landing point is inside the same canvas SVG
// as the card and inside the viewport without clamping.
async function canvasTargetPoint(
  win: Page,
  rootSelector: string,
  from: { x: number; y: number },
): Promise<{ x: number; y: number }> {
  const size = win.viewportSize() ?? { width: 1400, height: 900 };
  const candidates = [
    { dx: -120, dy: 100 },
    { dx: 120, dy: 100 },
    { dx: 120, dy: -100 },
    { dx: -120, dy: -100 },
  ];
  for (const candidate of candidates) {
    const x = from.x + candidate.dx;
    const y = from.y + candidate.dy;
    if (x < 80 || x > size.width - 80 || y < 80 || y > size.height - 80) continue;
    const onCanvas = await win.evaluate(
      ({ x, y, root }) => {
        const cardEl = document.querySelector(root);
        const canvasSvg = cardEl ? cardEl.closest("svg") : null;
        const el = document.elementFromPoint(x, y);
        return !!canvasSvg && !!el && canvasSvg.contains(el);
      },
      { x, y, root: rootSelector },
    );
    if (onCanvas) return { x, y };
  }
  throw new Error("no verified canvas target for a short drag delta");
}

// Actual pointer events only (move/down/move/up).
async function dragMouse(win: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await win.mouse.move(from.x, from.y);
  await win.mouse.down();
  await win.mouse.move(to.x, to.y, { steps: 12 });
  await win.mouse.up();
}

// Undo/Redo live in the Edit menu (#8, R7-j). The menuitems exist only while
// the menu is open and activating one closes the menu, so every assert or
// click opens the Edit menu first via these helpers.
async function openEditMenu(win: Page): Promise<Locator> {
  const menu = win.getByRole("menu", { name: "Edit" });
  if (!(await menu.isVisible()))
    await win.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(menu).toBeVisible();
  return menu;
}
async function undoButton(win: Page): Promise<Locator> {
  const menu = await openEditMenu(win);
  return menu.getByRole("menuitem", { name: /^Undo/ });
}
async function redoButton(win: Page): Promise<Locator> {
  const menu = await openEditMenu(win);
  return menu.getByRole("menuitem", { name: /^Redo/ });
}

// The shop's stored placement on disk, read through the same YAML library the
// app's encodeModel/decodeModel use.
async function shopPlacementOnDisk(path: string): Promise<{ x: number; y: number }> {
  const doc = parse(await readFile(path, "utf8")) as {
    diagrams: { title: string; placements: { element: string; x: number; y: number }[] }[];
  };
  const diagram = doc.diagrams.find((candidate) => candidate.title === "System context");
  const placement = diagram?.placements.find((candidate) => candidate.element === "shop");
  if (!placement) throw new Error(`no shop placement in ${path}`);
  return { x: placement.x, y: placement.y };
}

// The shop card's rendered centre in diagram coordinates — what the drawing
// actually shows. Screen points map through the live SVG transform (inverse
// screen CTM), so the reading is independent of the viewBox the diagram
// fitted to when it was activated.
async function shopDiagramCentre(win: Page): Promise<{ x: number; y: number }> {
  return win.evaluate(() => {
    const card = document.querySelector('[data-element="shop"] rect.card');
    const svg = document.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM();
    if (!matrix || !svg || !card) throw new Error("card or drawing svg missing");
    const bounds = card.getBoundingClientRect();
    const centre = new DOMPoint(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    ).matrixTransform(matrix.inverse());
    return { x: centre.x, y: centre.y };
  });
}

// Drag the real card, then require its new coordinates to be written to disk
// before opening another file or quitting. A transient Unsaved label can be
// skipped when the native save completes before the renderer presents it.
async function dragAndSettle(
  win: Page,
  file: string,
): Promise<{ before: BoundingBox; after: BoundingBox }> {
  const card = win.locator(`${SHOP_ROOT} rect.card`);
  await expect(card).toBeVisible({ timeout: 10000 });
  await win.bringToFront();
  await card.scrollIntoViewIfNeeded();
  const storedBefore = await shopPlacementOnDisk(file);
  const initialHit = await verifiedBodyHit(win, card, SHOP_ROOT);
  await win.mouse.click(initialHit.x, initialHit.y);
  await expect(win.locator(SHOP_ROOT)).toHaveAttribute("aria-pressed", "true");
  const before = (await card.boundingBox())!;
  const hit = await verifiedBodyHit(win, card, SHOP_ROOT);
  const target = await canvasTargetPoint(win, SHOP_ROOT, hit);
  await dragMouse(win, hit, target);
  await expect.poll(() => shopPlacementOnDisk(file), { timeout: 15000 }).not.toEqual(storedBefore);
  await expect(win.locator(".editor-status-bar")).toContainText(/· Saved/);
  const after = (await card.boundingBox())!;
  expect(
    Math.hypot(after.x - before.x, after.y - before.y),
    "the drag actually moved the card",
  ).toBeGreaterThan(50);
  return { before, after };
}

test("opening another model from a second desktop instance starts with empty Undo history", async () => {
  let fixtureDir = "";
  const userDataDirs: string[] = [];
  try {
    fixtureDir = await mkdtemp(join(tmpdir(), "archie-7-desktop-"));
    const copiedFixture = join(fixtureDir, "c4-shapes.yaml");
    await copyFile(fixture, copiedFixture);
    const copiedIdentity = join(fixtureDir, "identity.yaml");
    await copyFile(identity, copiedIdentity);

    const session = await openStudio(copiedFixture);
    userDataDirs.push(session.folder);
    try {
      const { win } = session;
      await expect(win.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
      await expect(win.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
      await expect(await undoButton(win)).toHaveAttribute("aria-disabled", "true");
      await expect(await redoButton(win)).toHaveAttribute("aria-disabled", "true");

      await dragAndSettle(win, copiedFixture);

      // Model A's completed drag is one labelled undo entry.
      await expect(await undoButton(win)).not.toHaveAttribute("aria-disabled");
      await expect(await undoButton(win)).toHaveAccessibleName("Undo Move Shop platform");

      // The OS file-association path: a second Electron process on the same
      // user-data dir hands its file to the running instance (second-instance
      // → openPath → activate). NODE_ENV is spelled out because Next's global
      // type augmentation makes it required on ProcessEnv.
      const second: ChildProcess = spawn(
        electron,
        ["--headless", "--user-data-dir=" + session.folder, main, copiedIdentity],
        {
          env: { ...childEnv(), NODE_ENV: process.env.NODE_ENV ?? "development" },
          stdio: "ignore",
        },
      );
      second.on("error", () => {});
      second.unref();

      await expect
        .poll(async () => (await win.locator('[data-element="system-a"]').count()) > 0, {
          timeout: 15000,
          message:
            "Model B must activate from the second-instance open. An unsaved-changes decision dialog must NOT appear — autosave settled before the open, so a dialog here means the scoping guard failed.",
        })
        .toBe(true);
      // Model A is gone from the drawing.
      await expect(win.locator(SHOP_ROOT)).toHaveCount(0);
      await expect(win.locator(".editor-status-bar")).toContainText(/identity\.yaml/);
      // Model B starts with fresh histories: model A's edit is not offered.
      await expect(await undoButton(win)).toHaveAttribute("aria-disabled", "true");
      await expect(await undoButton(win)).toHaveAccessibleName("Undo");
      await expect(await redoButton(win)).toHaveAttribute("aria-disabled", "true");
      await expect(await redoButton(win)).toHaveAccessibleName("Redo");
    } finally {
      await closeBounded(session.app);
    }
  } finally {
    for (const folder of userDataDirs) {
      await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
    if (fixtureDir) {
      await rm(fixtureDir, { recursive: true, force: true }).catch(() => {});
    }
  }
});

test("reopening a saved desktop model preserves the move and clears Undo history", async () => {
  let fixtureDir = "";
  const userDataDirs: string[] = [];
  try {
    fixtureDir = await mkdtemp(join(tmpdir(), "archie-7-desktop-"));
    const copiedFixture = join(fixtureDir, "c4-shapes.yaml");
    await copyFile(fixture, copiedFixture);

    const session = await openStudio(copiedFixture);
    userDataDirs.push(session.folder);
    try {
      await expect(
        session.win.getByRole("heading", { name: "System context", exact: true }),
      ).toBeVisible();
      await dragAndSettle(session.win, copiedFixture);
      // The session on disk had exactly one labelled entry before quitting.
      await expect(await undoButton(session.win)).toHaveAccessibleName("Undo Move Shop platform");
    } finally {
      await closeBounded(session.app);
    }

    // The move persisted: the autosaved copy differs from the pristine fixture
    // (never the original — every write lands on the temp copy) and the shop's
    // stored placement is no longer the fixture's.
    expect(await readFile(copiedFixture, "utf8")).not.toBe(await readFile(fixture, "utf8"));
    const saved = await shopPlacementOnDisk(copiedFixture);
    const original = await shopPlacementOnDisk(fixture);
    expect(saved, "the drag moved the shop's stored placement").not.toEqual(original);

    // Quit and relaunch on the same file: a fresh process, a fresh session.
    const reopened = await openStudio(copiedFixture);
    userDataDirs.push(reopened.folder);
    try {
      const win = reopened.win;
      await expect(win.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
      const card = win.locator(`${SHOP_ROOT} rect.card`);
      await expect(card).toBeVisible({ timeout: 10000 });
      // The reopened drawing renders the persisted placement: the card's
      // rendered centre in diagram coordinates is exactly the stored one.
      // Screen boxes are deliberately not compared across processes — the
      // diagram fits its viewBox to the content bounds at activation, so the
      // same model renders at different screen offsets in the pre-edit
      // session (viewBox fitted before the move) and the reopened session.
      const centre = await shopDiagramCentre(win);
      expect(Math.abs(centre.x - saved.x), "the moved card x persisted").toBeLessThan(1.5);
      expect(Math.abs(centre.y - saved.y), "the moved card y persisted").toBeLessThan(1.5);
      // ...and starts with fresh histories: neither command has an entry.
      await expect(win.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
      await expect(await undoButton(win)).toHaveAttribute("aria-disabled", "true");
      await expect(await undoButton(win)).toHaveAccessibleName("Undo");
      await expect(await redoButton(win)).toHaveAttribute("aria-disabled", "true");
      await expect(await redoButton(win)).toHaveAccessibleName("Redo");
    } finally {
      await closeBounded(reopened.app);
    }
  } finally {
    for (const folder of userDataDirs) {
      await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
    if (fixtureDir) {
      await rm(fixtureDir, { recursive: true, force: true }).catch(() => {});
    }
  }
});
