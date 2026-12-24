import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Temporary probe for archie #78: while drilled down, moving a parent-context
// shape must carry its connected arrows with it. The release must land INSIDE
// the viewport (endDrag cancels silently outside it — the first probe run
// released at press+(120,60) = x 1225 against a viewport right edge of 1160
// and committed nothing), and the commit is polled like archie-77's pin.

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const ghost = (page: Page, id: string): Locator => page.locator(`[data-ghost="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });

async function openContainers(page: Page) {
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
}

// archie-11 convention: press a painted body point inside the ghost's rect.card
// box — elementFromPoint must resolve to a shape inside [data-ghost]. The name
// <text> is inert for move, so the raw centre never arms.
async function ghostBodyHit(page: Page, id: string) {
  const g = ghost(page, id);
  await expect(g).toBeVisible();
  const box = await g.locator("rect.card").boundingBox();
  if (!box) throw new Error(`no rect.card on ghost ${id}`);
  const points = [
    { x: box.x + box.width / 2, y: box.y + box.height * 0.75 },
    { x: box.x + box.width * 0.3, y: box.y + box.height * 0.75 },
    { x: box.x + box.width * 0.7, y: box.y + box.height * 0.75 },
    { x: box.x + box.width / 2, y: box.y + box.height * 0.6 },
    { x: box.x + box.width * 0.3, y: box.y + box.height * 0.6 },
    { x: box.x + box.width * 0.7, y: box.y + box.height * 0.6 },
  ];
  for (const p of points) {
    const hit = await page.evaluate(
      ({ px, py }) => {
        const el = document.elementFromPoint(px, py);
        return !!el?.closest("[data-ghost]");
      },
      { px: p.x, py: p.y },
    );
    if (hit) return p;
  }
  throw new Error(`no body hit on ghost ${id}`);
}

// archie-58/77 convention: the hosted fixture injects its own Worker wrapper as
// an inline head script (after init scripts), so this composes with it. Commands
// are recorded on the outgoing side; replies on the way back in.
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

// The most recent moveElement intent for one element, polled until the release
// writes it AND the stored model carries the move (archie-77 convention: both
// snapshots are taken BEFORE the drag).
async function lastMove(page: Page, elementId: string): Promise<Record<string, unknown> | null> {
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

test("diagnose arrow endpoint updates during a parent shape drag", async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  await openContainers(page);

  const before = await arrowsD(page);
  console.log("PROBE arrows before", JSON.stringify(before));
  const commandsBefore = (await readWire(page))!.commands.length;
  const revisionBefore = await readRevision(page);

  const press = await ghostBodyHit(page, "system-b");
  // Inside the viewport: the release must land within .viewport or endDrag
  // cancels silently. Release LEFT of the press so it stays inside.
  const release = { x: press.x - 120, y: press.y + 60 };
  console.log("PROBE press", JSON.stringify(press), "release", JSON.stringify(release));
  await page.mouse.move(press.x, press.y);
  await page.mouse.down();
  await page.mouse.move(release.x, release.y, { steps: 8 });
  const mid = await arrowsD(page);
  console.log("PROBE mid", JSON.stringify(mid));
  await page.mouse.up();

  // Poll the commit like archie-77's lastMoveSettled.
  await expect
    .poll(async () => (await readWire(page))!.commands.length > commandsBefore, {
      message: "releasing the ghost drag writes a command",
    })
    .toBe(true);
  await expect
    .poll(async () => (await readRevision(page)) > revisionBefore, {
      message: "the stored model carries the move",
    })
    .toBe(true);
  const intent = await lastMove(page, "system-b");
  console.log("PROBE moveElement intent", JSON.stringify(intent));

  const after = await arrowsD(page);
  console.log("PROBE arrows after", JSON.stringify(after));
  const alerts = await page.locator('p[role="alert"]').allTextContents();
  console.log("PROBE alerts after release", JSON.stringify(alerts));

  // Collapse: the authored move must survive.
  await page
    .locator('nav[aria-label="Breadcrumb"]')
    .getByRole("button", { name: "System context" })
    .click();
  await expect(heading(page, "System context")).toBeVisible();
  const sb = await card(page, "system-b").locator("rect.card").boundingBox();
  console.log("PROBE system-b after collapse", JSON.stringify(sb));
});
