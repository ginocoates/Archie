import { navigatorElement, openPlacementMenu } from "./support/place-existing";
import { expect, test } from "@playwright/test";
import { holdWorkerEdit } from "./support/model-wire";

import type { Page } from "@playwright/test";

// Drawing gestures exercise the real model-worker protocol with the local fixture.

const STILL_PLACED = ["shopper", "payments", "warehouse"];

// The r6 drag contract: the gesture presses GRAB_OFFSET px off the card
// centre and the shape's centre tracks that point, so the net centre
// displacement equals the net pointer displacement.
const GRAB_OFFSET = { x: 30, y: 20 };
const NET_DELTA = { x: 80, y: 40 };
// > 4 CSS px, the movement threshold above which a preview must appear.
const PAST_THRESHOLD = { x: 6, y: 4 };
// < 4 CSS px, which must stay a click.
const SUBTHRESHOLD = { x: 2, y: 1 };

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

// The normalized log entry: outgoing commands are recorded as their kind
// plus intent (import bytes stripped), so assertions stay small.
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
  /**
   * Test-only one-shot gate: when true, the next edit reply from the model
   * worker is intercepted inside the Worker wrapper before any app listener
   * sees it, and stays in-flight until releaseHeldEditReply() runs.
   */
  holdNextEditReply: boolean;
  rejectNextMove: boolean;
  /** Test-only: dispatches a held edit reply to the app exactly once. */
  releaseHeldEditReply: () => void;
}

declare global {
  interface Window {
    __archieWire?: Wire;
  }
}

// Wrap window.Worker before the page scripts run so every command sent to
// the model worker and every reply back from it is recorded for assertions.
// The hosted fixture injects its own Worker wrapper (the fixture import) as
// an inline head script, which runs after init scripts, so this composes
// with it: fixture wrapper -> this wrapper -> native worker.
async function installWire(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type RequestMessage = {
      readonly id: number;
      readonly command: {
        readonly kind: string;
        readonly intent?: Record<string, unknown>;
        readonly stamp?: { readonly session: string; readonly revision: number };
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
      holdNextEditReply: false,
      rejectNextMove: false,
      releaseHeldEditReply: () => {},
    };
    Object.defineProperty(window, "__archieWire", {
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
          if (wire.rejectNextMove && command.intent?.type === "moveElement" && command.stamp) {
            wire.rejectNextMove = false;
            return nativePost({
              ...message,
              command: {
                ...command,
                stamp: { ...command.stamp, revision: command.stamp.revision + 1 },
              },
            });
          }
          return nativePost(message as unknown as Worker["postMessage"]);
        }) as unknown as Worker["postMessage"];
        let heldEditReply: ReplyMessage | null = null;
        this.addEventListener("message", (event: MessageEvent) => {
          const reply = event.data as ReplyMessage | null;
          if (reply !== null && reply.view !== undefined) {
            const command = wire.commands.find((entry) => entry.id === reply.id);
            if (
              wire.holdNextEditReply &&
              command !== undefined &&
              command.kind === "edit" &&
              heldEditReply === null
            ) {
              // Test-only one-shot hold: intercept the real reply before any
              // app listener — registered after this wrapper in the
              // constructor — sees it. The release re-dispatches it once, and
              // that re-dispatch is the only recording pass, so the reply is
              // never double-recorded and never fabricated.
              heldEditReply = reply;
              wire.holdNextEditReply = false;
              wire.releaseHeldEditReply = () => {
                const pending = heldEditReply;
                heldEditReply = null;
                wire.releaseHeldEditReply = () => {};
                if (pending !== null) {
                  this.dispatchEvent(new MessageEvent("message", { data: pending }));
                }
              };
              event.stopImmediatePropagation();
              return;
            }
            wire.views.push(reply);
          }
        });
      }
    } as unknown as typeof Worker;
  });
}

function readWire(page: Page): Promise<Wire | null> {
  return page.evaluate(() => window.__archieWire ?? null);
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

async function toDiagram(page: Page, screen: Point): Promise<Point> {
  return page.evaluate((p) => {
    const svg = document.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM();
    if (!matrix || !svg) throw new Error("drawing svg missing");
    const local = new DOMPoint(p.x, p.y).matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  }, screen);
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
    // Browser BBox/CTM round trips can introduce subpixel float noise after Fit.
    const precision = (value: number) => Math.round(value * 1000) / 1000;
    return { x: precision(centre.x), y: precision(centre.y) };
  }, elementId);
}

// The rendered arrow geometry per arrow id: enough of each path's `d` to
// detect that the endpoints moved, and stable enough to compare against.
function arrowPaths(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const rendered: Record<string, string> = {};
    for (const arrow of document.querySelectorAll("g[data-arrow]")) {
      const path = arrow.querySelector("path");
      if (path !== null)
        rendered[arrow.getAttribute("data-arrow") ?? ""] = path.getAttribute("d") ?? "";
    }
    return rendered;
  });
}

async function openContext(page: Page): Promise<void> {
  await installWire(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  await expect(page.locator('[data-element="shop"] rect.card')).toBeVisible();
  // These gesture cases deliberately use a one-to-one screen/world scale.
  // Auto Fit and gestures at non-unit scale are covered by the canvas suite.
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  const reset = page.getByRole("menuitem", { name: "Reset Zoom", exact: true });
  if (await reset.isEnabled()) await reset.click();
  await page.keyboard.press("Escape");
  await page.getByLabel("Drawing canvas", { exact: true }).evaluate((canvas) => {
    canvas.scrollLeft = 0;
    canvas.scrollTop = 0;
  });
  // The fixture import is injected into the worker before the app's first
  // read. Wait until the worker holds the model — the revision stays 0
  // until the first edit, so poll the model, not the revision.
  await expect
    .poll(async () => (await readWire(page))?.views.at(-1)?.view.model != null, {
      message: "the fixture model is loaded into the worker",
    })
    .toBe(true);
}

// The press point: GRAB_OFFSET off the card centre, on the body (card
// background), clear of the label text and the drill badge.
async function bodyPress(page: Page, centre: Point): Promise<Point> {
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
  const viewport = page.viewportSize();
  expect(
    viewport !== null && screen.x <= viewport.width && screen.y <= viewport.height,
    "press point is inside the viewport",
  ).toBe(true);
  return screen;
}

test.describe("ordinary-shape movement", () => {
  test("a body drag moves the shape once on release, attached arrows follow, and the grab offset is preserved", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const origin = placementOf(before.model, "shop");
    const revision = before.revision;
    const arrowsBefore = await arrowPaths(page);
    expect(arrowsBefore["browses"], "browses renders").toBeTruthy();
    expect(arrowsBefore["pays"], "pays renders").toBeTruthy();
    const commandsBefore = (await readWire(page))!.commands.length;

    const pressScreen = await bodyPress(page, origin);
    const pressed = await toDiagram(page, pressScreen);
    expect(Math.abs(pressed.x - (origin.x + GRAB_OFFSET.x))).toBeLessThan(0.5);
    expect(Math.abs(pressed.y - (origin.y + GRAB_OFFSET.y))).toBeLessThan(0.5);

    const release = {
      x: origin.x + GRAB_OFFSET.x + NET_DELTA.x,
      y: origin.y + GRAB_OFFSET.y + NET_DELTA.y,
    };
    const releaseScreen = await toScreen(page, release);

    await page.mouse.move(pressScreen.x, pressScreen.y);
    await page.mouse.down();

    // Past the 4 CSS px threshold: the preview must appear while the button
    // is still down — attached arrows follow, and nothing is written yet.
    await page.mouse.move(pressScreen.x + PAST_THRESHOLD.x, pressScreen.y + PAST_THRESHOLD.y);
    await expect
      .poll(async () => (await arrowPaths(page))["browses"], {
        message: "the attached browses arrow follows the move preview before release",
      })
      .not.toBe(arrowsBefore["browses"]);
    await expect
      .poll(async () => (await arrowPaths(page))["pays"], {
        message: "the attached pays arrow follows the move preview before release",
      })
      .not.toBe(arrowsBefore["pays"]);

    const duringMove = await readWire(page);
    expect(duringMove!.commands.length, "no command is written mid-motion").toBe(commandsBefore);
    const midView = await readView(page);
    expect(midView.revision, "the stored model does not move mid-motion").toBe(revision);
    expect(
      placementOf(midView.model, "shop"),
      "the stored placement does not move mid-motion",
    ).toEqual(origin);

    // Complete the drag to the release point and let go.
    await page.mouse.move(releaseScreen.x, releaseScreen.y, { steps: 8 });
    const releasedPreview = await arrowPaths(page);
    const releasedCentre = await renderedCentre(page, "shop");
    await page.evaluate(() => {
      window.__archieWire!.holdNextEditReply = true;
    });
    await page.mouse.up();
    try {
      await expect
        .poll(() => page.evaluate(() => window.__archieWire!.holdNextEditReply))
        .toBe(false);
      expect(await renderedCentre(page, "shop")).toEqual(releasedCentre);
      expect(
        await arrowPaths(page),
        "release keeps preview while acknowledgement is delayed",
      ).toEqual(releasedPreview);
    } finally {
      await page.evaluate(() => window.__archieWire!.releaseHeldEditReply());
    }

    // Exactly one movement is written on release: one new edit carrying the
    // moveElement intent with the dragged shape at the origin + delta point.
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "releasing the drag writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const commands = (await readWire(page))!.commands.slice(commandsBefore);
    expect(commands.length, "exactly one new command").toBe(1);
    expect(commands[0].kind).toBe("edit");
    const intent = commands[0].intent as WireIntent;
    expect(intent.type).toBe("moveElement");
    expect(intent.elementId).toBe("shop");
    expect(intent.diagramId).toBe(contextDiagram(before.model).id);
    expect(intent.position).toEqual({
      x: origin.x + NET_DELTA.x,
      y: origin.y + NET_DELTA.y,
    });

    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the stored model revision advanced for the move",
      })
      .toBe(revision + 1);

    const after = await readView(page);
    const settled = placementOf(after.model, "shop");
    expect(settled).toEqual({
      x: origin.x + NET_DELTA.x,
      y: origin.y + NET_DELTA.y,
    });
    for (const elementId of STILL_PLACED) {
      expect(placementOf(after.model, elementId), `${elementId} did not move`).toEqual(
        placementOf(before.model, elementId),
      );
    }

    // The grab offset and net delta are preserved on screen: the pressed
    // point still sits GRAB_OFFSET off the card centre, and the centre moved
    // by exactly the net pointer delta.
    const landed = await toDiagram(page, releaseScreen);
    expect(Math.abs(landed.x - (settled.x + GRAB_OFFSET.x))).toBeLessThan(0.5);
    expect(Math.abs(landed.y - (settled.y + GRAB_OFFSET.y))).toBeLessThan(0.5);
    expect(Math.abs(landed.x - pressed.x - NET_DELTA.x)).toBeLessThan(0.5);
    expect(Math.abs(landed.y - pressed.y - NET_DELTA.y)).toBeLessThan(0.5);
    await expect
      .poll(async () => (await renderedCentre(page, "shop")).x, {
        message: "the card renders at its new centre x",
      })
      .toBeCloseTo(origin.x + NET_DELTA.x, 0);
    await expect
      .poll(async () => (await renderedCentre(page, "shop")).y, {
        message: "the card renders at its new centre y",
      })
      .toBeCloseTo(origin.y + NET_DELTA.y, 0);

    // The attached arrows are re-settled on the new geometry and stay put.
    await expect
      .poll(async () => (await arrowPaths(page))["browses"], {
        message: "the attached browses arrow re-settles on the new geometry",
      })
      .not.toBe(arrowsBefore["browses"]);
    await expect
      .poll(async () => (await arrowPaths(page))["pays"], {
        message: "the attached pays arrow re-settles on the new geometry",
      })
      .not.toBe(arrowsBefore["pays"]);
    const settledPaths = JSON.stringify(await arrowPaths(page));
    await page.waitForTimeout(250);
    expect(JSON.stringify(await arrowPaths(page)), "the arrows stay settled after the drag").toBe(
      settledPaths,
    );
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Undo / }).click();
    await expect.poll(() => renderedCentre(page, "shop")).toEqual(origin);
    expect(await arrowPaths(page)).toEqual(arrowsBefore);
  });

  test("a rejected move drops the held preview without an Undo entry", async ({ page }) => {
    await openContext(page);
    const before = await readView(page);
    const origin = await renderedCentre(page, "shop");
    const originalPaths = await arrowPaths(page);
    await page.evaluate(() => {
      window.__archieWire!.holdNextEditReply = true;
      window.__archieWire!.rejectNextMove = true;
    });
    const press = await bodyPress(page, origin);
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(press.x + NET_DELTA.x, press.y + NET_DELTA.y, { steps: 5 });
    const projected = await renderedCentre(page, "shop");
    await page.mouse.up();
    try {
      await expect
        .poll(() => page.evaluate(() => window.__archieWire!.holdNextEditReply))
        .toBe(false);
      expect(projected).not.toEqual(origin);
      expect(await renderedCentre(page, "shop")).toEqual(projected);
    } finally {
      await page.evaluate(() => window.__archieWire!.releaseHeldEditReply());
    }
    await expect(page.getByRole("alert").filter({ hasText: "The drawing changed" })).toBeVisible();
    await expect.poll(() => renderedCentre(page, "shop")).toEqual(origin);
    expect(await arrowPaths(page)).toEqual(originalPaths);
    expect((await readView(page)).revision).toBe(before.revision);
    await page.getByRole("button", { name: "Return to drawing" }).click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: /^Undo/ })).toBeDisabled();
  });

  test("Escape during the move restores the geometry and writes nothing", async ({ page }) => {
    await openContext(page);

    const before = await readView(page);
    const origin = placementOf(before.model, "shop");
    const revision = before.revision;
    const arrowsBefore = await arrowPaths(page);
    const commandsBefore = (await readWire(page))!.commands.length;

    const pressScreen = await bodyPress(page, origin);
    await page.mouse.move(pressScreen.x, pressScreen.y);
    await page.mouse.down();
    await page.mouse.move(pressScreen.x + PAST_THRESHOLD.x, pressScreen.y + PAST_THRESHOLD.y);
    await expect
      .poll(async () => (await arrowPaths(page))["browses"], {
        message: "the attached browses arrow follows the move preview",
      })
      .not.toBe(arrowsBefore["browses"]);

    // Escape cancels the in-flight movement: the geometry must visually
    // return to where it started, and releasing writes nothing at all.
    await page.keyboard.press("Escape");
    await expect
      .poll(async () => (await renderedCentre(page, "shop")).x, {
        message: "the card returns to its original centre x",
      })
      .toBeCloseTo(origin.x, 1);
    await expect
      .poll(async () => (await renderedCentre(page, "shop")).y, {
        message: "the card returns to its original centre y",
      })
      .toBeCloseTo(origin.y, 1);
    await expect
      .poll(async () => (await arrowPaths(page))["browses"], {
        message: "the attached browses arrow returns to its original geometry",
      })
      .toBe(arrowsBefore["browses"]);

    await page.mouse.up();

    const commandsAfter = await readWire(page);
    expect(commandsAfter!.commands.length, "cancelling with Escape writes nothing").toBe(
      commandsBefore,
    );
    expect((await readView(page)).revision).toBe(revision);
    const model = (await readView(page)).model;
    expect(placementOf(model, "shop")).toEqual(origin);
    for (const elementId of STILL_PLACED) {
      expect(placementOf(model, elementId)).toEqual(placementOf(before.model, elementId));
    }
  });

  test("a sub-threshold move stays a click: the shape selects and nothing is written", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const origin = placementOf(before.model, "shop");
    const revision = before.revision;
    const commandsBefore = (await readWire(page))!.commands.length;

    const pressScreen = await bodyPress(page, origin);
    await page.mouse.move(pressScreen.x, pressScreen.y);
    await page.mouse.down();
    await page.mouse.move(pressScreen.x + SUBTHRESHOLD.x, pressScreen.y + SUBTHRESHOLD.y);
    await page.mouse.up();

    await expect(page.locator('[data-element="shop"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[role="status"].sr-only')).toContainText("Selected Shop platform");
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute("data-element") ?? null),
      "focus lands on the shop element group",
    ).toBe("shop");

    const commandsAfter = await readWire(page);
    expect(commandsAfter!.commands.length, "a sub-threshold click writes nothing").toBe(
      commandsBefore,
    );
    expect((await readView(page)).revision).toBe(revision);
    expect(placementOf((await readView(page)).model, "shop")).toEqual(origin);
  });
});

// Palette drag placement (#58 r7): dragging the Person or Software system
// palette button onto a context diagram previews a ghost past the shared
// 4 CSS px threshold and commits exactly one addElement on a valid release.
// The r7 slice also scopes "Place existing…" away from context palettes; the
// last two tests pin both surfaces and the untouched reuse workflow.
test.describe("click-to-place palette placement", () => {
  test("clicking Person writes exactly one addElement at the viewport centre", async ({ page }) => {
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const diagram = contextDiagram(before.model);
    expect(diagram.placements.length, "the fixture starts with four context placements").toBe(4);
    const commandsBefore = (await readWire(page))!.commands.length;

    const person = page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Person", exact: true });
    await expect(person).toBeVisible();

    // The placement point mirrors the editor's own centre() computation
    // (viewBox origin + viewport metrics): click-to-place commits at the
    // viewport centre synchronously with the click.
    const expected = await page.evaluate(() => {
      const svg = document.querySelector<SVGSVGElement>("svg.drawing")!;
      const box = svg.viewBox.baseVal;
      const v = document.querySelector<HTMLElement>(".viewport")!;
      return {
        x: Math.round(box.x + v.scrollLeft + v.clientWidth / 2),
        y: Math.round(box.y + v.scrollTop + v.clientHeight / 2),
      };
    });

    await person.click();

    // Exactly one write: one addElement with the canonical C4 default name
    // and a unique suggested id — no editor dialog anywhere in the flow.
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the palette click writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const commands = (await readWire(page))!.commands.slice(commandsBefore);
    expect(commands.length, "exactly one new command").toBe(1);
    expect(commands[0].kind).toBe("edit");
    const intent = commands[0].intent as WireIntent & {
      readonly element?: Record<string, unknown>;
    };
    expect(intent.type).toBe("addElement");
    expect(intent.diagramId).toBe(diagram.id);
    expect(intent.element).toEqual({
      id: "person",
      name: "Person",
      kind: "person",
      responsibility: "",
    });
    expect(intent.position).toEqual(expected);

    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the stored model revision advanced for the new element",
      })
      .toBe(revision + 1);
    const after = await readView(page);
    expect(placementOf(after.model, "person")).toEqual(expected);
    expect(contextDiagram(after.model).placements.length, "exactly one placement is added").toBe(5);

    // No ghost ever rendered, and the editor stayed modal-free: the new card
    // is selected and focused, with no element draft, dialog or Add button.
    await expect(
      page.locator("svg.drawing rect.draft-preview"),
      "click-to-place never renders a ghost",
    ).toHaveCount(0);
    await expect(page.locator('[data-element="person"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[role="status"].sr-only')).toContainText("Selected Person");
    await expect
      .poll(
        async () =>
          page.evaluate(() => document.activeElement?.getAttribute("data-element") ?? null),
        { message: "focus lands on the new card" },
      )
      .toBe("person");
    await expect(page.getByRole("dialog"), "no modal opens").toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add", exact: true }),
      "the element editor never opens",
    ).toHaveCount(0);
  });

  test("a sub-threshold wobble on the palette still commits the click-to-place", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const commandsBefore = (await readWire(page))!.commands.length;

    const software = page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Software system", exact: true });
    const press = (await software.boundingBox())!;
    const pressScreen = { x: press.x + press.width / 2, y: press.y + press.height / 2 };

    // The placement sits at the canvas centre; the expectation mirrors the
    // editor's own centre() computation. Read it before the press so the
    // selection re-render cannot shift the captured metrics.
    const expected = await page.evaluate(() => {
      const svg = document.querySelector<SVGSVGElement>("svg.drawing")!;
      const box = svg.viewBox.baseVal;
      const v = document.querySelector<HTMLElement>(".viewport")!;
      return {
        x: Math.round(box.x + v.scrollLeft + v.clientWidth / 2),
        y: Math.round(box.y + v.scrollTop + v.clientHeight / 2),
      };
    });

    await page.mouse.move(pressScreen.x, pressScreen.y);
    await page.mouse.down();
    await page.mouse.move(pressScreen.x + SUBTHRESHOLD.x, pressScreen.y + SUBTHRESHOLD.y);
    await expect(
      page.locator("svg.drawing rect.draft-preview"),
      "the palette never previews a ghost",
    ).toHaveCount(0);
    await page.mouse.up();

    // The press-and-release is an ordinary click: one addElement lands at
    // the viewport centre with the kind's default name.
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the click writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const commands = (await readWire(page))!.commands.slice(commandsBefore);
    expect(commands.length, "exactly one new command").toBe(1);
    expect(commands[0].kind).toBe("edit");
    const intent = commands[0].intent as WireIntent & {
      readonly element?: Record<string, unknown>;
    };
    expect(intent.type).toBe("addElement");
    expect(intent.diagramId).toBe(contextDiagram(before.model).id);
    expect(intent.element).toEqual({
      id: "system",
      name: "Software System",
      kind: "system",
      responsibility: "",
    });
    expect(intent.position).toEqual(expected);

    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the stored model revision advanced",
      })
      .toBe(revision + 1);
    const after = await readView(page);
    expect(placementOf(after.model, "system")).toEqual(expected);
    await expect(page.locator('[data-element="system"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[role="status"].sr-only')).toContainText("Selected Software System");
    await expect(page.getByRole("dialog"), "click-to-place is modal-free").toHaveCount(0);
  });

  test("context does not accept reuse; containers expose it through the navigator", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const commandsBefore = (await readWire(page))!.commands.length;

    // Context diagram: the standalone reuse action is gone from the palette,
    // and the creation tools remain.
    const tools = page.getByRole("group", { name: "Drawing tools" });
    await expect(tools.getByRole("button", { name: "Person", exact: true })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Software system", exact: true })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Arrow", exact: true })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Place existing…" })).toHaveCount(0);

    // The wide navigator dock drills into a container diagram, where the
    // reuse action — and the whole place-existing workflow — is untouched.
    const navigator = page.getByLabel("Model navigator", { exact: true });
    await navigator.getByRole("button", { name: "Expand Shop platform", exact: true }).click();
    const containers = navigator.getByRole("button", {
      name: "Shop platform containers",
      exact: true,
    });
    await expect(containers).toBeVisible();
    await containers.click();

    await expect(
      page.getByRole("heading", { name: "Shop platform containers", exact: true }),
    ).toBeVisible();
    await expect(tools.getByRole("button", { name: "Place existing…" })).toHaveCount(0);
    const id = await navigator
      .getByRole("button", { name: "Shopper", exact: true })
      .getAttribute("data-nav-element");
    const existing = navigatorElement(page, id!);
    await expect(existing).toHaveAttribute("draggable", "true");
    const menu = await openPlacementMenu(page, id!);
    await expect(menu.getByRole("menuitem", { name: "Add to this drawing" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(existing).toBeFocused();

    // Navigating and opening the dialog never write.
    const commandsAfter = (await readWire(page))!.commands.slice(commandsBefore);
    expect(
      commandsAfter.map((command) => command.kind),
      "navigation only updates the authority's review scope, with no model write",
    ).toEqual(["deletion:activate"]);
    expect((await readView(page)).revision, "the stored model does not move").toBe(revision);
    expect(contextDiagram((await readView(page)).model).placements.length).toBe(4);
  });
});

test.describe("narrow palette surfaces", () => {
  test.use({ viewport: { width: 720, height: 900 } });

  test("the narrow context palette drops Place existing… and keeps the creation tools", async ({
    page,
  }) => {
    await openContext(page);

    const tools = page.getByRole("group", { name: "Drawing tools" });
    await expect(tools).toBeVisible();
    await expect(tools.getByRole("button", { name: "Person", exact: true })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Software system", exact: true })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Arrow", exact: true })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Place existing…" })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// Armed Arrow tool (archie #8 R7-c): Alt-click arms with the pressed shape
// as the source; the next ordinary click on a valid different placed target
// commits exactly one addArrow immediately — no provisional form; an armed
// body drag previews the connection instead of moving, and a valid release
// commits. Single-shot on every creation path — zero writes while armed.
// The palette audit and the viewBox/CTM pointer-transform audit close the
// slice. All tests drive the real hosted worker and read the wire log.
// ---------------------------------------------------------------------------

// Generic body press for any card: the press point must truly hit the card
// body in the live SVG — checked with document.elementFromPoint — not just
// land inside the rendered bounding box, because the grab point off the
// centre can sit on the name text (the shop-specific bodyPress above is
// left untouched for the movement suite).
async function bodyPressAt(page: Page, elementId: string, centre: Point): Promise<Point> {
  const grab = { x: centre.x + GRAB_OFFSET.x, y: centre.y + GRAB_OFFSET.y };
  const card = await page.locator(`[data-element="${elementId}"] rect.card`).boundingBox();
  const viewport = page.viewportSize();
  expect(
    card !== null && viewport !== null,
    `the ${elementId} card body and the viewport are measurable`,
  ).toBe(true);

  // The grab point off the centre is kept only when the true hit there is
  // the card body; otherwise a grid of candidates well inside the rendered
  // body — bottom-right corner first — is scanned, clear of the name,
  // responsibility and drill controls a centre press lands on.
  const candidates: Point[] = [await toScreen(page, grab)];
  for (const fx of [0.88, 0.7, 0.52, 0.34, 0.16]) {
    for (const fy of [0.85, 0.68, 0.5, 0.32]) {
      candidates.push({ x: card!.x + card!.width * fx, y: card!.y + card!.height * fy });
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
        const group = el.closest("[data-element]");
        const cls = el.getAttribute("class");
        return {
          insideMatchingBody: group !== null && group.getAttribute("data-element") === id,
          clearOfTextAndDrill: !el.closest(
            ".card-name, [class*='responsibility'], [class*='drill'], text, tspan, button, [role='button'], foreignObject",
          ),
          described: `<${el.tagName.toLowerCase()}${cls ? ` class="${cls}"` : ""}>`,
        };
      },
      { point: candidate, id: elementId },
    );
    lastHit = hit === null ? "no element at the point" : `hit ${hit.described}`;
    if (hit !== null && hit.insideMatchingBody && hit.clearOfTextAndDrill) {
      chosen = candidate;
      break;
    }
  }

  expect(
    chosen !== null,
    `a press point for the ${elementId} card (centre ${JSON.stringify(centre)}) truly hits the card body, clear of name/responsibility/drill; last candidate: ${lastHit}`,
  ).toBe(true);
  expect(
    card !== null &&
      chosen!.x >= card!.x &&
      chosen!.x <= card!.x + card!.width &&
      chosen!.y >= card!.y &&
      chosen!.y <= card!.y + card!.height,
    `press point ${JSON.stringify(chosen)} lands on the ${elementId} card body`,
  ).toBe(true);
  expect(
    viewport !== null && chosen!.x <= viewport.width && chosen!.y <= viewport.height,
    "press point is inside the viewport",
  ).toBe(true);
  return chosen!;
}

// A window blur that reads as lost focus (archie #78's guard): the document
// hands its focus off first, so hasFocus() is false when the synthetic event
// lands — exactly like a real window blur. The raw dispatch while the document
// still holds focus is an in-page handoff and keeps its own pin below.
async function lostFocusBlur(page: Page): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.dispatchEvent(new Event("blur"));
  });
}

// Alt-click: the Alt modifier is held across the pointer events so the
// pointerdown and click carry altKey, exactly like a real Alt-click.
async function altClick(page: Page, screen: Point): Promise<void> {
  await page.keyboard.down("Alt");
  await page.mouse.move(screen.x, screen.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up("Alt");
}

// A blank diagram point well clear of every fixture card, as a screen point.
async function blankScreen(page: Page): Promise<Point> {
  return toScreen(page, { x: 200, y: 300 });
}

// The rendered centre of a card's name text, as a screen point.
async function nameTextScreen(page: Page, elementId: string): Promise<Point> {
  return page.evaluate((id) => {
    const t = document.querySelector(`[data-element="${id}"] .card-name`);
    if (!t) throw new Error(`name text missing for ${id}`);
    const b = t.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, elementId);
}

function viewportScroll(page: Page): Promise<{ left: number; top: number }> {
  return page.evaluate(() => {
    const v = document.querySelector<HTMLElement>(".viewport")!;
    return { left: v.scrollLeft, top: v.scrollTop };
  });
}

// Click a palette button: click-to-place commits one addElement at the
// viewport centre and advances the revision — the concurrent-edit
// simulation for the stale-stamp paths.
async function clickPalette(page: Page, name: string): Promise<void> {
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", { name, exact: true })
    .click();
}

function arrowTool(page: Page) {
  return page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", { name: "Arrow", exact: true });
}

function halo(page: Page) {
  return page.locator("svg.drawing rect.connect-source");
}

function pendingForm(page: Page) {
  return page.locator("form.arrow-form");
}

// The footer status bar renders on the web surface too (archie #73), so the
// announcement is read from its sr-only span rather than a bare role query.
async function statusText(page: Page): Promise<string> {
  return (await page.locator('[role="status"].sr-only').textContent()) ?? "";
}

test.describe("armed Arrow tool", () => {
  test("Option-click arms the tool with no source, announces it, and writes and moves nothing", async ({
    page,
  }) => {
    // Bug #72: Option (Alt) click is plain arming — the first box clicked
    // becomes the source, the next the target. No shape is consumed by the
    // arming press itself.
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const commandsBefore = (await readWire(page))!.commands.length;
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");

    // Option-click the shopper body: arms with NO source.
    const shopperCentre = await renderedCentre(page, "shopper");
    const shopperPress = await bodyPressAt(page, "shopper", shopperCentre);
    await altClick(page, shopperPress);

    // The pressed-button state shows the armed mode; no halo yet — there is
    // no source to indicate.
    await expect(halo(page), "no source means no halo").toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "true");
    const status = await statusText(page);
    expect(status).toContain("Arrow tool armed.");
    // Arming is not a click selection: the shopper stays unselected.
    await expect(page.locator('[data-element="shopper"]')).toHaveAttribute("aria-pressed", "false");
    // Zero writes, zero movement, no dialog.
    expect((await readWire(page))!.commands.length, "arming writes nothing").toBe(commandsBefore);
    expect((await readView(page)).revision, "arming does not advance the revision").toBe(revision);
    expect(placementOf((await readView(page)).model, "shopper")).toEqual(shopperCentre);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The first ordinary click sets the source: the halo appears.
    await page.mouse.move(shopperPress.x, shopperPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(halo(page)).toBeVisible();
    expect(await statusText(page)).toContain("Shopper is the source.");

    // Escape disarms: halo gone, button state off, the disarm announcement,
    // still zero writes.
    await page.keyboard.press("Escape");
    await expect(halo(page), "Escape clears the halo").toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");
    expect(await statusText(page)).toContain("Arrow tool disarmed.");
    expect((await readWire(page))!.commands.length, "disarming writes nothing").toBe(
      commandsBefore,
    );

    // Option-click on blank canvas arms the same way.
    const blank = await blankScreen(page);
    await altClick(page, blank);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "true");
    expect(await statusText(page)).toContain("Arrow tool armed.");
    await page.keyboard.press("Escape");

    // A repeated Option-click while already armed stays armed — the mode is
    // idempotent, never a toggle mid-journey.
    await altClick(page, shopperPress);
    await altClick(page, shopperPress);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");

    expect((await readWire(page))!.commands.length, "no inert Option-click writes").toBe(
      commandsBefore,
    );
    expect((await readView(page)).revision).toBe(revision);
  });

  for (const trigger of ["Arrow button", "Option key", "Option-click"] as const) {
    test(`${trigger} uses the already selected shape as the source`, async ({ page }) => {
      await openContext(page);
      const shopper = page.locator('[data-element="shopper"]');
      await shopper.locator(".card-name").first().click();
      await expect(shopper).toHaveAttribute("aria-pressed", "true");
      const before = (await readWire(page))!.commands.length;

      if (trigger === "Arrow button") await arrowTool(page).click();
      if (trigger === "Option key") await page.keyboard.press("Alt");
      if (trigger === "Option-click") await shopper.click({ modifiers: ["Alt"] });

      await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "true");
      await expect(halo(page)).toBeVisible();
      expect(await statusText(page)).toContain("Shopper is the source.");
      expect((await readWire(page))!.commands.length).toBe(before);
      await expect(shopper).toHaveAttribute("aria-pressed", "true");

      await page.locator('[data-element="shop"] .card-name').first().click();
      await expect(halo(page)).toHaveCount(0);
      await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");
      await expect
        .poll(async () =>
          (await readWire(page))!.commands
            .slice(before)
            .filter(({ intent }) => intent?.type === "addArrow")
            .map(({ intent }) => intent),
        )
        .toMatchObject([{ arrow: { source: "shopper", target: "shop" } }]);
    });
  }

  test("held Option previews the pointer and commits exactly one arrow to a valid click", async ({
    page,
  }) => {
    await openContext(page);
    await page.locator('[data-element="shopper"] .card-name').click();
    const baseline = (await readWire(page))!.commands.length;
    const preview = page.locator(".option-connect-preview");
    const target = await nameTextScreen(page, "shop");
    const blank = await blankScreen(page);

    await page.keyboard.down("Alt");
    await page.mouse.move(blank.x, blank.y);
    await expect(preview).toHaveCount(1);
    const first = await preview.getAttribute("d");
    await page.mouse.move(target.x, target.y);
    await expect(preview).not.toHaveAttribute("d", first ?? "");
    const [x, y] = (await preview.getAttribute("d"))!.split(" ").slice(-2).map(Number);
    const point = await toDiagram(page, { x: Math.round(target.x), y: Math.round(target.y) });
    expect(Math.abs(x - point.x)).toBeLessThan(2);
    expect(Math.abs(y - point.y)).toBeLessThan(2);
    expect((await readWire(page))!.commands).toHaveLength(baseline);
    await page.mouse.move(blank.x, blank.y);
    await page.mouse.down();
    if (process.env.ARCHIE_168_SCREENSHOT) {
      const openSpace = await toScreen(page, { x: 330, y: 310 });
      await page.mouse.move(openSpace.x, openSpace.y, { steps: 3 });
      await expect(preview).not.toHaveAttribute("d", first ?? "");
      await page.screenshot({ path: process.env.ARCHIE_168_SCREENSHOT });
    }
    await page.mouse.move(target.x, target.y, { steps: 5 });
    await expect(preview).toHaveCount(1);
    const heldPath = await preview.getAttribute("d");
    expect(heldPath).not.toEqual(first);
    await page.mouse.up();
    await expect(preview).toHaveCount(0);
    expect((await readWire(page))!.commands).toHaveLength(baseline);

    await page.mouse.move(target.x + 2, target.y);
    await expect(preview).toHaveCount(1);
    await page.mouse.down();
    await page.mouse.up();
    await expect(preview).toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.up("Alt");
    await expect
      .poll(async () =>
        (await readWire(page))!.commands
          .slice(baseline)
          .filter(({ intent }) => intent?.type === "addArrow")
          .map(({ intent }) => intent),
      )
      .toMatchObject([{ arrow: { source: "shopper", target: "shop" } }]);
  });

  test("Option preview clears on release, canvas exit and Escape without changing the drawing", async ({
    page,
  }) => {
    await openContext(page);
    await page.locator('[data-element="shopper"] .card-name').click();
    const baseline = (await readWire(page))!.commands.length;
    const preview = page.locator(".option-connect-preview");
    const blank = await blankScreen(page);
    await page.keyboard.down("Alt");
    await page.mouse.move(blank.x, blank.y);
    await expect(preview).toHaveCount(1);
    await page.keyboard.up("Alt");
    await expect(preview).toHaveCount(0);
    await expect(halo(page)).toBeVisible();

    await page.keyboard.down("Alt");
    await page.mouse.move(blank.x + 10, blank.y);
    await expect(preview).toHaveCount(1);
    await arrowTool(page).hover();
    await expect(preview).toHaveCount(0);
    await page.mouse.move(blank.x, blank.y);
    await expect(preview).toHaveCount(1);
    await page.mouse.down();
    await page.mouse.up();
    await expect(halo(page)).toBeVisible();
    expect(await statusText(page)).toContain("An arrow needs a placed shape as its target.");
    await page.mouse.move(blank.x + 10, blank.y);
    await expect(preview).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await expect(halo(page)).toHaveCount(0);
    await page.keyboard.up("Alt");
    expect((await readWire(page))!.commands).toHaveLength(baseline);
  });

  test("Option does not arm Arrow while editing shape properties", async ({ page }) => {
    await openContext(page);
    await page.locator('[data-element="shopper"]').press("Enter");
    const name = page.locator(".properties").getByLabel("Name", { exact: true });
    await name.focus();
    await name.press("Alt");
    await expect(name).toBeFocused();
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");
    await expect(halo(page)).toHaveCount(0);
  });

  test("holding Option before releasing the click uses the selected shape as the source", async ({
    page,
  }) => {
    await openContext(page);
    const selected = page.locator('[data-element="shopper"]');
    await selected.press("Enter");
    const source = await bodyPressAt(page, "shopper", await renderedCentre(page, "shopper"));
    await page.mouse.move(source.x, source.y);
    await page.mouse.down();
    await page.keyboard.down("Alt");
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");
    await page.mouse.up();
    await page.keyboard.up("Alt");
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "true");
    await expect(halo(page)).toBeVisible();
    expect(await statusText(page)).toContain("Shopper is the source.");
    await expect(selected).toHaveAttribute("aria-pressed", "true");
  });

  test("a valid target click commits exactly one addArrow immediately, selects it without scrolling, and is single-shot", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const diagramId = contextDiagram(before.model).id;
    const commandsBefore = (await readWire(page))!.commands.length;

    // Option-click arms with no source (bug #72): the first ordinary click on
    // the shopper sets the source, the second commits the target.
    const shopperPress = await bodyPressAt(page, "shopper", await renderedCentre(page, "shopper"));
    await altClick(page, shopperPress);
    await page.mouse.move(shopperPress.x, shopperPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(halo(page)).toBeVisible();
    const shopPress = await bodyPressAt(page, "shop", await renderedCentre(page, "shop"));

    const scrollBefore = await viewportScroll(page);

    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.up();

    // The target click commits immediately — no provisional form, no
    // intermediate draft — exactly one addArrow: id "arrow"
    // (suggestedId of the empty label), shopper → shop, label "".
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the target click writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const commands = (await readWire(page))!.commands.slice(commandsBefore);
    expect(commands.length, "exactly one new command").toBe(1);
    expect(commands[0].kind).toBe("edit");
    const intent = commands[0].intent as WireIntent & {
      readonly arrow?: Record<string, unknown>;
    };
    expect(intent.type).toBe("addArrow");
    expect(intent.diagramId).toBe(diagramId);
    expect(intent.arrow).toEqual({ id: "arrow", source: "shopper", target: "shop", label: "" });
    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the stored model revision advanced for the arrow",
      })
      .toBe(revision + 1);

    // The new arrow renders, is selected and focused — without scrolling the
    // viewport — and no form ever opened.
    const newArrow = page.locator('g[data-arrow="arrow"]');
    await expect(newArrow).toBeVisible();
    const route = await newArrow.locator("path[marker-end]").getAttribute("d");
    expect(route?.match(/[MLC]/g)).toEqual(["M", "L"]);
    await expect(page.getByRole("combobox", { name: "Route", exact: true })).toHaveValue(
      "straight",
    );
    await expect(page.locator('[role="status"].sr-only')).toContainText(
      "Arrow added from Shopper to Shop platform, and selected.",
    );
    await expect
      .poll(
        async () => page.evaluate(() => document.activeElement?.getAttribute("data-arrow") ?? null),
        { message: "focus lands on the new arrow" },
      )
      .toBe("arrow");
    expect(await viewportScroll(page), "the commit does not scroll the viewport").toEqual(
      scrollBefore,
    );
    await expect(pendingForm(page), "the commit never opens a form").toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.locator("svg.drawing path.draft-preview"),
      "the commit never renders a draft path",
    ).toHaveCount(0);
    await expect(halo(page), "the commit clears the halo").toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");

    // Single-shot: the next ordinary click selects normally, writes nothing,
    // and never commits another arrow.
    const warehousePress = await bodyPressAt(
      page,
      "warehouse",
      await renderedCentre(page, "warehouse"),
    );
    await page.mouse.move(warehousePress.x, warehousePress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.locator('[data-element="warehouse"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await statusText(page)).toContain("Selected Warehouse");
    await expect(pendingForm(page)).toHaveCount(0);
    expect((await readWire(page))!.commands.length, "the select click writes nothing").toBe(
      commandsBefore + 1,
    );
  });

  test("Escape disarms the armed tool with zero writes, and no provisional form ever opens", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const commandsBefore = (await readWire(page))!.commands.length;
    const shopperPress = await bodyPressAt(page, "shopper", await renderedCentre(page, "shopper"));
    const shopPress = await bodyPressAt(page, "shop", await renderedCentre(page, "shop"));

    // Escape while armed with a source: the armed state clears fully, and
    // nothing is written — the commit path never opens a form to cancel.
    // Option-click arms with no source (bug #72); the first click sets it.
    await altClick(page, shopperPress);
    await page.mouse.move(shopperPress.x, shopperPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(halo(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(pendingForm(page), "no form ever opens").toHaveCount(0);
    await expect(halo(page), "Escape clears the halo").toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");
    expect(await statusText(page)).toContain("Arrow tool disarmed.");

    // Escape from the palette-armed (source-less) state: same contract.
    await arrowTool(page).click();
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(pendingForm(page)).toHaveCount(0);
    await expect(halo(page)).toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");

    // A late ordinary click on the shop is a plain selection: no arrow.
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.locator('[data-element="shop"]')).toHaveAttribute("aria-pressed", "true");

    expect((await readWire(page))!.commands.length, "Escape writes nothing").toBe(commandsBefore);
    expect((await readView(page)).revision, "the stored model does not move").toBe(revision);
    expect(placementOf((await readView(page)).model, "shop"), "the shop never moved").toEqual(
      placementOf(before.model, "shop"),
    );
  });

  test("invalid targets explain and preserve the armed state, then a valid target commits immediately", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const commandsBefore = (await readWire(page))!.commands.length;
    const shopperPress = await bodyPressAt(page, "shopper", await renderedCentre(page, "shopper"));
    // Option-click arms with no source (bug #72); the first click sets it.
    await altClick(page, shopperPress);
    await page.mouse.move(shopperPress.x, shopperPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(halo(page)).toBeVisible();

    // Clicking the source itself: the self-target explanation, armed kept.
    await page.mouse.move(shopperPress.x, shopperPress.y);
    await page.mouse.down();
    await page.mouse.up();
    expect(await statusText(page)).toContain("An arrow cannot start and end on Shopper.");
    await expect(halo(page), "the self-target keeps the armed state").toBeVisible();
    expect((await readWire(page))!.commands.length, "the invalid target writes nothing").toBe(
      commandsBefore,
    );
    expect((await readView(page)).revision, "the stored model does not move").toBe(before.revision);

    // Clicking an arrow path: not a placed shape, armed kept.
    const arrowTarget = await toScreen(page, { x: 250, y: 120 });
    await page.mouse.click(arrowTarget.x, arrowTarget.y);
    expect(await statusText(page)).toContain("Browses is not placed on this drawing.");
    await expect(halo(page), "the arrow target keeps the armed state").toBeVisible();

    // Clicking blank canvas: the placed-shape explanation, armed kept.
    const blank = await blankScreen(page);
    await page.mouse.click(blank.x, blank.y);
    expect(await statusText(page)).toContain("An arrow needs a placed shape as its target.");
    await expect(halo(page), "the blank target keeps the armed state").toBeVisible();

    // A valid different placed target commits immediately: exactly one
    // addArrow, shopper → warehouse, no form.
    const warehousePress = await bodyPressAt(
      page,
      "warehouse",
      await renderedCentre(page, "warehouse"),
    );
    await page.mouse.move(warehousePress.x, warehousePress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the valid target click writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const commands = (await readWire(page))!.commands.slice(commandsBefore);
    expect(commands.length, "exactly one new command").toBe(1);
    expect(commands[0].kind).toBe("edit");
    const intent = commands[0].intent as WireIntent & {
      readonly arrow?: Record<string, unknown>;
    };
    expect(intent.type).toBe("addArrow");
    expect(intent.arrow).toEqual({
      id: "arrow",
      source: "shopper",
      target: "warehouse",
      label: "",
    });
    await expect(page.locator('[role="status"].sr-only')).toContainText(
      "Arrow added from Shopper to Warehouse, and selected.",
    );
    await expect(pendingForm(page), "the commit never opens a form").toHaveCount(0);
  });

  // Invalid releases must happen while the tool is still armed: blank, then
  // the source itself, and the valid drag last — a valid release commits.
  test("an armed body drag previews the connection without moving; invalid releases explain while armed and a valid release commits immediately", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const commandsBefore = (await readWire(page))!.commands.length;

    // Option-click arms with no source (bug #72); the first click on the shop
    // sets it, then a press-drag previews the connection from the armed
    // source instead of moving the shape.
    const shopCentre = await renderedCentre(page, "shop");
    const shopPress = await bodyPressAt(page, "shop", shopCentre);
    await altClick(page, shopPress);
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(halo(page)).toBeVisible();

    // An invalid release on blank canvas explains and keeps the armed state.
    const blank = await blankScreen(page);
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.move(blank.x, blank.y, { steps: 6 });
    await expect(page.locator("svg.drawing path.connect-preview.connect-invalid")).toBeVisible();
    await page.mouse.up();
    expect(await statusText(page)).toContain("An arrow needs a placed shape as its target.");
    await expect(halo(page), "the invalid release keeps the armed state").toBeVisible();
    await expect(pendingForm(page)).toHaveCount(0);

    // A release back on the source explains the same-shape rule, armed kept.
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.move(shopPress.x + PAST_THRESHOLD.x, shopPress.y + PAST_THRESHOLD.y);
    await page.mouse.up();
    expect(await statusText(page)).toContain("An arrow cannot start and end on the same shape.");
    await expect(halo(page)).toBeVisible();
    await expect(pendingForm(page)).toHaveCount(0);

    // A valid drag to the payments card previews the connection mid-motion —
    // nothing is written and nothing moves — and the valid release commits.
    const paymentsScreen = await toScreen(page, await renderedCentre(page, "payments"));
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.move(paymentsScreen.x, paymentsScreen.y, { steps: 6 });
    // The dashed preview renders valid over the payments card, mid-drag.
    // The preview is a horizontal line, so its geometric bounding box has
    // zero height and toBeVisible rejects it: assert the mounted path, its
    // valid non-empty d, a positive visible computed stroke and its real
    // geometrical length instead of ignoring the preview.
    const preview = page.locator("svg.drawing path.connect-preview.connect-valid");
    await expect(preview, "the valid connect preview is mounted mid-drag").toHaveCount(1);
    const previewStroke = await page.evaluate(() => {
      const path = document.querySelector<SVGPathElement>(
        "svg.drawing path.connect-preview.connect-valid",
      );
      if (!path) return null;
      const style = getComputedStyle(path);
      return {
        d: path.getAttribute("d") ?? "",
        length: path.getTotalLength(),
        strokeWidth: Number.parseFloat(style.strokeWidth),
        stroke: style.stroke,
        visibility: style.visibility,
        display: style.display,
        opacity: Number.parseFloat(style.opacity),
      };
    });
    expect(previewStroke !== null, "the mounted preview is readable from the DOM").toBe(true);
    expect(previewStroke!.d.trim(), "the preview path carries a non-empty d").not.toBe("");
    expect(previewStroke!.d, "the preview d is a valid path").toMatch(/^M\s*[\d.-]/);
    expect(previewStroke!.length, "the preview has real geometrical length").toBeGreaterThan(0);
    expect(
      previewStroke!.strokeWidth,
      "the preview computed stroke width is positive",
    ).toBeGreaterThan(0);
    expect(previewStroke!.stroke, "the preview stroke paints a colour").not.toBe("none");
    expect(previewStroke!.visibility, "the preview is not visibility:hidden").not.toBe("hidden");
    expect(previewStroke!.display, "the preview is not display:none").not.toBe("none");
    expect(previewStroke!.opacity, "the preview is not fully transparent").toBeGreaterThan(0);
    expect(
      (await readWire(page))!.commands.length,
      "the connect drag writes nothing mid-motion",
    ).toBe(commandsBefore);
    expect((await readView(page)).revision).toBe(revision);
    const mid = await readView(page);
    expect(placementOf(mid.model, "shop"), "the pressed shape does not move").toEqual(shopCentre);
    for (const elementId of STILL_PLACED) {
      expect(placementOf(mid.model, elementId), `${elementId} does not move`).toEqual(
        placementOf(before.model, elementId),
      );
    }

    // The valid release commits the arrow immediately: exactly one addArrow,
    // the live gesture preview clears, and the armed mode is consumed.
    await page.mouse.up();
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the valid release writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const commands = (await readWire(page))!.commands.slice(commandsBefore);
    expect(commands.length, "exactly one new command").toBe(1);
    expect(commands[0].kind).toBe("edit");
    const intent = commands[0].intent as WireIntent & {
      readonly arrow?: Record<string, unknown>;
    };
    expect(intent.type).toBe("addArrow");
    expect(intent.arrow).toEqual({ id: "arrow", source: "shop", target: "payments", label: "" });
    await expect(
      page.locator("svg.drawing path.connect-preview"),
      "the live gesture preview clears on release",
    ).toHaveCount(0);
    await expect(page.locator('[role="status"].sr-only')).toContainText(
      "Arrow added from Shop platform to Payments provider, and selected.",
    );
    await expect(pendingForm(page), "the commit never opens a form").toHaveCount(0);
    await expect(halo(page), "the commit clears the halo").toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");

    expect((await readView(page)).revision, "the commit advances the revision once").toBe(
      revision + 1,
    );
    expect(placementOf((await readView(page)).model, "shop"), "the shop never moved").toEqual(
      shopCentre,
    );
  });

  test("a stale captured stamp refuses at target selection, explaining against the current drawing, and a re-armed target click then commits", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const diagramId = contextDiagram(before.model).id;
    const commandsBefore = (await readWire(page))!.commands.length;
    const staleMessage = "The drawing changed. Review the current drawing and try again.";

    // Option-click arms with no source (bug #72); the first click on the
    // shopper sets it. Then a concurrent palette click advances the revision
    // and invalidates the captured stamp.
    const shopperPress = await bodyPressAt(page, "shopper", await renderedCentre(page, "shopper"));
    await altClick(page, shopperPress);
    await page.mouse.move(shopperPress.x, shopperPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(halo(page)).toBeVisible();
    await clickPalette(page, "Person");
    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the concurrent palette click advances the revision",
      })
      .toBe(before.revision + 1);

    // Target selection revalidates: stale disarms, explains, writes no arrow.
    const warehousePress = await bodyPressAt(
      page,
      "warehouse",
      await renderedCentre(page, "warehouse"),
    );
    await page.mouse.move(warehousePress.x, warehousePress.y);
    await page.mouse.down();
    await page.mouse.up();
    expect(await statusText(page)).toContain(staleMessage);
    await expect(halo(page), "the stale target click disarms").toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");
    await expect(pendingForm(page)).toHaveCount(0);

    // A second palette click lands on the fresh revision, then re-arming and
    // the target click commit immediately: exactly one addArrow,
    // shopper → warehouse, and no form anywhere in the flow.
    await clickPalette(page, "Software system");
    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the second palette click advances the revision again",
      })
      .toBe(before.revision + 2);

    await page.locator('[data-element="shopper"]').press("Enter");
    await page.keyboard.press("Alt");
    await expect(halo(page)).toBeVisible();
    await page.mouse.move(warehousePress.x, warehousePress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the re-armed target click writes exactly one more command",
      })
      .toBe(commandsBefore + 3);
    const wire = await readWire(page);
    const arrows = wire!.commands.filter(
      (command) => (command.intent as { type?: string } | undefined)?.type === "addArrow",
    );
    expect(arrows, "exactly one addArrow is ever written").toHaveLength(1);
    const arrowIntent = arrows[0].intent as {
      readonly diagramId?: string;
      readonly arrow?: Record<string, unknown>;
    };
    expect(arrowIntent.diagramId).toBe(diagramId);
    expect(arrowIntent.arrow).toEqual({
      id: "arrow",
      source: "shopper",
      target: "warehouse",
      label: "",
    });
    await expect(page.locator('[role="status"].sr-only')).toContainText(
      "Arrow added from Shopper to Warehouse, and selected.",
    );
    await expect(pendingForm(page), "the commit never opens a form").toHaveCount(0);
    const after = await readView(page);
    expect(contextDiagram(after.model).id).toBe(diagramId);
  });

  test("the Arrow button arms the tool: click-to-set-source, one committed addArrow, and plain drags move after", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const diagramId = contextDiagram(before.model).id;
    const commandsBefore = (await readWire(page))!.commands.length;

    // The Arrow button arms the tool: pressed state and the awaiting-source
    // announcement — it never opens the Properties draft or a form.
    await arrowTool(page).click();
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "true");
    expect(await statusText(page)).toContain(
      "Arrow tool armed. Click a placed shape to set the source; Escape cancels.",
    );
    await expect(
      page.locator(".properties .properties-empty"),
      "arming never opens the Properties draft",
    ).toHaveText("Nothing selected");
    await expect(pendingForm(page), "arming never opens a provisional form").toHaveCount(0);
    expect((await readWire(page))!.commands.length, "arming writes nothing").toBe(commandsBefore);

    // The first placed-shape click captures the source: shopper announces
    // itself as the source and the tool stays armed.
    const shopperPress = await bodyPressAt(page, "shopper", await renderedCentre(page, "shopper"));
    await page.mouse.move(shopperPress.x, shopperPress.y);
    await page.mouse.down();
    await page.mouse.up();
    expect(await statusText(page)).toContain(
      "Shopper is the source. Click a different placed shape to finish; Escape cancels.",
    );
    await expect(halo(page), "the source click renders the halo").toBeVisible();
    expect((await readWire(page))!.commands.length, "capturing the source writes nothing").toBe(
      commandsBefore,
    );

    // The next placed-shape click commits: exactly one addArrow,
    // shopper → shop, label "", with the auto identifier.
    const shopPress = await bodyPressAt(page, "shop", await renderedCentre(page, "shop"));
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the target click writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const commands = (await readWire(page))!.commands.slice(commandsBefore);
    expect(commands[0].kind).toBe("edit");
    const intent = commands[0].intent as WireIntent & {
      readonly arrow?: Record<string, unknown>;
    };
    expect(intent.type).toBe("addArrow");
    expect(intent.diagramId).toBe(diagramId);
    expect(intent.arrow).toEqual({ id: "arrow", source: "shopper", target: "shop", label: "" });
    await expect(page.locator('g[data-arrow="arrow"]')).toBeVisible();
    await expect(page.locator('[role="status"].sr-only')).toContainText(
      "Arrow added from Shopper to Shop platform, and selected.",
    );
    await expect(arrowTool(page), "the commit consumes the armed mode").toHaveAttribute(
      "aria-pressed",
      "false",
    );

    // Ordinary movement is intact after the whole flow: a plain body drag
    // still commits exactly one moveElement.
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.move(shopPress.x + NET_DELTA.x, shopPress.y + NET_DELTA.y, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the plain drag writes exactly one more command",
      })
      .toBe(commandsBefore + 2);
    const move = (await readWire(page))!.commands.at(-1)!;
    expect(move.kind).toBe("edit");
    const moveIntent = move.intent as WireIntent;
    expect(moveIntent.type).toBe("moveElement");
    expect(moveIntent.elementId).toBe("shop");
    const shopOrigin = placementOf(before.model, "shop");
    expect(moveIntent.position).toEqual({
      x: shopOrigin.x + NET_DELTA.x,
      y: shopOrigin.y + NET_DELTA.y,
    });
    // readView is stale immediately after a write: poll the stored revision,
    // then assert the settled placement really landed at origin + delta.
    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the stored model revision advanced for both writes",
      })
      .toBe(revision + 2);
    const after = await readView(page);
    expect(placementOf(after.model, "shop"), "the shop settles at its final placement").toEqual({
      x: shopOrigin.x + NET_DELTA.x,
      y: shopOrigin.y + NET_DELTA.y,
    });
  });

  test("palette activation by mouse click and by keyboard each place exactly one element", async ({
    page,
  }) => {
    await openContext(page);

    const commandsBefore = (await readWire(page))!.commands.length;
    const person = page
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Person", exact: true });

    // A plain mouse click places immediately: one addElement, and the new
    // card is selected — no element editor, no dialog.
    await person.click();
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the mouse click places exactly one element",
      })
      .toBe(commandsBefore + 1);
    await expect(page.locator('[data-element="person"]')).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Keyboard activation (Enter) places the next one the same way; the id
    // suggestion advances to the free variant.
    await person.focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the keyboard activation places exactly one more element",
      })
      .toBe(commandsBefore + 2);
    await expect(page.locator('[data-element="person-2"]')).toBeVisible();

    const commands = (await readWire(page))!.commands.slice(commandsBefore);
    expect(commands.length, "exactly two placements").toBe(2);
    for (const command of commands) {
      expect(command.kind).toBe("edit");
      const intent = command.intent as WireIntent;
      expect(intent.type).toBe("addElement");
    }
  });

  test("the armed mode survives window blur while an in-flight gesture cancels, and Escape cancels the gesture and disarms", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const commandsBefore = (await readWire(page))!.commands.length;
    const shopPress = await bodyPressAt(page, "shop", await renderedCentre(page, "shop"));
    const paymentsScreen = await toScreen(page, await renderedCentre(page, "payments"));

    // Option-click arms with no source (bug #72); the first click on the shop
    // sets it. Then blur the window: the armed mode is a mode, not a gesture —
    // it survives.
    await altClick(page, shopPress);
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(halo(page)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(halo(page), "blur keeps the armed mode").toBeVisible();
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "true");

    // An in-flight connect gesture cancels on blur: the preview clears, the
    // armed state stays, and releasing on a target writes nothing and opens
    // nothing (the gesture's own click is consumed). The blur reads as lost
    // focus (archie #78's guard): an in-page handoff — a blur while the
    // document still holds focus — is not a lost gesture.
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.move(shopPress.x + PAST_THRESHOLD.x + 20, shopPress.y, { steps: 4 });
    await expect(page.locator("svg.drawing path.connect-preview")).toBeVisible();
    await lostFocusBlur(page);
    await expect(
      page.locator("svg.drawing path.connect-preview"),
      "blur cancels the in-flight gesture",
    ).toHaveCount(0);
    await expect(halo(page)).toBeVisible();
    await page.mouse.move(paymentsScreen.x, paymentsScreen.y, { steps: 4 });
    await page.mouse.up();
    await expect(pendingForm(page), "the blurred release opens nothing").toHaveCount(0);
    await expect(halo(page)).toBeVisible();

    // Escape cancels an in-flight gesture and disarms in the same stroke.
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.move(shopPress.x + PAST_THRESHOLD.x + 20, shopPress.y, { steps: 4 });
    await expect(page.locator("svg.drawing path.connect-preview")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.locator("svg.drawing path.connect-preview"),
      "Escape cancels the in-flight gesture",
    ).toHaveCount(0);
    await expect(halo(page), "Escape disarms the tool").toHaveCount(0);
    await expect(arrowTool(page)).toHaveAttribute("aria-pressed", "false");
    expect(await statusText(page)).toContain("Arrow tool disarmed.");
    await page.mouse.up();

    expect((await readWire(page))!.commands.length, "no gesture wrote anything").toBe(
      commandsBefore,
    );
    expect((await readView(page)).revision).toBe(before.revision);
    expect(placementOf((await readView(page)).model, "shop"), "the shop never moved").toEqual(
      placementOf(before.model, "shop"),
    );
  });
});

// ---------------------------------------------------------------------------
// Properties and inline drawing text share the same revision-fenced model.
test.describe("shape and arrow Properties", () => {
  const nameForm = (page: Page) =>
    page.getByRole("textbox", { name: "Edit shape name", exact: true });

  test("clicking a shape name selects it without editing; Properties still edits the name", async ({
    page,
  }) => {
    await openContext(page);
    const card = page.locator('[data-element="shop"]');
    await card.locator(".card-name").first().click();
    await expect(nameForm(page)).toHaveCount(0);
    await expect(card).toHaveAttribute("aria-pressed", "true");
    const name = page.getByLabel("Name", { exact: true });
    await expect(name).toHaveValue("Shop platform");
    await name.fill("Shop Plus");
    await name.press("Enter");
    await expect(card.locator(".card-name").first()).toHaveText("Shop Plus");
  });

  test("double-clicking a name edits in the drawing, supports Escape and Undo, and body still drills", async ({
    page,
  }) => {
    await openContext(page);
    const card = page.locator('[data-element="shop"]');
    const name = card.locator(".card-name").first();
    const initial = await readView(page);
    await name.dblclick();
    const edit = nameForm(page);
    await expect(edit).toBeFocused();
    await expect(edit.locator("xpath=..")).toHaveAttribute("data-inline-drawing-text", "name");
    await edit.fill("Ignored draft");
    await edit.press("Escape");
    await expect(edit).toHaveCount(0);
    await expect(name).toHaveText("Shop platform");
    expect((await readView(page)).revision).toBe(initial.revision);
    await card.press("F2");
    await edit.fill("Retail platform");
    await edit.press("Enter");
    await expect(name).toHaveText("Retail platform");
    expect((await readView(page)).revision).toBe(initial.revision + 1);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Undo/ }).click();
    await expect(name).toHaveText("Shop platform");
    const body = await bodyPressAt(page, "shop", await renderedCentre(page, "shop"));
    await page.mouse.dblclick(body.x, body.y);
    await expect(
      page.getByRole("heading", { name: "Shop platform containers", exact: true }),
    ).toBeVisible();
  });

  test("an inline blur keeps its pinned destination when another shape is selected", async ({
    page,
  }) => {
    await holdWorkerEdit(page, "renameElement", "reply");
    await openContext(page);
    const oldShape = page.locator('[data-element="shop"]');
    const nextShape = page.locator('[data-element="payments"]');
    await oldShape.press("F2");
    await nameForm(page).fill("Retail platform");
    await nextShape.locator(".card-name").first().click();
    await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
    await expect(nextShape).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".properties").getByRole("status")).toHaveText(
      "Saving diagram text…",
    );
    await expect(page.locator(".properties").getByLabel("Name", { exact: true })).toHaveCount(0);
    await page.evaluate(() => window.archieReleaseHeldEdit?.());
    await expect(oldShape.locator(".card-name").first()).toHaveText("Retail platform");
    await expect(nextShape).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".properties").getByLabel("Name", { exact: true })).toHaveValue(
      "Payments provider",
    );
  });

  test("single arrow-label click selects, while double-click edits and blur saves once", async ({
    page,
  }) => {
    await openContext(page);
    const label = page.locator("[data-arrow-label] .arrow-label").first();
    const initial = await readView(page);
    await label.click();
    const editor = page.getByRole("textbox", { name: "Edit arrow label", exact: true });
    await expect(editor).toHaveCount(0);
    await label.dblclick();
    await expect(editor).toBeFocused();
    await editor.fill("Browses catalogue");
    await editor.press("Tab");
    await expect(editor).toHaveCount(0);
    await expect(label).toHaveText("Browses catalogue");
    expect((await readView(page)).revision).toBe(initial.revision + 1);
  });

  test("dragging from a shape name moves the shape exactly once", async ({ page }) => {
    await openContext(page);
    const before = await readView(page);
    const origin = placementOf(before.model, "shop");
    const baseline = (await readWire(page))!.commands.length;
    const start = await nameTextScreen(page, "shop");
    const startWorld = await toDiagram(page, start);
    const end = await toScreen(page, { x: startWorld.x + 80, y: startWorld.y + 40 });
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await readWire(page))!.commands.length).toBe(baseline + 1);
    const command = (await readWire(page))!.commands[baseline];
    expect(command.intent).toMatchObject({ type: "moveElement", elementId: "shop" });
    await expect.poll(async () => (await readView(page)).revision).toBe(before.revision + 1);
    const next = placementOf((await readView(page)).model, "shop");
    expect(next.x).toBeCloseTo(origin.x + 80, 0);
    expect(next.y).toBeCloseTo(origin.y + 40, 0);
    await expect(nameForm(page)).toHaveCount(0);
  });

  test("a blank arrow has no Add label button and Properties saves its label without moving either endpoint", async ({
    page,
  }) => {
    await openContext(page);

    const before = await readView(page);
    const revision = before.revision;
    const diagramId = contextDiagram(before.model).id;
    const commandsBefore = (await readWire(page))!.commands.length;

    // Author a blank relationship through the real drawing controls.
    const shopperPress = await bodyPressAt(page, "shopper", await renderedCentre(page, "shopper"));
    await altClick(page, shopperPress);
    await page.mouse.move(shopperPress.x, shopperPress.y);
    await page.mouse.down();
    await page.mouse.up();
    const shopPress = await bodyPressAt(page, "shop", await renderedCentre(page, "shop"));
    await page.mouse.move(shopPress.x, shopPress.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect
      .poll(async () => (await readWire(page))!.commands.length, {
        message: "the seeding target click writes exactly one command",
      })
      .toBe(commandsBefore + 1);
    const seededCommand = (await readWire(page))!.commands[commandsBefore];
    expect(seededCommand.kind).toBe("edit");
    const seededIntent = seededCommand.intent as WireIntent & {
      readonly arrow?: Record<string, unknown>;
    };
    expect(seededIntent.type).toBe("addArrow");
    expect(seededIntent.arrow).toEqual({
      id: "arrow",
      source: "shopper",
      target: "shop",
      label: "",
    });
    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the seeded arrow advanced the stored model revision",
      })
      .toBe(revision + 1);

    const seededCommands = (await readWire(page))!.commands.length;
    const seededRevision = (await readView(page)).revision;
    await expect(page.getByRole("button", { name: "Add label", exact: true })).toHaveCount(0);
    const relationship = page.locator('svg g[data-arrow="arrow"]');
    await relationship.press("Shift+F10");
    const arrowMenu = page.getByRole("menu", { name: "Arrow arrow", exact: true });
    await expect(arrowMenu.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(arrowMenu).toHaveCount(0);

    const inspector = page.locator("aside.properties");
    const label = inspector.getByRole("textbox", { name: "Label", exact: true });
    await expect(label).toHaveValue("");
    await label.fill("reads");
    await label.press("Enter");
    await expect.poll(async () => (await readWire(page))!.commands.length).toBe(seededCommands + 1);
    const commands = (await readWire(page))!.commands.slice(seededCommands);
    expect(commands.length, "exactly one new command").toBe(1);
    expect(commands[0].kind).toBe("edit");
    const intent = commands[0].intent as WireIntent & {
      readonly arrow?: Record<string, unknown>;
    };
    expect(intent.type).toBe("editArrow");
    expect(intent.diagramId).toBe(diagramId);
    expect(intent.arrow, "the endpoints are unchanged; only the label was edited").toEqual({
      id: "arrow",
      source: "shopper",
      target: "shop",
      label: "reads",
    });
    await expect
      .poll(async () => (await readView(page)).revision, {
        message: "the stored model revision advanced for the label",
      })
      .toBe(seededRevision + 1);
    await expect(page.locator('[data-arrow-label="arrow"]')).toHaveText("reads");
  });
});

test("a pending arrow does not expose the previous relationship’s editable Properties", async ({
  page,
}) => {
  await openContext(page);
  const shape = (id: string) => page.locator(`svg [data-element="${id}"]`);
  const properties = page
    .getByRole("complementary", { name: "Model navigator" })
    .locator(".properties");
  const label = properties.getByRole("textbox", { name: "Label", exact: true });
  const target = properties.getByRole("combobox", { name: "To", exact: true });

  await arrowTool(page).click();
  await shape("shopper").press("Enter");
  await shape("shop").press("Enter");
  await expect(target).toHaveValue("shop");
  await label.fill("First relationship");
  await label.press("Enter");
  await expect(properties.getByRole("heading", { name: "First relationship" })).toBeVisible();

  await page.evaluate(() => {
    window.__archieWire!.holdNextEditReply = true;
  });
  await arrowTool(page).click();
  await shape("shopper").press("Enter");
  await shape("payments").press("Enter");
  try {
    await expect
      .poll(() => page.evaluate(() => window.__archieWire!.holdNextEditReply))
      .toBe(false);
    await expect(label).toHaveCount(0);
  } finally {
    await page.evaluate(() => window.__archieWire!.releaseHeldEditReply());
  }
  await expect(target).toHaveValue("payments");
  await label.fill("Second relationship");
  await label.press("Enter");
  await expect(properties.getByRole("heading", { name: "Second relationship" })).toBeVisible();
  await expect(page.locator('svg [data-arrow="arrow"]')).toHaveAttribute(
    "aria-label",
    /First relationship/u,
  );
});

test("a valid preview over a shape overlapping the source commits that same target", async ({
  page,
}) => {
  await openContext(page);
  await page.locator('[data-element="payments"]').press("Enter");
  const x = page
    .locator("aside.properties:visible")
    .getByRole("spinbutton", { name: "X", exact: true });
  await x.fill("500");
  await x.press("Enter");
  await expect.poll(async () => (await renderedCentre(page, "payments")).x).toBe(500);

  await page.locator('[data-element="shop"]').press("Enter");
  await arrowTool(page).click();
  await expect(halo(page)).toBeVisible();
  const press = await toScreen(page, { x: 350, y: 134 });
  const overlap = await toScreen(page, { x: 450, y: 134 });
  expect(
    await page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest("[data-element]")?.getAttribute("data-element"),
      overlap,
    ),
  ).toBe("payments");
  const baseline = (await readWire(page))!.commands.length;
  await page.mouse.move(press.x, press.y);
  await page.mouse.down();
  await page.mouse.move(overlap.x, overlap.y, { steps: 6 });
  await expect(page.locator("path.connect-preview.connect-valid")).toHaveCount(1);
  expect((await readWire(page))!.commands.length).toBe(baseline);
  await page.mouse.up();
  await expect.poll(async () => (await readWire(page))!.commands.length).toBe(baseline + 1);
  const { intent } = (await readWire(page))!.commands[baseline];
  expect(intent).toMatchObject({
    type: "addArrow",
    arrow: { source: "shop", target: "payments" },
  });
});
