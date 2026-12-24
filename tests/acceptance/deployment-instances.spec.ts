import { openFileExport } from "./support/open-file-export";
import { placeFromNavigator } from "./support/place-existing";
import { openNavigatorCreateForm } from "./support/canvas-menu";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

import type { Locator, Page } from "@playwright/test";
import type { Diagram, Instance, Model, Point } from "@archie/model/context";

// Archie #17 (place and count instances in each environment) — rendered web
// acceptance suite. Features pinned: features/deployment-diagrams.feature
//   :29 Place a container instance in a nested execution environment
//   :52 Count replicas on specified hosts
//   :59 Change a replica count in one environment
//   :65 Move one individually placed replica
//   :77 Delete an instance (keeps the shared element)
//   :83 Undo restores an environment's instances with the same count
// The earlier scenarios (:3–:47) belong to archie #16 and are not re-driven.
//
// The fixture (tests/acceptance/deployment-instances.yaml) carries the bare
// context — System B with Application B as its container — and no deployment
// diagrams, so every instance is placed through the editor's own flows.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const instance = (page: Page, id: string): Locator => page.locator(`[data-instance="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const dock = (page: Page): Locator =>
  page.locator('aside.panel-right[aria-label="Model navigator"]');
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const dialog = (page: Page): Locator => page.locator("dialog");
const properties = (page: Page): Locator => page.locator("aside.properties");

// The r6 drag contract: the gesture presses GRAB_OFFSET px off the card centre
// and the shape's centre tracks that point, so the net centre displacement
// equals the net pointer displacement. > 4 CSS px is a move; < 4 stays a click.
const GRAB_OFFSET = { x: 30, y: 20 };
const PAST_THRESHOLD = { x: 6, y: 4 };

interface WireView {
  readonly session: string;
  readonly revision: number;
  readonly model: Model | null;
}

interface LoadedView extends WireView {
  readonly model: Model;
}

interface WireIntent {
  readonly type: string;
  readonly diagramId?: string;
  readonly instanceId?: string;
  readonly position?: Point;
  readonly instance?: { readonly id: string; readonly element: string; readonly count: number };
}

interface WireCommand {
  readonly id: number;
  readonly kind: string;
  readonly intent?: WireIntent;
}

interface Wire {
  readonly commands: readonly WireCommand[];
  readonly views: readonly {
    readonly id: number;
    readonly view: WireView;
    readonly error?: string;
  }[];
}

declare global {
  interface Window {
    __archieDeploymentWire?: Wire;
  }
}

// Wrap window.Worker before the page scripts run so every command sent to the
// model worker and every reply back from it is recorded for assertions. The
// hosted fixture injects its own Worker wrapper (the fixture import) as an
// inline head script, which runs after init scripts, so this composes with it:
// fixture wrapper -> this wrapper -> native worker.
async function installWire(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type RequestMessage = {
      readonly id: number;
      readonly command: {
        readonly kind: string;
        readonly intent?: Record<string, unknown>;
      };
    };
    type ReplyMessage = {
      readonly id: number;
      readonly view: {
        readonly session: string;
        readonly revision: number;
        readonly model: unknown;
      };
      readonly error?: string;
    };
    const wire = {
      commands: [] as Array<{ id: number; kind: string; intent?: Record<string, unknown> }>,
      views: [] as ReplyMessage[],
    };
    Object.defineProperty(window, "__archieDeploymentWire", {
      value: wire,
      writable: false,
      configurable: false,
    });
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        const nativePost = this.postMessage.bind(this);
        this.postMessage = ((message: RequestMessage) => {
          const command = message.command;
          if (typeof command?.kind === "string") {
            wire.commands.push(
              command.kind === "import"
                ? { id: message.id, kind: "import" }
                : { id: message.id, kind: command.kind, intent: command.intent },
            );
          }
          return nativePost(message as unknown as Worker["postMessage"]);
        }) as unknown as Worker["postMessage"];
        this.addEventListener("message", (event: MessageEvent) => {
          const reply = event.data as ReplyMessage | null;
          if (reply !== null && reply.view !== undefined) wire.views.push(reply);
        });
      }
    } as unknown as typeof Worker;
  });
}

function readWire(page: Page): Promise<Wire | null> {
  return page.evaluate(() => window.__archieDeploymentWire ?? null);
}

async function readView(page: Page): Promise<LoadedView> {
  const wire = await readWire(page);
  const view = wire?.views.at(-1)?.view;
  if (!view?.model) throw new Error("The model worker has not loaded the deployment fixture");
  return { ...view, model: view.model };
}

// The diagram by title (the environment names are authored titles).
function diagramOf(model: Model, title: string): Diagram {
  const diagram = model.diagrams.find((candidate) => candidate.title === title);
  if (!diagram) throw new Error(`Diagram ${title} does not exist`);
  return diagram;
}

// The instance list of a diagram by title.
function instancesOf(model: Model, title: string): ReadonlyArray<Instance> {
  return diagramOf(model, title).instances ?? [];
}

async function openContext(page: Page): Promise<void> {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  await expect(card(page, "system-a")).toBeVisible();
  // The fixture import is injected into the worker before the app's first
  // read. Wait until the worker holds the model — the revision stays 0 until
  // the first edit, so poll the model, not the revision.
  await expect
    .poll(async () => (await readWire(page))?.views.at(-1)?.view.model != null, {
      message: "the fixture model is loaded into the worker",
    })
    .toBe(true);
}

/** Create a deployment diagram through the canvas menu. */
async function createDeployment(page: Page, title: string) {
  await openNavigatorCreateForm(page, "New deployment diagram…");
  await expect(dialog(page).getByLabel("Environment name")).toBeVisible();
  await dialog(page).getByLabel("Environment name").fill(title);
  await dialog(page).getByRole("button", { name: "Create", exact: true }).click();
  await expect(live(page).filter({ hasText: `Created deployment diagram ${title}` })).toBeVisible();
  await dock(page).getByRole("button", { name: title, exact: true }).click();
  await expect(heading(page, title)).toBeVisible();
}

/** Draw a node (or infrastructure node) through the palette, rename it and
 * place it at an explicit position. The palette derives the element id from the
 * KIND (suggestedId(model, kind)), so ids are shared across diagrams: the first
 * node is "node", the second "node-2" while the first still exists. Every card
 * lands at the viewport centre by default, so each add also sets X/Y — two cards
 * at one centre overlap and the arrow tool's target click never reaches them. */
async function addNode(
  page: Page,
  kind: "node" | "infrastructure",
  name: string,
  at: { x: number; y: number },
) {
  const known = new Set((await readView(page)).model.elements.map(({ id }) => id));
  await palette(page)
    .getByRole("button", {
      name: kind === "node" ? "Deployment node" : "Infrastructure node",
      exact: true,
    })
    .click();
  let nodeId = "";
  await expect
    .poll(async () => {
      nodeId = (await readView(page)).model.elements.find(({ id }) => !known.has(id))?.id ?? "";
      return nodeId;
    })
    .not.toBe("");
  await expect(card(page, nodeId)).toHaveAttribute("aria-pressed", "true");
  // The new card lands selected, with its fields in Properties.
  const form = properties(page).locator("form");
  const nameField = form.getByLabel("Name", { exact: true });
  // The editor defers initial focus; wait before entering multiple fields.
  await expect(nameField).toBeEditable();
  const x = form.getByLabel("X", { exact: true });
  const y = form.getByLabel("Y", { exact: true });
  const title = await headingTitle(page);
  await nameField.fill(name);
  await nameField.press("Enter");
  await expect
    .poll(async () => (await readView(page)).model.elements.find((e) => e.id === nodeId)?.name)
    .toBe(name);
  for (const [field, axis] of [
    [x, "x"],
    [y, "y"],
  ] as const) {
    await field.fill(String(at[axis]));
    await field.press("Enter");
    await expect
      .poll(
        async () =>
          (await readView(page)).model.diagrams
            .find((view) => view.title === title)
            ?.placements.find((placement) => placement.element === nodeId)?.[axis],
      )
      .toBe(at[axis]);
  }
  await expect(form).toHaveAttribute("aria-busy", "false");
  await expect(form.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
}

/** Place one replica at centre, then drag to the position needed by a scenario. */
async function placeInstance(
  page: Page,
  elementId: string,
  at: { x: number; y: number },
): Promise<string> {
  const before = await readView(page);
  const commandsBefore = (await readWire(page))!.commands.length;
  await placeFromNavigator(page, elementId, "Add instance to this drawing");
  // The placement writes exactly one addInstance; its id is the editor's
  // suggestedId(model, "instance") — "instance" while free, "-2" once taken.
  await expect
    .poll(async () => (await readWire(page))!.commands.length, {
      message: "placing an instance writes exactly one command",
    })
    .toBe(commandsBefore + 1);
  const commands = (await readWire(page))!.commands.slice(commandsBefore);
  expect(commands.length, "exactly one new command").toBe(1);
  expect(commands[0].kind).toBe("edit");
  expect(commands[0].intent?.type).toBe("addInstance");
  const instanceId = commands[0].intent?.instance?.id;
  expect(instanceId, "the addInstance carries an instance id").toBeTruthy();
  await expect(live(page).filter({ hasText: /^Placed an instance of/ })).toBeVisible();
  // The announcement and the selection resolve against the new instance.
  await expect(instance(page, instanceId!)).toHaveAttribute("aria-pressed", "true");
  const placed = instancesOf((await readView(page)).model, await headingTitle(page)).find(
    (entry) => entry.id === instanceId,
  );
  if (!placed) throw Error("The placed instance is missing from the committed view.");
  if (placed.x !== at.x || placed.y !== at.y) {
    await dragInstance(page, placed.id, placed, { x: at.x - placed.x, y: at.y - placed.y });
  }
  return instanceId!;
}

/** Open the right-click menu on an instance card. */
async function openInstanceMenu(page: Page, instanceId: string) {
  await instance(page, instanceId).click({ button: "right" });
  const menu = page.getByRole("menu", { name: /^Instance of / });
  await expect(menu).toBeVisible();
  return menu;
}

/** The press point for an instance drag: the grab offset off the card centre
 * when it truly hits the card body, otherwise a grid of candidates well inside
 * the rendered body (bottom-right first) — clear of the name and role text,
 * which cover most of a small instance card's face. Mirrors archie-58's
 * bodyPressAt: the press must land on the BODY, because beginDrag's onBody
 * guard rejects a press on the name text and writes nothing. */
async function instancePress(page: Page, instanceId: string, origin: Point): Promise<Point> {
  const grab = await toScreen(page, {
    x: origin.x + GRAB_OFFSET.x,
    y: origin.y + GRAB_OFFSET.y,
  });
  const box = await instance(page, instanceId).boundingBox();
  const viewport = page.viewportSize();
  expect(
    box !== null && viewport !== null,
    `the ${instanceId} card body and the viewport are measurable`,
  ).toBe(true);

  const candidates: Point[] = [grab];
  for (const fx of [0.88, 0.7, 0.52, 0.34, 0.16]) {
    for (const fy of [0.85, 0.68, 0.5, 0.32]) {
      candidates.push({ x: box!.x + box!.width * fx, y: box!.y + box!.height * fy });
    }
  }

  let chosen: Point | null = null;
  let lastHit = "no candidate point was inside the viewport";
  for (const candidate of candidates) {
    if (candidate.x > viewport!.width || candidate.y > viewport!.height) continue;
    const hit = await page.evaluate(
      ({ point, id }) => {
        const el = document.elementFromPoint(point.x, point.y);
        if (!el) return null;
        const group = el.closest("[data-instance]");
        return {
          insideMatchingBody: group !== null && group.getAttribute("data-instance") === id,
          clearOfText: !el.closest("text, tspan"),
          described: `<${el.tagName.toLowerCase()}>`,
        };
      },
      { point: candidate, id: instanceId },
    );
    lastHit = hit === null ? "no element at the point" : `hit ${hit.described}`;
    if (hit !== null && hit.insideMatchingBody && hit.clearOfText) {
      chosen = candidate;
      break;
    }
  }

  expect(
    chosen !== null,
    `a press point for the ${instanceId} card (centre ${JSON.stringify(origin)}) truly hits the card body, clear of name/role text; last candidate: ${lastHit}`,
  ).toBe(true);
  return chosen!;
}

/** One completed body drag of an instance card: press, past the threshold, to
 * the release point, let go — and return the committed moveInstance reply. */
async function dragInstance(
  page: Page,
  instanceId: string,
  origin: Point,
  delta: Point,
): Promise<LoadedView> {
  const before = await readView(page);
  const title = await headingTitle(page);
  expect(instancesOf(before.model, title).length).toBeGreaterThan(0);
  const commandsBefore = (await readWire(page))!.commands.length;

  // The press must land on the instance card's body — a neighbouring card
  // (the host node behind it) would swallow the gesture and write nothing.
  const pressScreen = await instancePress(page, instanceId, origin);
  await page.mouse.move(pressScreen.x, pressScreen.y);
  await page.mouse.down();
  await page.mouse.move(pressScreen.x + PAST_THRESHOLD.x, pressScreen.y + PAST_THRESHOLD.y);
  // The release is the chosen press point plus the net pointer delta: the
  // centre tracks the pointer one-for-one, so the card lands at origin +
  // delta no matter which body candidate the scan picked (a grid-scan press
  // sits somewhere other than centre + GRAB_OFFSET).
  const releaseScreen = { x: pressScreen.x + delta.x, y: pressScreen.y + delta.y };
  await page.mouse.move(releaseScreen.x, releaseScreen.y, { steps: 8 });
  await page.mouse.up();

  await expect
    .poll(async () => (await readWire(page))!.commands.length, {
      message: "releasing the drag writes exactly one command",
    })
    .toBe(commandsBefore + 1);
  const commands = (await readWire(page))!.commands.slice(commandsBefore);
  expect(commands.length, "exactly one new command").toBe(1);
  expect(commands[0].kind).toBe("edit");
  expect(commands[0].intent?.type).toBe("moveInstance");
  expect(commands[0].intent?.instanceId).toBe(instanceId);

  // The reply can already have arrived by the time the outgoing command is
  // observed. Correlate by request ID and compare to the pre-gesture view.
  const replyForMove = async () =>
    (await readWire(page))?.views.find(
      (reply) => reply.id === commands[0].id && reply.view.session === before.session,
    );
  await expect
    .poll(async () => (await replyForMove())?.view.revision, {
      message: "the single move reply advanced the prior model revision",
    })
    .toBe(before.revision + 1);
  const committed = await replyForMove();
  if (!committed?.view.model) throw new Error("The move reply has no model");
  expect(committed.error).toBeUndefined();
  return { ...committed.view, model: committed.view.model };
}

// The drawing SVG is the diagram's coordinate surface; screen points map
// through its current transform (inverse CTM), the same mapping a canvas
// gesture handler would use.
async function toScreen(page: Page, point: Point): Promise<Point> {
  return page.evaluate((p) => {
    const svg = document.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM();
    if (!matrix || !svg) throw new Error("drawing svg missing");
    const screen = new DOMPoint(p.x, p.y).matrixTransform(matrix);
    return { x: screen.x, y: screen.y };
  }, point);
}

// The current drawing's title (the canvas heading), for wire readbacks.
function headingTitle(page: Page): Promise<string> {
  return page.evaluate(() => document.querySelector(".canvas-title")?.textContent ?? "");
}

test.describe("deployment instances", () => {
  test.beforeEach(async ({ page }) => {
    await openContext(page);
  });

  test("places a container instance in a nested execution environment", async ({ page }) => {
    // Environment B with Host A and Runtime A nested inside it (the #16 flow).
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    await card(page, "node").dblclick({ position: { x: 14, y: 24 } });
    await expect(heading(page, "Host A deployment")).toBeVisible();
    await addNode(page, "node", "Runtime A", { x: 300, y: 200 });
    // The architect deploys an instance of Application B on Runtime A: drilling
    // into the runtime's own child view, where the placement lands.
    await card(page, "node-2").dblclick({ position: { x: 14, y: 24 } });
    await expect(heading(page, "Runtime A deployment")).toBeVisible();
    const id = await placeInstance(page, "app-b", { x: 300, y: 200 });
    // The Environment B drawing shows the application instance within Runtime A
    // within Host A: the child view carries the scope boundary (Runtime A) and
    // the parent boundary (Host A), and the instance card is inside both.
    await expect(instance(page, id)).toBeVisible();
    const labels = page.locator(".scope-boundary-label");
    await expect(labels).toHaveText(["Runtime A", "Host A"]);
    // The instance refers to Application B in the model: the shared element is
    // untouched by the placement and still resolves.
    const view = await readView(page);
    expect(view.model.elements.some((e) => e.id === "app-b")).toBe(true);
    expect(instancesOf(view.model, "Runtime A deployment")[0].element).toBe("app-b");
  });

  test("renames the shared element from its deployment instance without changing the replica", async ({
    page,
  }) => {
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    const id = await placeInstance(page, "app-b", { x: 300, y: 200 });
    const initial = await readView(page);
    const replica = instance(page, id);
    await replica.press("F2");
    const name = page.getByRole("textbox", { name: "Edit shape name", exact: true });
    await expect(name).toHaveValue("Application B");
    await name.fill("Backend service");
    await name.press("Enter");
    await expect(replica.locator(".card-name")).toHaveText("Backend service");
    const updated = await readView(page);
    expect(updated.revision).toBe(initial.revision + 1);
    expect(updated.model.elements.find((item) => item.id === "app-b")?.name).toBe(
      "Backend service",
    );
    expect(instancesOf(updated.model, "Environment B")).toEqual(
      instancesOf(initial.model, "Environment B"),
    );
  });

  test("renames a deployment-only shared element after removing its final regular depiction", async ({
    page,
  }) => {
    await dock(page).getByRole("button", { name: "Worker references", exact: true }).click();
    const shape = card(page, "worker-service").locator(".card-name");
    await shape.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove from drawing", exact: true }).click();
    await expect(shape).toHaveCount(0);
    await dock(page).getByRole("button", { name: "Worker environment", exact: true }).click();
    const before = await readView(page);
    expect(
      before.model.diagrams
        .flatMap((view) => view.placements)
        .find((p) => p.element === "worker-service"),
    ).toBeUndefined();

    const replica = instance(page, "worker-instance");
    await replica.locator(".card-name").dblclick();
    const field = page.getByRole("textbox", { name: "Edit shape name", exact: true });
    await expect(field).toHaveValue("Worker service");
    await field.fill("Queue worker");
    await field.press("Enter");
    await expect(replica.locator(".card-name")).toHaveText("Queue worker");
    const after = await readView(page);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.model.diagrams).toEqual(before.model.diagrams);
    expect(after.model.elements.find((e) => e.id === "worker-service")).toMatchObject({
      id: "worker-service",
      name: "Queue worker",
      responsibility: "Processes jobs",
      technology: "TypeScript",
    });
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: "Undo Edit Queue worker", exact: true }).click();
    await expect(replica.locator(".card-name")).toHaveText("Worker service");
  });

  test("counts replicas on the specified hosts", async ({ page }) => {
    // Environment B with Hosts A and B; each carries one instance of Application B.
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    await addNode(page, "node", "Host B", { x: 640, y: 200 });
    const idA = await placeInstance(page, "app-b", { x: 300, y: 200 });
    // The count is per environment and editable through the right-click menu.
    const menu = await openInstanceMenu(page, idA);
    await menu.getByLabel("Replicas").fill("4");
    await menu.getByLabel("Replicas").press("Enter");
    await expect(live(page).filter({ hasText: /Set the replica count to 4/ })).toBeVisible();
    // The drawing shows four Application B instances on its host — one card
    // carrying the ×4 count badge, distinguishable from the hosts themselves.
    await expect(instance(page, idA).locator(".card-kind")).toHaveText("<<Container>> ×4");
    // A second instance of the same element coexists: several instances may
    // refer to one element on one view (feature :52's twelve-instance shape).
    const idB = await placeInstance(page, "app-b", { x: 640, y: 200 });
    expect(idB).not.toBe(idA);
    await expect(instance(page, idB).locator(".card-kind")).toHaveText("<<Container>>");
    // The model holds both instances on the same view.
    const view = await readView(page);
    const list = instancesOf(view.model, "Environment B");
    expect(list.map((i) => i.count)).toEqual([4, 1]);
    expect(list.every((i) => i.element === "app-b")).toBe(true);
  });

  test("changes a replica count in one environment and keeps the other", async ({ page }) => {
    // Environment A shows one Application B instance on its host.
    await createDeployment(page, "Environment A");
    await addNode(page, "node", "Test Host", { x: 300, y: 200 });
    const idA = await placeInstance(page, "app-b", { x: 300, y: 200 });
    // Environment B shows one Application B instance on its host.
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    const idB = await placeInstance(page, "app-b", { x: 300, y: 200 });
    // Clicking away closes the menu but still commits the replica count on blur.
    const menu = await openInstanceMenu(page, idB);
    await menu.getByLabel("Replicas").fill("4");
    await page.getByRole("heading", { level: 1 }).click();
    await expect(menu).toBeHidden();
    await expect(live(page).filter({ hasText: /Set the replica count to 4/ })).toBeVisible();
    await expect(instance(page, idB).locator(".card-kind")).toHaveText("<<Container>> ×4");
    // Environment A still shows one on its host — the counts are per environment.
    await dock(page).getByRole("button", { name: "Environment A", exact: true }).click();
    await expect(heading(page, "Environment A")).toBeVisible();
    await expect(instance(page, idA).locator(".card-kind")).toHaveText("<<Container>>");
    const view = await readView(page);
    expect(instancesOf(view.model, "Environment A")[0].count).toBe(1);
    expect(instancesOf(view.model, "Environment B")[0].count).toBe(4);
  });

  test("sets a deployment instance fill without recolouring its sibling or losing it on theme change", async ({
    page,
  }) => {
    await page.evaluate(() =>
      Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true }),
    );
    await createDeployment(page, "Appearance QA");
    const id = await placeInstance(page, "app-b", { x: 300, y: 200 });
    const other = await placeInstance(page, "app-b", { x: 625, y: 200 });
    await instance(page, id).press("Enter");
    const appearance = properties(page).locator(".shape-appearance");
    await expect(
      appearance.getByRole("heading", { name: "Appearance", exact: true }),
    ).toBeVisible();
    const hex = appearance.getByLabel("Hex colour");
    await hex.fill("#d16b32");
    await hex.press("Enter");
    const fill = "rgb(209, 107, 50)";
    await expect(instance(page, id).locator(".card").first()).toHaveCSS("fill", fill);
    await expect(instance(page, other).locator(".card").first()).not.toHaveCSS("fill", fill);
    await instance(page, id).press("Enter");
    await properties(page)
      .getByRole("combobox", { name: "Text alignment", exact: true })
      .selectOption("left");
    await expect(instance(page, id).locator(".card-name").first().locator("..")).toHaveAttribute(
      "text-anchor",
      "start",
    );
    await expect(instance(page, other).locator(".card-name").first().locator("..")).toHaveAttribute(
      "text-anchor",
      "middle",
    );
    await page.getByRole("button", { name: "View", exact: true }).click();
    const trigger = page.getByRole("menuitem", { name: "Theme", exact: true });
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.press("Enter");
    await page.getByRole("menuitemradio", { name: "Paper & Plum", exact: true }).press("Enter");
    await expect(page.locator(".workspace")).toHaveAttribute("data-theme", "paper-plum");
    await page.keyboard.press("Escape");
    await expect(instance(page, id).locator(".card").first()).toHaveCSS("fill", fill);
    expect(instancesOf((await readView(page)).model, "Appearance QA").map((i) => i.fill)).toEqual([
      "#d16b32",
      undefined,
    ]);
    const exports = await openFileExport(page);
    await exports.getByRole("menuitem", { name: "Diagram…", exact: true }).click();
    const exportForm = page.getByRole("dialog", { name: "Export diagram", exact: true });
    await exportForm.getByRole("combobox", { name: "Format", exact: true }).selectOption("svg");
    await exportForm.getByRole("button", { name: "Prepare export", exact: true }).click();
    const outgoing = page.waitForEvent("download");
    await exportForm.getByRole("button", { name: "Save export…", exact: true }).click();
    const exported = await readFile(await (await outgoing).path(), "utf8");
    expect(exported).toContain('fill="' + fill + '"');
  });

  test("entering a deployment context menu with the keyboard does not delete the instance", async ({
    page,
  }) => {
    await createDeployment(page, "Menu QA");
    const id = await placeInstance(page, "app-b", { x: 300, y: 200 });
    const target = instance(page, id);
    await target.focus();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu", { name: "Instance of Application B" });
    await expect(menu.getByLabel("Replicas")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(target).toBeVisible();
    expect(instancesOf((await readView(page)).model, "Menu QA")).toHaveLength(1);
  });

  test("Escape cancels an uncommitted replica count and restores focus", async ({ page }) => {
    await createDeployment(page, "Menu QA");
    const id = await placeInstance(page, "app-b", { x: 300, y: 200 });
    const target = instance(page, id);
    const before = (await readWire(page))!.commands.length;
    await target.focus();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu", { name: "Instance of Application B" });
    await menu.getByLabel("Replicas").fill("4");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(target).toBeFocused();
    expect((await readWire(page))!.commands).toHaveLength(before);
    expect(instancesOf((await readView(page)).model, "Menu QA")[0].count).toBe(1);
  });

  test("moves one individually placed replica and keeps its reference", async ({ page }) => {
    // Environment B shows two individually placed Application B instances on
    // Host A (the second one is moved to a new position on the same view).
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    const first = await placeInstance(page, "app-b", { x: 240, y: 160 });
    const second = await placeInstance(page, "app-b", { x: 420, y: 300 });
    // Read the same committed reply whether it arrived immediately or later.
    const view = await dragInstance(page, second, { x: 420, y: 300 }, { x: 120, y: -80 });
    const list = instancesOf(view.model, "Environment B");
    // Both instances still refer to Application B — the move repositions one
    // replica without touching its reference or its sibling.
    expect(list.map((i) => i.element)).toEqual(["app-b", "app-b"]);
    const moved = list.find((i) => i.id === second)!;
    const stayed = list.find((i) => i.id === first)!;
    expect(moved.x).toBe(420 + 120);
    expect(moved.y).toBe(300 - 80);
    expect(stayed.x).toBe(240);
    expect(stayed.y).toBe(160);
    // The moved card renders at its new position.
    await expect(instance(page, second)).toBeVisible();
    await expect(instance(page, first)).toBeVisible();
  });

  test("deletes an instance and keeps the shared element", async ({ page }) => {
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    const id = await placeInstance(page, "app-b", { x: 300, y: 200 });
    // The architect deletes the instance through its right-click menu.
    const menu = await openInstanceMenu(page, id);
    await menu.getByRole("menuitem", { name: "Remove instance from drawing" }).click();
    await expect(
      live(page).filter({ hasText: /Removed the instance from this drawing/ }),
    ).toBeVisible();
    // The instance leaves this diagram only; the shared element remains.
    const view = await readView(page);
    expect(instancesOf(view.model, "Environment B")).toHaveLength(0);
    expect(view.model.elements.some((e) => e.id === "app-b")).toBe(true);
    await expect(instance(page, id)).toHaveCount(0);
  });

  test("undo restores an environment's instances with the same count", async ({ page }) => {
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    const id = await placeInstance(page, "app-b", { x: 300, y: 200 });
    // Raise the count to four, then delete the instance.
    const menu = await openInstanceMenu(page, id);
    await menu.getByLabel("Replicas").fill("4");
    await menu.getByLabel("Replicas").press("Enter");
    await expect(live(page).filter({ hasText: /Set the replica count to 4/ })).toBeVisible();
    const menu2 = await openInstanceMenu(page, id);
    await menu2.getByRole("menuitem", { name: "Remove instance from drawing" }).click();
    await expect(
      live(page).filter({ hasText: /Removed the instance from this drawing/ }),
    ).toBeVisible();
    let view = await readView(page);
    expect(instancesOf(view.model, "Environment B")).toHaveLength(0);
    // Undo restores the deletion — the instance returns with its count.
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Undo/ }).click();
    await expect
      .poll(async () => instancesOf((await readView(page)).model, "Environment B").length, {
        message: "the undo restores the instance",
      })
      .toBe(1);
    view = await readView(page);
    const restored = instancesOf(view.model, "Environment B")[0];
    expect(restored.id).toBe(id);
    expect(restored.element).toBe("app-b");
    // A second undo steps back the count edit: the instance returns with its
    // original count of one.
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Undo/ }).click();
    await expect
      .poll(async () => instancesOf((await readView(page)).model, "Environment B")[0]?.count, {
        message: "the second undo restores the original count",
      })
      .toBe(1);
    // The restored instance is on the drawing again.
    await expect(instance(page, id)).toBeVisible();
  });
});
