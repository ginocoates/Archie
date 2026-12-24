// Ticket #8 (hierarchy containers) — desktop surface for feature scenarios
// 125 ("Reopen a system's existing container diagram") and 132 ("Describe
// communication between an application and its store"), plus the disk side of
// the readable-identifier round-trip (model-identity:14, re-expressed under the
// arrow immediate-render model: the element id re-derived from the Name field
// lands on disk) and the blank-protocol negative (an arrow committed without a
// protocol serialises without the field). Mirrors the
// history-desktop.spec.ts conventions: the real Electron app
// (apps/desktop/dist/main.cjs) launches on a private copy of the hierarchy
// fixture and is driven with actual UI events; the original fixture is never
// mutated. Author → autosave settles → quit → relaunch on the same copy →
// re-drill System B → every assertion proves the hierarchy persisted through
// the real file.
//
// The authoring flow follows the #8 interaction model (R9 N9): click-to-add
// places a real card immediately and the readable name/technology/
// responsibility/coordinates are filled through Properties afterwards; arrows
// commit immediately via the two-stage palette tool (arm → source → target)
// and their label/protocol fill later through Properties. Double-click is pure
// navigation — the legacy System B (no child diagram) creates its containers
// view on the first double-click and persists it.
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { _electron } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";

// Playwright transpiles specs to CommonJS, so import.meta is unavailable;
// createRequire anchored at __dirname resolves the electron binary the same
// way as the #7/#58 desktop suites.
const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const fixture = resolve("tests/acceptance/hierarchy-systems.yaml");

// ELECTRON_RUN_AS_NODE would make a child run as plain Node instead of
// Electron (same guard as the #7/#58 suites).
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
// path, then force the wide docked-studio layout. The window is wider than
// #7's 1400 on purpose: the drawing svg is fixed-width (physical = coordinate
// width, Drawing.tsx), so it does not shrink when selecting a card opens the
// properties aside and reflows the grid. At 1400 the reflowed navigator +
// properties panels land on top of the right-most card, so the second click of
// a double-click hits a panel and the drill never fires. At 1900 the canvas
// column still fits the whole svg with the panels open, so the double-click
// lands on the card exactly as the feature describes ("double-clicks").
async function openStudio(
  fixturePath: string,
): Promise<{ app: ElectronApplication; win: Page; folder: string }> {
  const folder = await mkdtemp(join(tmpdir(), "archie-8-user-"));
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

// Bounded, child-scoped teardown (same guard as #7): graceful close first;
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
// The polite live region announcing arm/source/commit/expand states.
const live = (win: Page): Locator => win.locator('span[role="status"].sr-only').last();

// The navigator branch owned by `name`: the branch whose toggle button is
// named exactly `name`.
function branch(win: Page, name: string): Locator {
  return nav(win)
    .locator(".nav-branch")
    .filter({ has: win.getByRole("button", { name, exact: true }) });
}

// Element display names, keyed by the id the Name field re-derives to — used
// to assert the arrow-tool announcements verbatim.
const NAMES: Record<string, string> = {
  "application-b": "Application B",
  "data-store-b": "Data Store B",
};

// Click-to-add (R9 N1/C1d): one palette click places a real card with the
// kind's default name and selects it; the readable name/technology/
// responsibility/coordinates and the author-chosen identifier then fill through
// Properties (no dialog). The element edit form's Identifier field is always
// editable (the Name field does not re-derive the id for an existing element),
// so filling Identifier sets the readable id (application-b) and Apply
// persists it. The caller asserts the resulting card id.
async function addElement(
  win: Page,
  palette: "Container" | "Database",
  fields: {
    name: string;
    identifier: string;
    technology?: string;
    responsibility?: string;
    x?: number;
    y?: number;
  },
): Promise<void> {
  await win.getByRole("button", { name: palette, exact: true }).click();
  // The new card lands selected, with its fields in Properties.
  const form = props(win).locator("form");
  // Name and Identifier are the pair that raced: back-to-back fills on the
  // controlled form could let the Identifier text land in Name (the observed
  // "Application Bapplication-b"). Commit each before filling the next, then
  // fill the remaining fields in one pass — they never raced, and pausing on
  // them only invites the re-render the form does while its draft updates.
  // The toHaveValue assertions are not enough on their own: a controlled input
  // can hold the typed value for an instant before React's next render settles
  // it back (the observed "container" landing in Identifier), so each fill is
  // re-asserted until the draft has actually committed.
  const name = form.getByLabel("Name", { exact: true });
  await name.fill(fields.name);
  await expect(name).toHaveValue(fields.name);
  const identifier = form.getByLabel("Identifier", { exact: true });
  await identifier.fill(fields.identifier);
  await expect(identifier).toHaveValue(fields.identifier);
  if ((await identifier.inputValue()) !== fields.identifier) {
    // The draft re-rendered the field back to its pre-fill value: fill again.
    await identifier.fill(fields.identifier);
    await expect(identifier).toHaveValue(fields.identifier);
  }
  if (fields.technology !== undefined)
    await form.getByLabel("Technology", { exact: true }).fill(fields.technology);
  if (fields.responsibility !== undefined)
    await form.getByLabel("Responsibility", { exact: true }).fill(fields.responsibility);
  if (fields.x !== undefined) await form.getByLabel("X", { exact: true }).fill(String(fields.x));
  if (fields.y !== undefined) await form.getByLabel("Y", { exact: true }).fill(String(fields.y));
  await form.locator("input:focus, textarea:focus").press("Tab");
}

// Commit with the palette tool: select the source, arm Arrow, then click
// the target shape. The commit is immediate — no form —
// and lands blank until edited via Properties. An ordinary (non-moving) click
// is never swallowed by the drag machinery, so both stages resolve through
// pick() → armAsSource / chooseTarget.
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
// an existing arrow (D7), so the form has no Identifier field.
async function editArrow(win: Page, fields: { label?: string; protocol?: string }): Promise<void> {
  const form = props(win).locator("form");
  if (fields.label !== undefined)
    await form.getByLabel("Label", { exact: true }).fill(fields.label);
  if (fields.protocol !== undefined)
    await form.getByLabel("Protocol", { exact: true }).fill(fields.protocol);
  await form
    .getByRole("textbox", {
      name: fields.protocol === undefined ? "Label" : "Protocol",
      exact: true,
    })
    .press("Enter");
}

// A card's rendered centre in diagram coordinates — what the drawing actually
// shows. The card body's screen box maps through the live SVG transform
// (inverse screen CTM), so the reading is independent of the viewBox the
// diagram fitted to when it was activated (#7's tolerance pattern).
async function diagramCentre(win: Page, elementId: string): Promise<{ x: number; y: number }> {
  return win.evaluate((id) => {
    const body = document.querySelector(`[data-element="${id}"] .card`);
    const svg = document.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM();
    if (!matrix || !svg || !body) throw new Error("card body or drawing svg missing");
    const bounds = body.getBoundingClientRect();
    const centre = new DOMPoint(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    ).matrixTransform(matrix.inverse());
    return { x: centre.x, y: centre.y };
  }, elementId);
}

// Wait for the debounced autosave to settle: the status bar must pass through
// "Unsaved" and land on "· Saved" (same pattern as #7's dragAndSettle).
async function settleAutosave(win: Page): Promise<void> {
  const status = win.locator(".editor-status-bar");
  await expect(status).toContainText(/Unsaved/, { timeout: 5000 });
  await expect(status).toContainText(/· Saved/, { timeout: 15000 });
}

// The saved model, typed for the fields this suite asserts on.
type SavedModel = {
  elements: {
    id: string;
    kind?: string;
    name?: string;
    shape?: string;
    technology?: string;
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

test("criteria 125, 132 and the hierarchy persist through quit and relaunch", async () => {
  let fixtureDir = "";
  const userDataDirs: string[] = [];
  try {
    fixtureDir = await mkdtemp(join(tmpdir(), "archie-8-desktop-"));
    const copiedFixture = join(fixtureDir, "hierarchy-systems.yaml");
    await copyFile(fixture, copiedFixture);

    // --- author the state scenario 125's Given describes ---
    const session = await openStudio(copiedFixture);
    userDataDirs.push(session.folder);
    try {
      const win = session.win;
      // The menu bar is [File] [Edit] [View] (R7-j): no duplicate Open/Save,
      // and the file commands live in the File menu.
      await expect(win.getByRole("button", { name: "File", exact: true })).toBeVisible();
      await expect(heading(win)).toHaveText("System context");
      // The fixture has no container view for System B (legacy): the first
      // double-click creates its containers diagram and activates it.
      await card(win, "system-b")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(live(win).filter({ hasText: "Expanded System B." })).toBeVisible();
      await expect(heading(win)).toHaveText("System B containers");

      // Click-to-add: one palette click places the card, Properties fills the
      // readable fields and the author-chosen identifier (application-b).
      await addElement(win, "Container", {
        name: "Application B",
        identifier: "application-b",
        x: 300,
        y: 200,
      });
      await expect(card(win, "application-b")).toBeVisible();
      await addElement(win, "Database", {
        name: "Data Store B",
        identifier: "data-store-b",
        technology: "Technology B",
        responsibility: "Stores records",
        x: 700,
        y: 200,
      });
      await expect(card(win, "data-store-b")).toBeVisible();

      // Criterion 132: "Stores a record" from Application B to Data Store B
      // using Protocol A. The arrow commits immediately (blank), then the
      // label/protocol fill through Properties; the deterministic id is
      // "arrow" (the first new relationship on this model).
      await commitArrow(win, "application-b", "data-store-b");
      // The committed blank arrow is stroke-only and dead-horizontal (both
      // cards share y=200, no card between them to route over), so its
      // geometric box has zero height. Assert it by its deterministic id and
      // bare-pair description rather than a fragile visibility check — the web
      // spec uses the same approach for stroke-only blank arrows. The group's
      // aria-label is React-owned, but Chromium can report a computed name over
      // sibling SVG text while the commit's re-render is still settling (the
      // observed "…Data Store BTechnology B"), so the readback waits for the
      // attribute to hold the bare pair.
      await expect
        .poll(() => arrow(win, "arrow").getAttribute("aria-label"), { timeout: 10000 })
        .toBe("Application B to Data Store B");
      await editArrow(win, { label: "Stores a record", protocol: "Protocol A" });
      // With a label the arrow gains a paper backdrop, so it is now genuinely
      // visible (non-zero box).
      await expect(arrow(win, "arrow")).toBeVisible();

      // The blank-protocol negative: a second arrow committed with a label but
      // no protocol at all — deterministic id "arrow-2". Same settle-guarded
      // readback as the first arrow above.
      await commitArrow(win, "application-b", "data-store-b");
      await expect
        .poll(() => arrow(win, "arrow-2").getAttribute("aria-label"), { timeout: 10000 })
        .toBe("Application B to Data Store B");
      await editArrow(win, { label: "Sends input" });
      await expect(arrow(win, "arrow-2")).toBeVisible();

      // Autosave settles, then quit — every write lands on the temp copy.
      await settleAutosave(win);
    } finally {
      await closeBounded(session.app);
    }

    // --- the saved file carries the whole hierarchy ---
    const saved = parse(await readFile(copiedFixture, "utf8")) as SavedModel;
    const view = saved.diagrams.find((candidate) => candidate.id === "containers-system-b");
    expect(view, "the containers view is on disk").toBeTruthy();
    expect(view?.kind).toBe("container");
    expect(view?.title).toBe("System B containers");
    expect(view?.scope?.element).toBe("system-b");
    expect(
      view?.placements.some((p) => p.element === "application-b" && p.x === 300 && p.y === 200),
      "Application B's authored placement is on disk",
    ).toBe(true);
    expect(
      view?.placements.some((p) => p.element === "data-store-b" && p.x === 700 && p.y === 200),
      "Data Store B's authored placement is on disk",
    ).toBe(true);
    expect(view?.relationships).toContain("arrow");
    expect(view?.relationships).toContain("arrow-2");

    const relationship = (id: string) => saved.relationships.find((r) => r.id === id);
    expect(relationship("arrow")).toMatchObject({
      source: "application-b",
      target: "data-store-b",
      label: "Stores a record",
      protocol: "Protocol A",
    });
    // The readable-identifier round-trip (model-identity:14, re-expressed):
    // the author-chosen element identifier lands on disk (the arrow identifier
    // is immutable after the immediate commit, D7, so the readable id is the
    // element's).
    const app = saved.elements.find((element) => element.id === "application-b");
    expect(app, "application-b is on disk").toBeTruthy();
    expect(app?.name).toBe("Application B");
    // ...and the blank-protocol negative: created without a protocol, so the
    // field is omitted entirely rather than serialised as an empty string.
    const plain = relationship("arrow-2");
    expect(plain, "arrow-2 is on disk").toBeTruthy();
    expect(plain?.label).toBe("Sends input");
    expect("protocol" in (plain ?? {})).toBe(false);

    const store = saved.elements.find((element) => element.id === "data-store-b");
    expect(store).toMatchObject({
      kind: "container",
      shape: "cylinder",
      name: "Data Store B",
      technology: "Technology B",
      responsibility: "Stores records",
    });

    // --- relaunch on the same file: the existing diagram reopens ---
    const reopened = await openStudio(copiedFixture);
    userDataDirs.push(reopened.folder);
    try {
      const win = reopened.win;
      await expect(heading(win)).toHaveText("System context");
      // Scenario 125: System B is collapsed in the context (a plain card);
      // double-click reopens the existing diagram — no second view is made.
      await card(win, "system-b")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("System B containers");

      // Unrelated parent shapes are no longer projected into a drill-down.
      await expect(ghost(win, "person-a")).toHaveCount(0);
      await expect(ghost(win, "system-a")).toHaveCount(0);

      // Criterion 125: the authored positions persist — the rendered centres
      // in diagram coordinates match the placements on disk (#7 tolerance).
      await expect(card(win, "application-b")).toBeVisible({ timeout: 10000 });
      await expect(card(win, "data-store-b")).toBeVisible();
      const appCentre = await diagramCentre(win, "application-b");
      const storeCentre = await diagramCentre(win, "data-store-b");
      expect(Math.abs(appCentre.x - 300), "Application B's x persisted").toBeLessThan(1.5);
      expect(Math.abs(appCentre.y - 200), "Application B's y persisted").toBeLessThan(1.5);
      expect(Math.abs(storeCentre.x - 700), "Data Store B's x persisted").toBeLessThan(1.5);
      expect(Math.abs(storeCentre.y - 200), "Data Store B's y persisted").toBeLessThan(1.5);

      // Criterion 125: the navigator lists exactly one container diagram for
      // System B — the reopened view, under the System B branch.
      await expect(
        branch(win, "System B").getByRole("button", { name: "System B containers" }),
      ).toHaveCount(1);
      await expect(win.getByRole("button", { name: "System B containers" })).toHaveCount(1);

      // Criterion 132: the arrow identifies its label and protocol after the
      // relaunch, and the store card shows its technology and responsibility.
      await expect(arrow(win, "arrow")).toBeVisible();
      await expect(arrow(win, "arrow")).toHaveAttribute(
        "aria-label",
        "Application B to Data Store B, Stores a record, protocol Protocol A",
      );
      await expect(win.locator('[data-arrow-label="arrow"] .arrow-label')).toContainText(
        "Stores a record",
      );
      await expect(win.locator('[data-arrow-label="arrow"] .arrow-label')).toContainText(
        "Protocol A",
      );
      // The protocol-free arrow keeps its deterministic id and renders without
      // a protocol clause.
      await expect(arrow(win, "arrow-2")).toBeVisible();
      await expect(arrow(win, "arrow-2")).toHaveAttribute(
        "aria-label",
        "Application B to Data Store B, Sends input",
      );
      const storeCard = card(win, "data-store-b");
      await expect(storeCard.locator(".card-tech")).toHaveText("Technology B");
      await expect(storeCard).toContainText("Stores records");
      await expect(storeCard.locator("title")).toHaveText(
        "Data Store B, Database, Stores records · F2 to rename",
      );

      // The code view persists through the round-trip: back at the System
      // context, drill System A → Application A → Component A to its code view
      // (the hierarchy floor, empty in #8).
      await nav(win).getByRole("button", { name: "System context", exact: true }).click();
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
      await card(win, "component-a")
        .locator("rect.card")
        .first()
        .dblclick({ position: { x: 10, y: 12 } });
      await expect(heading(win)).toHaveText("Component A code");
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

test("navigator focus of an existing element never drills into its child view", async () => {
  const { app, win, folder } = await openStudio(fixture);
  try {
    const systemRow = nav(win).getByRole("button", { name: "System A", exact: true });
    await systemRow.click();
    await expect(card(win, "system-a")).toHaveAttribute("aria-pressed", "true");
    await expect(heading(win)).toHaveText("System context");
    await expect(
      nav(win).getByRole("button", { name: "Expand System A", exact: true }),
    ).toBeVisible();
    const face = card(win, "system-a").locator("rect.card").first();
    await face.click({ position: { x: 10, y: 12 } });
    await expect(
      nav(win).getByRole("button", { name: "Collapse System A", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(heading(win)).toHaveText("System context");
    await card(win, "system-a")
      .locator("rect.card")
      .first()
      .dblclick({ position: { x: 10, y: 12 } });
    await expect(heading(win)).toHaveText("System A containers");
    await systemRow.click();
    await expect(heading(win)).toHaveText("System A containers");
    await systemRow.dblclick();
    await expect(heading(win)).toHaveText("System context");
    await expect(card(win, "system-a")).toHaveAttribute("aria-pressed", "true");
    await expect(card(win, "system-a")).toBeFocused();
  } finally {
    await closeBounded(app);
    await rm(folder, { recursive: true, force: true });
  }
});

test("navigator background opens the native diagram creation form", async () => {
  const { app, win, folder } = await openStudio(fixture);
  try {
    const dock = nav(win);
    await dock.press("Shift+F10");
    const menu = win.getByRole("menu", { name: "Model navigator" });
    await menu.getByRole("menuitem", { name: "New deployment diagram…" }).click();
    const create = win.getByRole("dialog", { name: "New deployment diagram" });
    await expect(create.getByLabel("Environment name")).toBeFocused();
    await create.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(create).toBeHidden();
    await expect(dock).toBeFocused();
  } finally {
    await closeBounded(app);
    await rm(folder, { recursive: true, force: true });
  }
});

test("Mac held Option previews and connects an arrow from a selected parent shape", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-parent-arrow-"));
  const model = join(dir, "model.yaml");
  await copyFile(fixture, model);
  const session = await openStudio(model);
  try {
    const { win } = session;
    await card(win, "system-a")
      .locator("rect.card")
      .first()
      .dblclick({ position: { x: 10, y: 12 } });
    await expect(heading(win)).toHaveText("System A containers");
    const parent = ghost(win, "person-a");
    await parent.click();
    await expect(parent).toHaveAttribute("aria-pressed", "true");
    await win.keyboard.down("Alt");
    await expect(win.locator(".connect-source")).toHaveCount(1);
    const target = card(win, "application-a").locator(".card-name");
    await target.hover();
    await expect(win.locator(".option-connect-preview")).toHaveCount(1);
    await win.mouse.down();
    await win.mouse.up();
    await expect(win.locator(".option-connect-preview")).toHaveCount(0);
    await win.keyboard.up("Alt");
    await expect(win.locator('g[data-arrow][aria-label="Person A to Application A"]')).toHaveCount(
      1,
    );
    await expect(win.locator(".connect-source")).toHaveCount(0);
  } finally {
    await closeBounded(session.app);
    await rm(session.folder, { recursive: true, force: true, maxRetries: 3 });
    await rm(dir, { recursive: true, force: true });
  }
});

test("Mac canvas focus has no full-canvas border and no diagram creation menu", async () => {
  const session = await openStudio(fixture);
  try {
    const { win } = session;
    const canvas = win.getByLabel("Drawing canvas", { exact: true });
    await canvas.press("Shift+F10");
    const menu = win.getByRole("menu", { name: "Drawing canvas", exact: true });
    await expect(menu).toHaveCount(0);
    await win.keyboard.press("Escape");
    await expect(canvas).toBeFocused();
    await expect(canvas).toHaveCSS("outline-style", "none");
    await expect(canvas.locator(".canvas-title-hit")).toHaveCSS("stroke-width", "2px");
  } finally {
    await closeBounded(session.app);
    await rm(session.folder, { recursive: true, force: true, maxRetries: 3 });
  }
});

test("desktop toolbar shares save and history; a long title leaves save status readable", async () => {
  const root = await mkdtemp(join(tmpdir(), "archie-toolbar-"));
  const path = join(root, "toolbar.archie.yaml");
  const name = "Long project name ".repeat(10).trim();
  const original = (await readFile(fixture, "utf8")).replace(
    "name: Expansion fixture",
    "name: " + name,
  );
  await writeFile(path, original);
  const session = await openStudio(path);
  try {
    const { app, win } = session;
    const toolbar = win.getByRole("toolbar", { name: "Editor tools" });
    const undo = toolbar.getByRole("button", { name: "Undo", exact: true });
    const redo = toolbar.getByRole("button", { name: "Redo", exact: true });
    const title = win.locator(".status-document-title");
    const status = win.locator(".editor-status-bar > [role=status]");
    await expect(title).toHaveText(name);
    await expect(undo).toBeDisabled();

    await win.getByRole("button", { name: "View", exact: true }).click();
    await win.getByRole("menuitemcheckbox", { name: "Toolbar", exact: true }).click();
    await win.keyboard.press("Escape");
    await expect(toolbar).toHaveCount(0);
    expect(await readFile(path, "utf8")).toBe(original);
    await win.getByRole("button", { name: "View", exact: true }).click();
    await win.getByRole("menuitemcheckbox", { name: "Toolbar", exact: true }).click();
    await win.keyboard.press("Escape");

    const people = win.locator("g[data-element]:not([data-instance])");
    const person = win.getByRole("button", { name: "Person", exact: true });
    const oldCount = await people.count();
    await person.click();
    await expect(people).toHaveCount(oldCount + 1);
    await undo.click();
    await expect(people).toHaveCount(oldCount);
    await redo.click();
    await expect(people).toHaveCount(oldCount + 1);
    await toolbar.getByRole("button", { name: "Save", exact: true }).click();
    await expect(status).toContainText("Saved");

    await app.evaluate(() => {
      const { BrowserWindow } = process.mainModule!.require("electron");
      BrowserWindow.getAllWindows()[0].setContentSize(360, 710);
    });
    const widths = await title.evaluate((element) => [element.clientWidth, element.scrollWidth]);
    expect(widths[1]).toBeGreaterThan(widths[0]);
    const bounds = (await status.boundingBox())!;
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(await win.evaluate(() => innerWidth));
  } finally {
    await closeBounded(session.app);
    await rm(session.folder, { recursive: true, force: true, maxRetries: 3 });
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
});
