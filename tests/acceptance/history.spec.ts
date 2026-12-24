import { expect, test } from "@playwright/test";

import type { Page } from "@playwright/test";

// Ticket #7 (undo/redo of completed edits) — rendered web suite for feature
// scenarios 3 ("One completed drag creates one undoable action") and 28 (a new
// edit clears the redo branch). Mirrors the canvas-gestures.spec.ts conventions: the
// c4-shapes fixture is injected through hosted-fixture.mjs, the real model
// worker runs behind window.Worker, and readback follows the window.__archie
// wire log. The Edit menu (packages/editor ContextEditor) exposes Undo and
// Redo as menuitems whose accessible names carry the action label.

const GRAB_OFFSET = { x: 30, y: 20 };
const NET_DELTA = { x: 80, y: 40 };
// > 4 CSS px, the movement threshold above which a preview must appear.
const PAST_THRESHOLD = { x: 6, y: 4 };

interface Point {
  readonly x: number;
  readonly y: number;
}

interface WirePlacement {
  readonly x: number;
  readonly y: number;
}

interface WireDiagram {
  readonly id: string;
  readonly title: string;
  readonly placements: ReadonlyArray<{ readonly element: string } & WirePlacement>;
}

interface WireModel {
  readonly diagrams: readonly WireDiagram[];
}

interface WireView {
  readonly session: string;
  readonly revision: number;
  readonly model: WireModel | null;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
}

interface LoadedView extends WireView {
  readonly model: WireModel;
}

interface WireIntent {
  readonly type: string;
  readonly elementId?: string;
  readonly diagramId?: string;
  readonly position?: WirePlacement;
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
    // Distinct name: canvas-gestures.spec.ts declares its own __archieWire global
    // with an extended view type, and two declarations of the same property
    // with different types would not merge.
    __archieWire7?: Wire;
  }
}

// Wrap window.Worker before the page scripts run so every command sent to the
// model worker and every reply back from it is recorded for assertions. The
// hosted fixture injects its own Worker wrapper (the fixture import) as an
// inline head script, which runs after init scripts, so this composes with it.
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
        readonly undoLabel: string | null;
        readonly redoLabel: string | null;
      };
      readonly error?: string;
    };
    const wire = {
      commands: [] as Array<{ id: number; kind: string; intent?: Record<string, unknown> }>,
      views: [] as ReplyMessage[],
    };
    Object.defineProperty(window, "__archieWire7", {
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
  return page.evaluate(() => window.__archieWire7 ?? null);
}

async function readView(page: Page): Promise<LoadedView> {
  const wire = await readWire(page);
  const view = wire?.views.at(-1)?.view;
  expect(view, "the model worker answered at least one read").toBeDefined();
  expect(view?.model, "the worker holds the fixture model").not.toBeNull();
  return view as LoadedView;
}

function contextDiagram(model: WireModel): WireDiagram {
  const diagram = model.diagrams.find((candidate) => candidate.title === "System context");
  expect(diagram, "the System context diagram exists").toBeDefined();
  return diagram as WireDiagram;
}

function placementOf(model: WireModel, elementId: string): Point {
  const placement = contextDiagram(model).placements.find(
    (candidate) => candidate.element === elementId,
  );
  expect(placement, `element ${elementId} is placed on the System context diagram`).toBeTruthy();
  const found = placement as { readonly element: string } & WirePlacement;
  return { x: found.x, y: found.y };
}

// The drawing SVG is the diagram's coordinate surface; screen points map
// through its current transform (inverse CTM).
async function toScreen(page: Page, point: Point): Promise<Point> {
  return page.evaluate((p) => {
    const svg = document.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM();
    if (!matrix || !svg) throw new Error("drawing svg missing");
    const screen = new DOMPoint(p.x, p.y).matrixTransform(matrix);
    return { x: screen.x, y: screen.y };
  }, point);
}

// The card's rendered centre in diagram coordinates — what the eye sees.
async function renderedCentre(page: Page, elementId: string): Promise<Point> {
  return page.evaluate((id) => {
    const card = document.querySelector(
      `g[data-element="${id}"] rect.card`,
    ) as SVGGraphicsElement | null;
    const svg = document.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM();
    if (!matrix || !svg || !card) throw new Error(`card or drawing svg missing for ${id}`);
    const bounds = card.getBoundingClientRect();
    const centre = new DOMPoint(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    ).matrixTransform(matrix.inverse());
    return { x: centre.x, y: centre.y };
  }, elementId);
}

async function openContext(page: Page): Promise<void> {
  await installWire(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  await expect(page.locator('[data-element="shop"] rect.card')).toBeVisible();
  // The fixture import is injected into the worker before the app's first
  // read. Wait until the worker holds the model.
  await expect
    .poll(async () => (await readWire(page))?.views.at(-1)?.view.model != null, {
      message: "the fixture model is loaded into the worker",
    })
    .toBe(true);
}

// Undo/Redo live in the Edit menu (#8, R7-j). The menuitems exist only while
// the menu is open and activating one closes the menu, so every assert or
// click opens the Edit menu first via these helpers.
async function openEditMenu(page: Page) {
  const menu = page.getByRole("menu", { name: "Edit" });
  if (!(await menu.isVisible()))
    await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(menu).toBeVisible();
  return menu;
}

async function undoButton(page: Page) {
  const menu = await openEditMenu(page);
  return menu.getByRole("menuitem", { name: /^Undo/ });
}

async function redoButton(page: Page) {
  const menu = await openEditMenu(page);
  return menu.getByRole("menuitem", { name: /^Redo/ });
}

// The press point GRAB_OFFSET off the shop card centre, on the card body.
async function shopPress(page: Page, centre: Point): Promise<Point> {
  const press = { x: centre.x + GRAB_OFFSET.x, y: centre.y + GRAB_OFFSET.y };
  const screen = await toScreen(page, press);
  const card = await page.locator('[data-element="shop"] rect.card').boundingBox();
  expect(
    card !== null &&
      screen.x >= card.x &&
      screen.x <= card.x + card.width &&
      screen.y >= card.y &&
      screen.y <= card.y + card.height,
    `press point ${JSON.stringify(screen)} lands on the shop card body`,
  ).toBe(true);
  return screen;
}

// One completed body drag of the shop card: press, past the threshold, to the
// release point, let go — and wait for the single moveElement edit to land.
async function dragShop(page: Page): Promise<{ origin: Point; revision: number }> {
  const before = await readView(page);
  const origin = placementOf(before.model, "shop");
  const commandsBefore = (await readWire(page))!.commands.length;

  const pressScreen = await shopPress(page, origin);
  await page.mouse.move(pressScreen.x, pressScreen.y);
  await page.mouse.down();
  await page.mouse.move(pressScreen.x + PAST_THRESHOLD.x, pressScreen.y + PAST_THRESHOLD.y);
  const releaseScreen = await toScreen(page, {
    x: origin.x + GRAB_OFFSET.x + NET_DELTA.x,
    y: origin.y + GRAB_OFFSET.y + NET_DELTA.y,
  });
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
  expect((commands[0].intent as WireIntent).type).toBe("moveElement");
  await expect
    .poll(async () => (await readView(page)).revision, {
      message: "the stored model revision advanced for the move",
    })
    .toBe(before.revision + 1);
  return { origin, revision: before.revision };
}

test.describe("Undo and Redo in the rendered editor", () => {
  test("releasing a drag creates one Undo entry named for the move", async ({ page }) => {
    await openContext(page);

    // Before any edit the Edit menu exposes both commands, but guarded with no
    // entry behind them.
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
    await expect(await undoButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(await undoButton(page)).toHaveAccessibleName("Undo");
    await expect(await redoButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(await redoButton(page)).toHaveAccessibleName("Redo");

    const { origin, revision } = await dragShop(page);
    expect(placementOf((await readView(page)).model, "shop")).toEqual({
      x: origin.x + NET_DELTA.x,
      y: origin.y + NET_DELTA.y,
    });

    // One completed drag is one undoable action, named for the move: the Undo
    // menuitem is enabled and its accessible name is the element name, not the
    // id.
    await expect(await undoButton(page)).not.toHaveAttribute("aria-disabled");
    await expect(await undoButton(page)).toHaveAccessibleName("Undo Move Shop platform");
    await expect(await redoButton(page)).toHaveAttribute("aria-disabled", "true");
    const viewAfterDrag = await readView(page);
    expect(viewAfterDrag.undoLabel).toBe("Move Shop platform");
    expect(viewAfterDrag.redoLabel).toBeNull();

    await (await undoButton(page)).click();

    // The worker answered one undo command and the stored placement is back.
    const commands = (await readWire(page))!.commands;
    expect(commands.at(-1)!.kind).toBe("undo");
    await expect
      .poll(async () => placementOf((await readView(page)).model, "shop"), {
        message: "the stored shop placement returns to its pre-drag position",
      })
      .toEqual(origin);
    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the undo advanced the stored revision",
      })
      .toBe(revision + 2);
    // The card renders back at the pre-drag centre.
    await expect
      .poll(async () => (await renderedCentre(page, "shop")).x, {
        message: "the card renders back at its pre-drag centre x",
      })
      .toBeCloseTo(origin.x, 0);
    await expect
      .poll(async () => (await renderedCentre(page, "shop")).y, {
        message: "the card renders back at its pre-drag centre y",
      })
      .toBeCloseTo(origin.y, 0);

    // The live region announces the undo, naming the action.
    // The footer status bar renders on the web surface too (archie #73), so
    // the announcement is matched by its sr-only span rather than a bare role
    // query.
    await expect(page.locator('[role="status"].sr-only')).toContainText("Undid Move Shop platform");

    // Undo moved the entry to redo: the Redo command is now the named action.
    await expect(await redoButton(page)).not.toHaveAttribute("aria-disabled");
    await expect(await redoButton(page)).toHaveAccessibleName("Redo Move Shop platform");
    await expect(await undoButton(page)).toHaveAttribute("aria-disabled", "true");
    const afterUndo = await readView(page);
    expect(afterUndo.undoLabel).toBeNull();
    expect(afterUndo.redoLabel).toBe("Move Shop platform");
  });

  test("a new edit after Undo clears Redo", async ({ page }) => {
    await openContext(page);

    const { origin } = await dragShop(page);
    await expect(await undoButton(page)).toHaveAccessibleName("Undo Move Shop platform");
    await (await undoButton(page)).click();
    await expect(await redoButton(page)).toHaveAccessibleName("Redo Move Shop platform");
    await expect(await redoButton(page)).not.toHaveAttribute("aria-disabled");

    await page.keyboard.press("Escape");
    // A different accepted edit: click the Person palette button — the
    // click-to-place commit (#8) writes exactly one addElement, no drag.
    const before = await readView(page);
    const commandsBefore = (await readWire(page))!.commands.length;
    const person = page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Person", exact: true });
    await person.click();

    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the palette click writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const intent = (
      (await readWire(page))!.commands.at(-1)!.intent as WireIntent & {
        readonly element?: { readonly id?: string; readonly name?: string };
      }
    ).element;
    expect(intent?.name).toBe("Person");
    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the click advanced the stored revision",
      })
      .toBe(before.revision + 1);

    // The new edit cleared the redo branch and re-named Undo for the newest edit.
    await expect(await redoButton(page), "the redo branch is cleared").toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(await redoButton(page)).toHaveAccessibleName("Redo");
    await expect(await undoButton(page)).not.toHaveAttribute("aria-disabled");
    await expect(await undoButton(page)).toHaveAccessibleName("Undo Add Person");
    const afterDrop = await readView(page);
    expect(afterDrop.redoLabel).toBeNull();
    expect(afterDrop.undoLabel).toBe("Add Person");
    // The undone move stays undone: the shop rests at its pre-drag position.
    expect(placementOf(afterDrop.model, "shop"), "the undone move stays undone").toEqual(origin);
  });
});
