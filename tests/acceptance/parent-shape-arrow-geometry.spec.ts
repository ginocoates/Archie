import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #78 — arrows follow a parent-context shape while drilled down. The
// fixture (relationships-tracing.yaml) carries arrow-4 (Application C → System
// B) placed on the container view: a child-view arrow whose TARGET is a
// parent-context shape, so it anchors on a ghost endpoint. Two acceptance
// criteria are pinned:
//   1. While drilled down, moving the parent shape carries its connected
//      arrows with it — mid-drag the arrow re-anchors against the preview
//      position, and after release the committed placement keeps it anchored.
//   2. The authored move survives the collapse: on the context view the moved
//      shape sits at the committed position with its arrows intact.
// Conventions: archie-11's ghostBodyHit (press a painted body point — the name
// <text> is inert for move), archie-77's wire hook + lastMoveSettled polling
// (both snapshots taken BEFORE the drag; the release must land INSIDE the
// viewport or endDrag cancels silently).

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const crumb = (page: Page): Locator => page.locator('nav[aria-label="Breadcrumb"]');

async function openContainers(page: Page) {
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
}

/** A drag start point the ghost accepts: probe the ghost's own rect.card box
 * and keep the first point where elementFromPoint resolves to a painted body
 * shape inside this ghost. The name <text> is inert for move (archie-11). */
async function ghostBodyHit(page: Page, id: string): Promise<{ x: number; y: number }> {
  const g = ghost(page, id);
  await expect(g).toBeVisible();
  const box = await g.locator("rect.card").boundingBox();
  if (!box) throw new Error(`no rect.card on ghost ${id}`);
  const points = [
    { x: box.x + box.width * 0.1, y: box.y + box.height * 0.72 },
    { x: box.x + box.width * 0.9, y: box.y + box.height * 0.72 },
    { x: box.x + box.width * 0.3, y: box.y + box.height * 0.75 },
    { x: box.x + box.width * 0.7, y: box.y + box.height * 0.75 },
    { x: box.x + box.width / 2, y: box.y + box.height * 0.6 },
    { x: box.x + box.width * 0.3, y: box.y + box.height * 0.6 },
    { x: box.x + box.width * 0.7, y: box.y + box.height * 0.6 },
  ];
  for (const p of points) {
    const hit = await page.evaluate(
      ({ px, py, id }) => {
        const el = document.elementFromPoint(px, py);
        return (
          !el?.closest("text") && el?.closest("[data-ghost]")?.getAttribute("data-ghost") === id
        );
      },
      { px: p.x, py: p.y, id },
    );
    if (hit) return p;
  }
  throw new Error(`no body hit on ghost ${id}`);
}

async function outsideGhostRelease(page: Page, press: { x: number; y: number }) {
  const box = (await ghost(page, "system-b").locator("rect.card").boundingBox())!;
  const scope = (await page
    .locator(".scope-boundary:not(.parent-scope-boundary) rect")
    .boundingBox())!;
  const canvas = (await page.getByLabel("Drawing canvas").boundingBox())!;
  const nudge = 14;
  const candidates = [
    box.x + box.width <= scope.x ? { x: press.x - nudge, y: press.y } : null,
    box.x >= scope.x + scope.width ? { x: press.x + nudge, y: press.y } : null,
    box.y + box.height <= scope.y ? { x: press.x, y: press.y - nudge } : null,
    box.y >= scope.y + scope.height ? { x: press.x, y: press.y + nudge } : null,
  ];
  const release = candidates.find(
    (point) =>
      point &&
      point.x > canvas.x &&
      point.y > canvas.y &&
      point.x < canvas.x + canvas.width &&
      point.y < canvas.y + canvas.height,
  );
  if (!release) throw Error("System B ghost needs an exterior point inside the canvas");
  return release;
}

/** archie-58/77 convention: the hosted fixture injects its own Worker wrapper
 * as an inline head script (after init scripts), so this composes with it.
 * Commands are recorded on the outgoing side; replies on the way back in. */
async function installWire(page: Page) {
  await page.addInitScript(() => {
    type RequestMessage = {
      readonly id: number;
      readonly command: { readonly kind: string; readonly intent?: Record<string, unknown> };
    };
    type ReplyMessage = {
      readonly id: number;
      readonly view: {
        readonly session: string;
        readonly revision: number;
        readonly model: unknown;
      };
    };
    const wire = {
      commands: [] as Array<{ id: number; kind: string; intent?: Record<string, unknown> }>,
      views: [] as ReplyMessage[],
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
          return nativePost(message as unknown as Worker["postMessage"]);
        }) as unknown as Worker["postMessage"];
        this.addEventListener("message", (event: MessageEvent) => {
          const reply = event.data as ReplyMessage | undefined;
          if (reply && typeof reply.id === "number" && reply.view) wire.views.push(reply);
        });
      }
    };
  });
}

// Annotated against the SHARED Window declaration (archie-58's readonly
// __archieWire) — an unannotated return lets page.evaluate's generic resolve
// to a second, mutable Wire and trips TS2719 (#88).
function readWire(page: Page): Promise<NonNullable<Window["__archieWire"]> | null> {
  return page.evaluate(() => window.__archieWire ?? null);
}

async function readRevision(page: Page): Promise<number> {
  const wire = await readWire(page);
  return wire?.views.at(-1)?.view.revision ?? -1;
}

/** The most recent moveElement intent for one element, polled until the
 * release writes it AND the stored model carries the move (archie-77's
 * lastMoveSettled: both snapshots are taken BEFORE the drag). */
async function lastMoveSettled(
  page: Page,
  elementId: string,
  commandsBefore: number,
  revisionBefore: number,
): Promise<Record<string, unknown> | null> {
  await expect
    .poll(async () => (await readWire(page))!.commands.length > commandsBefore, {
      message: `releasing the drag writes a command for ${elementId}`,
    })
    .toBe(true);
  await expect
    .poll(async () => (await readRevision(page)) > revisionBefore, {
      message: `the stored model carries the move for ${elementId}`,
    })
    .toBe(true);
  const wire = await readWire(page);
  for (let i = wire!.commands.length - 1; i >= 0; i--) {
    const command = wire!.commands[i];
    if (command.kind !== "edit") continue;
    const intent = command.intent as Record<string, unknown> | undefined;
    if (intent?.type === "moveElement" && intent.elementId === elementId) return intent;
  }
  return null;
}

async function arrowsD(page: Page): Promise<Array<{ id: string | null; d: string | null }>> {
  return page.locator("g[data-arrow]").evaluateAll((els) =>
    els.map((el) => ({
      id: el.getAttribute("data-arrow"),
      d: el.querySelector("path")?.getAttribute("d") ?? null,
    })),
  );
}

test.describe("Arrows follow parent shapes", () => {
  test.beforeEach(async ({ page }) => {
    await installWire(page);
    await page.goto("/");
    await expect(heading(page, "System context")).toBeVisible();
    await openContainers(page);
  });

  test("dragging a parent shape updates connected arrow endpoints during preview and after release", async ({
    page,
  }) => {
    // Ground truth: arrow-4 anchors Application C on the System B ghost.
    const before = await arrowsD(page);
    const arrow4Before = before.find((a) => a.id === "arrow-4");
    expect(arrow4Before?.d, "arrow-4 renders on the scoped view").toBeTruthy();

    const commandsBefore = (await readWire(page))!.commands.length;
    const revisionBefore = await readRevision(page);

    const press = await ghostBodyHit(page, "system-b");
    // Choose a point that remains clear of the child boundary so preview and
    // committed layout share the same position; #89 checks crossing below.
    const release = await outsideGhostRelease(page, press);
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(release.x, release.y, { steps: 8 });

    // Mid-drag: the connected arrow re-anchors against the preview position
    // (the projectedModel fix) — it must NOT stay frozen at the authored d.
    const mid = await arrowsD(page);
    const arrow4Mid = mid.find((a) => a.id === "arrow-4");
    expect(arrow4Mid?.d, "arrow-4 follows the ghost mid-drag").not.toBe(arrow4Before?.d);

    await page.mouse.up();
    const intent = await lastMoveSettled(page, "system-b", commandsBefore, revisionBefore);
    expect(intent, "the release commits a moveElement for system-b").toBeTruthy();
    expect(intent!.diagramId, "the commit lands on the PARENT view").toBe("context");

    // After release: arrow-4 stays anchored on the moved ghost.
    const after = await arrowsD(page);
    const arrow4After = after.find((a) => a.id === "arrow-4");
    expect(arrow4After?.d, "arrow-4 keeps the moved anchor after the commit").toBe(arrow4Mid?.d);
    // No error notice: the gesture committed cleanly.
    await expect(page.locator('p[role="alert"]')).toHaveCount(0);
  });

  test("moving an inherited shape carries its manually placed child label in one edit", async ({
    page,
  }) => {
    const labelPoint = () =>
      page
        .locator('[data-arrow-label="arrow-4"] tspan')
        .first()
        .evaluate((node) => ({
          x: Number(node.getAttribute("x")),
          y: Number(node.getAttribute("y")),
        }));
    const routePoint = async () => {
      const d = (await arrow(page, "arrow-4").locator("path").first().getAttribute("d"))!;
      const [x1, y1, x2, y2] = d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
      return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    };
    const beforeLabel = await labelPoint();
    const beforeRoute = await routePoint();
    const commandsBefore = (await readWire(page))!.commands.length;
    const revisionBefore = await readRevision(page);
    const press = await ghostBodyHit(page, "system-b");
    const release = await outsideGhostRelease(page, press);
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(release.x, release.y, { steps: 8 });

    const heldRoute = await routePoint();
    const heldLabel = await labelPoint();
    expect(heldRoute).not.toEqual(beforeRoute);
    expect(heldLabel.x - beforeLabel.x).toBeCloseTo(heldRoute.x - beforeRoute.x, 4);
    expect(heldLabel.y - beforeLabel.y).toBeCloseTo(heldRoute.y - beforeRoute.y, 4);

    await page.mouse.up();
    const intent = await lastMoveSettled(page, "system-b", commandsBefore, revisionBefore);
    expect(intent?.diagramId).toBe("context");
    expect(await readRevision(page)).toBe(revisionBefore + 1);
    await expect.poll(labelPoint).toEqual(heldLabel);
    await expect.poll(routePoint).toEqual(heldRoute);

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Undo Move / }).click();
    await expect.poll(labelPoint).toEqual(beforeLabel);
    await expect.poll(routePoint).toEqual(beforeRoute);
  });

  test("the arrow stays on the painted ghost across a child boundary", async ({ page }) => {
    const target = ghost(page, "system-b").locator("rect.card");
    const edge = arrow(page, "arrow-4").locator("path").first();
    const press = await ghostBodyHit(page, "system-b");
    const old = (await target.boundingBox())!;
    const startCentre = { x: old.x + old.width / 2, y: old.y + old.height / 2 };
    const screen = await page.locator("svg.drawing").evaluate((element) => {
      const point = new DOMPoint(650, 220).matrixTransform(
        (element as SVGSVGElement).getScreenCTM()!,
      );
      return { x: point.x, y: point.y };
    });
    const inside = { x: screen.x + press.x - startCentre.x, y: screen.y + press.y - startCentre.y };
    const outside = await outsideGhostRelease(page, press);
    const scope = (await page
      .locator(".scope-boundary:not(.parent-scope-boundary) rect")
      .boundingBox())!;
    expect(screen.x).toBeGreaterThan(scope.x);
    expect(screen.x).toBeLessThan(scope.x + scope.width);
    expect(screen.y).toBeGreaterThan(scope.y);
    expect(screen.y).toBeLessThan(scope.y + scope.height);
    const commandsBefore = (await readWire(page))!.commands.length;
    const revisionBefore = await readRevision(page);
    async function touchesPaintedGhost() {
      const bounds = (await target.boundingBox())!;
      const end = await edge.evaluate((element) => {
        const path = element as SVGPathElement;
        const local = path.getPointAtLength(path.getTotalLength());
        const point = new DOMPoint(local.x, local.y).matrixTransform(path.getScreenCTM()!);
        return { x: point.x, y: point.y };
      });
      const x = end.x,
        y = end.y;
      const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
      const right = bounds.x + bounds.width,
        bottom = bounds.y + bounds.height;
      const withinX = clamp(x, bounds.x, right),
        withinY = clamp(y, bounds.y, bottom);
      return Math.min(
        Math.hypot(x - bounds.x, y - withinY),
        Math.hypot(x - right, y - withinY),
        Math.hypot(x - withinX, y - bounds.y),
        Math.hypot(x - withinX, y - bottom),
      );
    }

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    for (const [label, next] of [
      ["outside", outside],
      ["inside", inside],
      ["outside again", outside],
      ["inside before release", inside],
    ] as const) {
      await page.mouse.move(next.x, next.y, { steps: 5 });
      if (label.startsWith("inside")) {
        await expect
          .poll(async () => {
            const box = (await target.boundingBox())!;
            return (
              Math.abs(box.x + box.width / 2 - screen.x) +
              Math.abs(box.y + box.height / 2 - screen.y)
            );
          })
          .toBeLessThanOrEqual(2);
      }
      await expect
        .poll(touchesPaintedGhost, { message: label, timeout: 1200 })
        .toBeLessThanOrEqual(2);
      expect((await readWire(page))!.commands.length).toBe(commandsBefore);
    }
    await page.mouse.up();
    const intent = await lastMoveSettled(page, "system-b", commandsBefore, revisionBefore);
    expect(intent).toMatchObject({ diagramId: "context", position: { x: 650, y: 220 } });
    // After commit, the ghost is again rendered clear of the boundary. The
    // relationship remains attached in this committed, projected position.
    await expect
      .poll(async () => {
        const box = (await target.boundingBox())!;
        return Math.hypot(box.x + box.width / 2 - screen.x, box.y + box.height / 2 - screen.y);
      })
      .toBeGreaterThan(20);
    await expect.poll(touchesPaintedGhost).toBeLessThanOrEqual(2);
  });

  test("the authored move survives the collapse with the arrows intact", async ({ page }) => {
    const commandsBefore = (await readWire(page))!.commands.length;
    const revisionBefore = await readRevision(page);

    const press = await ghostBodyHit(page, "system-b");
    const release = await outsideGhostRelease(page, press);
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await page.mouse.move(release.x, release.y, { steps: 8 });
    await page.mouse.up();
    const intent = await lastMoveSettled(page, "system-b", commandsBefore, revisionBefore);
    expect(intent, "the release commits a moveElement for system-b").toBeTruthy();

    // Collapse: the moved shape sits at the committed position. The commit may
    // still be in flight when the crumb click lands, so the placement is
    // polled (archie-77 convention).
    await crumb(page).getByRole("button", { name: "System Context", exact: true }).click();
    await expect(heading(page, "System context")).toBeVisible();
    await expect
      .poll(
        async () => {
          const wire = await readWire(page);
          const view = wire?.views.at(-1)?.view as
            | {
                model?: {
                  diagrams?: Array<{
                    id: string;
                    placements?: Array<{ element: string; x: number; y: number }>;
                  }>;
                };
              }
            | undefined;
          const context = view?.model?.diagrams?.find((d) => d.id === "context");
          const placement = context?.placements?.find((p) => p.element === "system-b");
          return (
            placement !== undefined &&
            Math.abs(
              placement.x - Number(intent!.position ? (intent!.position as { x: number }).x : 0),
            ) <= 1 &&
            Math.abs(
              placement.y - Number(intent!.position ? (intent!.position as { y: number }).y : 0),
            ) <= 1
          );
        },
        { message: "the authored move survived the collapse", timeout: 5000 },
      )
      .toBe(true);

    // The arrows are intact on the context view: arrow-1 (the summary) still
    // renders, and no alert surfaced.
    await expect(arrow(page, "arrow-1")).toBeVisible();
    await expect(page.locator('p[role="alert"]')).toHaveCount(0);
  });
});
