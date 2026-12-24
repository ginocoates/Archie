// Ticket #9 (component authoring and interface connections) — desktop surface.
// Mirrors the hierarchy-expansion-desktop.spec.ts conventions: the real Electron
// app (apps/desktop/dist/main.cjs) launches on a private copy of the
// component-systems fixture and is driven with actual UI events; the original
// fixture is never mutated. Author components into Application A's empty view,
// connect them through a named interface, autosave settles, quit, relaunch on
// the same copy and re-drill — every assertion proves the authoring persisted
// through the real file.
//
// The suite also pins the render-only contract of ADR 0015: the ghost
// displacement that keeps parent shapes outside the scope boundary is pure
// presentation. The saved containers-system-a view still carries Data Store A's
// authored placement (520, 160) — never its displaced render position — and
// after the relaunch the ghost re-renders displaced clear of the boundary.
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { _electron } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";

// Playwright transpiles specs to CommonJS, so import.meta is unavailable;
// createRequire anchored at __dirname resolves the electron binary the same
// way as the #7/#8 desktop suites.
const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const fixture = resolve("tests/acceptance/component-systems.yaml");

// ELECTRON_RUN_AS_NODE would make a child run as plain Node instead of
// Electron (same guard as the #7/#8 suites).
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
// path, then force the wide docked-studio layout (1900×900 — same reasoning as
// #8: the drawing svg is fixed-width, so the reflowed panels must not land on
// top of the right-most card or the double-click drill misses).
async function openStudio(
  fixturePath: string,
): Promise<{ app: ElectronApplication; win: Page; folder: string }> {
  const folder = await mkdtemp(join(tmpdir(), "archie-9-user-"));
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

// Bounded, child-scoped teardown (same guard as #7/#8): graceful close first;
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

const card = (win: Page, id: string): Locator => win.locator(`[data-element="${id}"]`);
const arrow = (win: Page, id: string): Locator => win.locator(`[data-arrow="${id}"]`);
const ghost = (win: Page, id: string): Locator => win.locator(`[data-ghost="${id}"]`);
// The canvas title is a heading in drawing coordinates.
const heading = (win: Page): Locator => win.locator(".canvas-title");
const props = (win: Page): Locator => win.locator("aside.properties");
const nav = (win: Page): Locator => win.locator('aside[aria-label="Model navigator"]');
// The scoped boundary rect only (a scoped view whose parent is itself scoped
// renders a second, read-only parent boundary; exclude it to stay strict-safe).
const scopeBoundaryRect = (win: Page): Locator =>
  win.locator(".scope-boundary:not(.parent-scope-boundary) .scope-boundary-rect");
// The polite live region announcing arm/source/commit/expand states.
const live = (win: Page): Locator => win.locator('span[role="status"].sr-only').last();

// Element display names, keyed by the id the Identifier field lands on — used
// to assert the arrow-tool announcements verbatim.
const NAMES: Record<string, string> = {
  "component-a": "Component A",
  "component-b": "Component B",
};

// Back-to-back programmatic fills race the controlled form two ways: focus can
// move mid-fill and land one field's text in another (#8's desktop run saw
// Identifier's text in Name, "Application Bapplication-b"; #9's saw
// Responsibility's text appended to Name, "Component BStores data"), and the
// Responsibility <textarea> mirrors its content into a child text node that
// joins the wrapping <label>'s textContent — so getByLabel(..., { exact: true })
// stops matching once the field holds text. Playwright's label engine matches
// label text; getByRole matches the accessibility name, which textarea content
// cannot pollute. Role + name locators plus a read-back-and-refill loop handle
// both races. Real typing cannot hit either: focus settles long before a user
// types, and each keystroke re-renders between events.
async function fillVerified(
  form: Locator,
  fields: { role: "textbox" | "spinbutton"; label: string; value: string }[],
): Promise<void> {
  const locate = (f: (typeof fields)[number]) =>
    form.getByRole(f.role, { name: f.label, exact: true });
  for (const f of fields) await locate(f).fill(f.value);
  for (let round = 0; round < 4; round++) {
    const drifted: typeof fields = [];
    for (const f of fields) {
      const current = await locate(f).inputValue();
      if (current !== f.value) drifted.push(f);
    }
    if (drifted.length === 0) return;
    for (const f of drifted) await locate(f).fill(f.value);
  }
  throw new Error("form fields never settled — the controlled-form race persisted");
}

// Click-to-add (R9 N1/C1d): one palette click places a real card with the
// kind's default name and selects it; the readable name/responsibility/
// coordinates and the author-chosen identifier then fill through Properties
// (no dialog). The fills go through fillVerified — the controlled form races
// with back-to-back fills (#8's "Application Bapplication-b" class).
async function addComponent(
  win: Page,
  fields: { name: string; identifier: string; responsibility: string; x: number; y: number },
): Promise<void> {
  await win.getByRole("button", { name: "Component", exact: true }).click();
  // The new card lands selected, with its fields in Properties.
  const form = props(win).locator("form");
  await fillVerified(form, [
    { role: "textbox", label: "Name", value: fields.name },
    { role: "textbox", label: "Identifier", value: fields.identifier },
    { role: "textbox", label: "Responsibility", value: fields.responsibility },
    { role: "spinbutton", label: "X", value: String(fields.x) },
    { role: "spinbutton", label: "Y", value: String(fields.y) },
  ]);
  await form.getByLabel("Y", { exact: true }).press("Tab");
}

// Commit with the palette tool: select the source, arm Arrow, then click
// the target shape. The commit is immediate — no form —
// and lands blank until edited via Properties.
async function commitArrow(win: Page, source: string, target: string): Promise<void> {
  await card(win, source).click();
  await win.getByRole("button", { name: "Arrow", exact: true }).click();
  await expect(live(win).filter({ hasText: `${NAMES[source]} is the source` })).toBeVisible();
  await card(win, target).click();
  await expect(
    live(win).filter({ hasText: `Arrow added from ${NAMES[source]} to ${NAMES[target]}` }),
  ).toBeVisible();
}

// Fill a committed arrow's label/protocol through Properties (the committed
// arrow is selected, so Properties shows it). The identifier is immutable for
// an existing arrow (D7), so the form has no Identifier field. The fills go
// through fillVerified — same controlled-form race as the element form.
async function editArrow(win: Page, fields: { label: string; protocol: string }): Promise<void> {
  const form = props(win).locator("form");
  await fillVerified(form, [
    { role: "textbox", label: "Label", value: fields.label },
    { role: "textbox", label: "Protocol", value: fields.protocol },
  ]);
  await form.getByRole("textbox", { name: "Protocol", exact: true }).press("Enter");
}

// The placement a card carries after a reload, read from the user-facing
// properties form (select → X/Y fields). This suite used to
// follow #7/#8's diagramCentre pixel pattern, but the component silhouette
// insets its body 24px right and 12px down from the nominal card box (the tab
// strip, Drawing.tsx cardFaces), so a body-centre reading carries a known
// (+12, +6) offset from the authored placement. The form is the placement
// surface the architect actually uses, and the ghost/boundary assertions below
// prove the render is consistent with it.
async function authoredPlacement(win: Page, elementId: string): Promise<{ x: string; y: string }> {
  await card(win, elementId).click();
  const form = props(win).locator("form");
  const x = await form.getByLabel("X", { exact: true }).inputValue();
  const y = await form.getByLabel("Y", { exact: true }).inputValue();
  await expect(form).toHaveAttribute("aria-busy", "false");
  return { x, y };
}

// Wait for the debounced autosave to settle: the status bar must pass through
// "Unsaved" and land on "· Saved" (same pattern as #7/#8).
async function settleAutosave(win: Page): Promise<void> {
  const status = win.locator(".editor-status-bar");
  await expect(status).toContainText(/Unsaved/, { timeout: 5000 });
  await expect(status).toContainText(/· Saved/, { timeout: 15000 });
}

type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("locator has no bounding box");
  return box;
};
// Screen-space disjointness: a and b do not overlap (the 24px figure-space
// clearance of ADR 0015 dwarfs any stroke width, so screen space agrees).
const disjoint = (a: Box, b: Box): boolean =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

// The saved model, typed for the fields this suite asserts on.
type SavedModel = {
  elements: {
    id: string;
    kind?: string;
    name?: string;
    responsibility?: string;
  }[];
  relationships: {
    id: string;
    source?: string;
    target?: string;
    label?: string;
    protocol?: string;
  }[];
  diagrams: {
    id: string;
    kind?: string;
    title?: string;
    scope?: { element?: string } | null;
    placements: { element: string; x: number; y: number }[];
    relationships?: string[];
  }[];
};

test("components authored in Application A persist through quit and relaunch, and displacement stays render-only", async () => {
  let fixtureDir = "";
  const userDataDirs: string[] = [];
  try {
    fixtureDir = await mkdtemp(join(tmpdir(), "archie-9-desktop-"));
    const copiedFixture = join(fixtureDir, "component-systems.yaml");
    await copyFile(fixture, copiedFixture);

    // --- author components and an interface connection in Application A ---
    const session = await openStudio(copiedFixture);
    userDataDirs.push(session.folder);
    try {
      const win = session.win;
      await expect(heading(win)).toHaveText("System context");
      // Drill: System A → containers → Application A's empty component view.
      await card(win, "system-a")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("System A containers");
      await card(win, "application-a")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("Application A components");

      await addComponent(win, {
        name: "Component A",
        identifier: "component-a",
        responsibility: "Receives requests",
        x: 200,
        y: 160,
      });
      await expect(card(win, "component-a")).toBeVisible();
      await addComponent(win, {
        name: "Component B",
        identifier: "component-b",
        responsibility: "Stores data",
        x: 520,
        y: 160,
      });
      await expect(card(win, "component-b")).toBeVisible();

      // "Passes data" from Component A to Component B through Interface A: the
      // arrow commits immediately (blank), then the label/protocol fill through
      // Properties. The deterministic id is "arrow" — the fixture's only
      // relationship is component-c-interface, so "arrow" is free.
      await commitArrow(win, "component-a", "component-b");
      await expect(arrow(win, "arrow")).toHaveAttribute("aria-label", "Component A to Component B");
      await editArrow(win, { label: "Passes data", protocol: "Interface A" });
      // With a label the arrow gains a paper backdrop, so it is genuinely
      // visible (non-zero box).
      await expect(arrow(win, "arrow")).toBeVisible();
      await expect(arrow(win, "arrow")).toHaveAttribute(
        "aria-label",
        "Component A to Component B, Passes data, protocol Interface A",
      );

      // Autosave settles, then quit — every write lands on the temp copy.
      await settleAutosave(win);
    } finally {
      await closeBounded(session.app);
    }

    // --- the saved file carries the authoring AND the authored placements ---
    const saved = parse(await readFile(copiedFixture, "utf8")) as SavedModel;
    const view = saved.diagrams.find((candidate) => candidate.id === "components-application-a");
    expect(view, "the component view is on disk").toBeTruthy();
    expect(view?.kind).toBe("component");
    expect(view?.title).toBe("Application A components");
    expect(
      view?.placements.some((p) => p.element === "component-a" && p.x === 200 && p.y === 160),
      "Component A's authored placement is on disk",
    ).toBe(true);
    expect(
      view?.placements.some((p) => p.element === "component-b" && p.x === 520 && p.y === 160),
      "Component B's authored placement is on disk",
    ).toBe(true);
    expect(view?.relationships).toContain("arrow");

    const relationship = saved.relationships.find((r) => r.id === "arrow");
    expect(relationship, "the interface arrow is on disk").toBeTruthy();
    expect(relationship).toMatchObject({
      source: "component-a",
      target: "component-b",
      label: "Passes data",
      protocol: "Interface A",
    });
    const componentA = saved.elements.find((element) => element.id === "component-a");
    expect(componentA, "component-a is on disk").toBeTruthy();
    expect(componentA).toMatchObject({
      kind: "component",
      name: "Component A",
      responsibility: "Receives requests",
    });

    // ADR 0015's render-only contract: the parent view still carries Data
    // Store A's authored placement — the ghost displacement that kept it
    // outside the component boundary never touched the model.
    const containers = saved.diagrams.find((candidate) => candidate.id === "containers-system-a");
    expect(containers, "the containers view is on disk").toBeTruthy();
    expect(
      containers?.placements.some(
        (p) => p.element === "data-store-a" && p.x === 520 && p.y === 160,
      ),
      "Data Store A's authored placement is untouched on disk",
    ).toBe(true);

    // --- relaunch on the same file: the authoring re-renders, ghosts displaced ---
    const reopened = await openStudio(copiedFixture);
    userDataDirs.push(reopened.folder);
    try {
      const win = reopened.win;
      await expect(heading(win)).toHaveText("System context");
      await card(win, "system-a")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("System A containers");
      await card(win, "application-a")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("Application A components");

      // The authored components render at their authored positions. The card
      // silhouettes are visible; the exact placement is read back from each
      // card's properties form (the component body is inset from the nominal
      // card box, so a pixel centre would carry the known tab-strip offset).
      await expect(card(win, "component-a")).toBeVisible({ timeout: 10000 });
      await expect(card(win, "component-b")).toBeVisible();
      expect(await authoredPlacement(win, "component-a")).toEqual({ x: "200", y: "160" });
      expect(await authoredPlacement(win, "component-b")).toEqual({ x: "520", y: "160" });

      // The interface connection persists with both label lines.
      await expect(arrow(win, "arrow")).toBeVisible();
      await expect(arrow(win, "arrow")).toHaveAttribute(
        "aria-label",
        "Component A to Component B, Passes data, protocol Interface A",
      );
      await expect(win.locator('[data-arrow-label="arrow"] .arrow-label')).toContainText(
        "Passes data",
      );
      await expect(win.locator('[data-arrow-label="arrow"] .arrow-label')).toContainText(
        "Interface A",
      );

      // ADR 0015 re-renders after the relaunch: Data Store A's ghost sits
      // outside the (now grown) component boundary, wrapping the parent System
      // A boundary around both.
      await expect(ghost(win, "data-store-a")).toBeVisible();
      expect(
        disjoint(await boxOf(ghost(win, "data-store-a")), await boxOf(scopeBoundaryRect(win))),
      ).toBe(true);
      await expect(win.locator(".parent-scope-boundary .scope-boundary-label")).toHaveText(
        "System A",
      );

      // The pre-authored System B chain still reopens through the real file:
      // Application B's component diagram shows C, D and Interface B inside the
      // System B parent boundary (criteria 139-144, on the desktop surface).
      await nav(win).getByRole("button", { name: "System context", exact: true }).click();
      await expect(heading(win)).toHaveText("System context");
      await card(win, "system-b")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("System B containers");
      await card(win, "application-b")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("Application B components");
      await expect(card(win, "component-c")).toBeVisible();
      await expect(card(win, "component-d")).toBeVisible();
      await expect(arrow(win, "component-c-interface")).toHaveAttribute(
        "aria-label",
        "Component C to Component D, protocol Interface B",
      );
      await expect(
        win.locator('[data-arrow-label="component-c-interface"] .arrow-label'),
      ).toContainText("Interface B");
      await expect(win.locator(".parent-scope-boundary .scope-boundary-label")).toHaveText(
        "System B",
      );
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
