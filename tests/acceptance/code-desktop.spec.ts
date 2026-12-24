// Ticket #10 (design code constructs inside a component) — desktop surface.
// Mirrors the components-desktop.spec.ts conventions: the real
// Electron app (apps/desktop/dist/main.cjs) launches on a private copy of the
// code-design fixture and is driven with actual UI events; the original
// fixture is never mutated. Session 1 re-opens a pre-authored code view
// (Component A's Class D), authors an interface, a class and their implements
// relationship live into Component G's empty code view, autosave settles, quit.
// The saved file is then read straight off disk, and a relaunch re-renders the
// authoring — every assertion proves the authoring persisted through the real
// file and the construct kinds survive the round trip.
//
// The suite also pins the render-only contract of ADR 0015 at the code level:
// the ghost displacement that keeps parent components outside Component G's
// empty code boundary is pure presentation. The saved code-component-c view
// still carries its authored placements — never their displaced render
// positions — and after the relaunch the ghosts re-render displaced clear.
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { _electron } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";

// Playwright transpiles specs to CommonJS, so import.meta is unavailable;
// createRequire anchored at __dirname resolves the electron binary the same
// way as the #7/#8/#9 desktop suites.
const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const fixture = resolve("tests/acceptance/code-design.yaml");

// ELECTRON_RUN_AS_NODE would make a child run as plain Node instead of
// Electron (same guard as the #7/#8/#9 suites).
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
// #8/#9: the drawing svg is fixed-width, so the reflowed panels must not land
// on top of the right-most card or the double-click drill misses).
async function openStudio(
  fixturePath: string,
): Promise<{ app: ElectronApplication; win: Page; folder: string }> {
  const folder = await mkdtemp(join(tmpdir(), "archie-10-user-"));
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

// Bounded, child-scoped teardown (same guard as #7/#8/#9): graceful close
// first; if the unsaved-changes lifecycle blocks it, terminate ONLY the
// Electron child this test launched via app.process().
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
// The polite live region announcing arm/source/commit states.
const live = (win: Page): Locator => win.locator('span[role="status"].sr-only').last();

// Element display names, keyed by the id the Identifier field lands on — used
// to assert the arrow-tool announcements verbatim.
const NAMES: Record<string, string> = {
  applier: "Applier",
  "order-handler": "OrderHandler",
};

// Back-to-back programmatic fills race the controlled form two ways (the #9
// desktop suite's long comment): focus can move mid-fill and land one field's
// text in another, and a <textarea> mirrors its content into a child text node
// that joins the wrapping <label>'s textContent. Role + name locators plus a
// read-back-and-refill loop handle both races.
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

// Click-to-place a code construct (archie #10): one palette click places a
// real card with the kind's default name and selects it; the readable
// name/identifier/detail and coordinates then fill through Properties. The
// detail field's label follows the kind (Attributes, Operations, Signature,
// Definition, Columns) — the model field stays responsibility.
async function addCodeConstruct(
  win: Page,
  kind: "Interface" | "Class" | "Function" | "Type" | "Table",
  fields: {
    name: string;
    identifier: string;
    detailLabel: string;
    detail: string;
    x: number;
    y: number;
  },
): Promise<void> {
  await win.getByRole("button", { name: kind, exact: true }).click();
  // The new card lands selected, with its fields in Properties.
  const form = props(win).locator("form");
  await fillVerified(form, [
    { role: "textbox", label: "Name", value: fields.name },
    { role: "textbox", label: "Identifier", value: fields.identifier },
    { role: "textbox", label: fields.detailLabel, value: fields.detail },
    { role: "spinbutton", label: "X", value: String(fields.x) },
    { role: "spinbutton", label: "Y", value: String(fields.y) },
  ]);
  await form.getByLabel("Y", { exact: true }).press("Tab");
}

// Commit with the palette tool: select the source, arm Arrow, then click
// the target shape. The commit is immediate — no form —
// and lands blank until edited via Properties. The fixture copy carries no
// relationships, so the deterministic id is "arrow".
async function commitArrow(win: Page, source: string, target: string): Promise<void> {
  await card(win, source).click();
  await win.getByRole("button", { name: "Arrow", exact: true }).click();
  await expect(live(win).filter({ hasText: `${NAMES[source]} is the source` })).toBeVisible();
  await card(win, target).click();
  await expect(
    live(win).filter({ hasText: `Arrow added from ${NAMES[source]} to ${NAMES[target]}` }),
  ).toBeVisible();
}

// Fill a committed arrow's label through Properties (the committed arrow is
// selected, so Properties shows it). The identifier is immutable for an
// existing arrow (D7), so the form has no Identifier field.
async function editArrowLabel(win: Page, label: string): Promise<void> {
  const form = props(win).locator("form");
  await fillVerified(form, [{ role: "textbox", label: "Label", value: label }]);
  await form.getByRole("textbox", { name: "Label", exact: true }).press("Enter");
}

// Wait for the debounced autosave to settle: the status bar must pass through
// "Unsaved" and land on "· Saved" (same pattern as #7/#8/#9).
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
  }[];
  diagrams: {
    id: string;
    kind?: string;
    title?: string;
    placements: { element: string; x: number; y: number }[];
    relationships?: string[];
  }[];
};

test("code constructs authored in Component G persist through quit and relaunch, and displacement stays render-only", async () => {
  let fixtureDir = "";
  const userDataDirs: string[] = [];
  try {
    fixtureDir = await mkdtemp(join(tmpdir(), "archie-10-desktop-"));
    const copiedFixture = join(fixtureDir, "code-design.yaml");
    await copyFile(fixture, copiedFixture);

    // --- session 1: re-open a pre-authored code view, then author live ---
    const session = await openStudio(copiedFixture);
    userDataDirs.push(session.folder);
    try {
      const win = session.win;
      await expect(heading(win)).toHaveText("System context");
      // Drill: System A → containers → Application A components → Component A's
      // code view. The pre-authored Class D re-renders from the real file
      // (criterion 146 on the desktop surface).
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
      await card(win, "component-a")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("Component A code");
      await expect(card(win, "class-d")).toBeVisible();
      await expect(card(win, "class-d")).toContainText("Class D");
      await expect(card(win, "class-d").locator('[data-code-glyph="class"]')).toBeVisible();
      await expect(card(win, "class-d")).toContainText("Class");
      await expect(card(win, "class-d")).toContainText("orderId: string");

      // The navigator lists the code diagram and reaches Component G's: the
      // branch path of the active view stays expanded, so the Component G
      // branch is one click away and its entry one more.
      await expect(
        nav(win).getByRole("button", { name: "Component A code", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await nav(win).getByRole("button", { name: "Expand Component G", exact: true }).click();
      await nav(win).getByRole("button", { name: "Component G code", exact: true }).click();
      await expect(heading(win)).toHaveText("Component G code");
      await expect(win.getByText("Add a class, interface, function, type or table")).toBeVisible();

      // Author the interface with its operation, the class with its attribute,
      // then connect the implementing class to its interface.
      await addCodeConstruct(win, "Interface", {
        name: "Applier",
        identifier: "applier",
        detailLabel: "Operations",
        detail: "apply(value): Result",
        x: 160,
        y: 280,
      });
      await expect(card(win, "applier")).toBeVisible();
      await addCodeConstruct(win, "Class", {
        name: "OrderHandler",
        identifier: "order-handler",
        detailLabel: "Attributes",
        detail: "name: String",
        x: 400,
        y: 280,
      });
      await expect(card(win, "order-handler")).toBeVisible();
      await commitArrow(win, "order-handler", "applier");
      await expect(arrow(win, "arrow")).toHaveAttribute("aria-label", "OrderHandler to Applier");
      await editArrowLabel(win, "implements");
      await expect(arrow(win, "arrow")).toBeVisible();
      await expect(arrow(win, "arrow")).toHaveAttribute(
        "aria-label",
        "OrderHandler to Applier, implements",
      );

      // Autosave settles, then quit — every write lands on the temp copy.
      await settleAutosave(win);
    } finally {
      await closeBounded(session.app);
    }

    // --- the saved file carries the authoring AND the authored placements ---
    const saved = parse(await readFile(copiedFixture, "utf8")) as SavedModel;
    const view = saved.diagrams.find((candidate) => candidate.id === "code-component-g");
    expect(view, "Component G's code view is on disk").toBeTruthy();
    expect(view?.kind).toBe("code");
    expect(view?.title).toBe("Component G code");
    expect(
      view?.placements.some((p) => p.element === "applier" && p.x === 160 && p.y === 280),
      "Applier's authored placement is on disk",
    ).toBe(true);
    expect(
      view?.placements.some((p) => p.element === "order-handler" && p.x === 400 && p.y === 280),
      "OrderHandler's authored placement is on disk",
    ).toBe(true);
    expect(view?.relationships).toContain("arrow");

    const relationship = saved.relationships.find((r) => r.id === "arrow");
    expect(relationship, "the implements arrow is on disk").toBeTruthy();
    expect(relationship).toMatchObject({
      source: "order-handler",
      target: "applier",
      label: "implements",
    });
    const applier = saved.elements.find((element) => element.id === "applier");
    expect(applier, "applier is on disk").toBeTruthy();
    expect(applier).toMatchObject({
      kind: "interface",
      name: "Applier",
      responsibility: "apply(value): Result",
    });
    const orderHandler = saved.elements.find((element) => element.id === "order-handler");
    expect(orderHandler, "order-handler is on disk").toBeTruthy();
    expect(orderHandler).toMatchObject({
      kind: "class",
      name: "OrderHandler",
      responsibility: "name: String",
    });

    // ADR 0015's render-only contract: Component C's code view still carries
    // its authored placements — the ghost displacement that kept Component G's
    // parent shapes outside the empty code boundary never touched the model.
    const codeC = saved.diagrams.find((candidate) => candidate.id === "code-component-c");
    expect(codeC, "Component C's code view is on disk").toBeTruthy();
    expect(
      codeC?.placements.some((p) => p.element === "class-b" && p.x === 60 && p.y === 200),
      "Class B's authored placement is untouched on disk",
    ).toBe(true);
    expect(
      codeC?.placements.some((p) => p.element === "interface-b" && p.x === 280 && p.y === 200),
      "Interface B's authored placement is untouched on disk",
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
      await card(win, "component-g")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("Component G code");

      // The authored constructs render with their kind labels and detail.
      await expect(card(win, "applier")).toBeVisible({ timeout: 10000 });
      await expect(card(win, "applier")).toContainText("Interface");
      await expect(card(win, "applier")).toContainText("apply(value): Result");
      await expect(card(win, "order-handler")).toContainText("Class");
      await expect(card(win, "order-handler")).toContainText("name: String");

      // The implements connection persists with its label.
      await expect(arrow(win, "arrow")).toBeVisible();
      await expect(arrow(win, "arrow")).toHaveAttribute(
        "aria-label",
        "OrderHandler to Applier, implements",
      );
      await expect(win.locator('[data-arrow-label="arrow"] .arrow-label')).toContainText(
        "implements",
      );

      // After reopen, only connected immediate-parent components are visible.
      const boundary = await boxOf(scopeBoundaryRect(win));
      for (const id of ["component-c", "component-f"]) {
        await expect(ghost(win, id)).toBeVisible();
        expect(disjoint(await boxOf(ghost(win, id)), boundary)).toBe(true);
      }
      for (const id of ["component-a", "component-e", "other-system"]) {
        await expect(ghost(win, id)).toHaveCount(0);
      }
      await expect(win.locator(".parent-scope-boundary .scope-boundary-label")).toHaveText(
        "Application A",
      );

      // The navigator still lists exactly one code diagram for Component G,
      // marked current, and reaches Component A's pre-authored code view.
      await expect(
        nav(win).getByRole("button", { name: "Component G code", exact: true }),
      ).toHaveCount(1);
      await nav(win).getByRole("button", { name: "Expand Component A", exact: true }).click();
      await nav(win).getByRole("button", { name: "Component A code", exact: true }).click();
      await expect(heading(win)).toHaveText("Component A code");
      await expect(card(win, "class-d")).toBeVisible();
      await expect(card(win, "class-d")).toContainText("orderId: string");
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
