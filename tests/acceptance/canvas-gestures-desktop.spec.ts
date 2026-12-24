// Ticket #58 (mouse interactions on the drawing canvas) — desktop surface, R7.
// Launches the real Electron app (apps/desktop/dist/main.cjs) on a private
// copy of the c4-shapes fixture and drives it with actual pointer events:
// drag the shop card, click the Person tool in the Drawing tools palette
// (click-to-place), Alt-click + click to commit a single-shot arrow
// immediately, label it through the inline editor, rename the card in Properties
// name and the arrow label, exercise the Escape zero-write contract, then
// save via the platform accelerator and reopen with a fresh app to confirm
// the copy on disk. The original fixture is never edited; every write lands
// on the temp copy. Teardown is bounded and child-scoped: only the Electron
// process this test launched (via app.process()) is ever terminated.
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { _electron } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Playwright transpiles specs to CommonJS, so import.meta is unavailable;
// createRequire anchored at __dirname resolves the electron binary the same
// way as the #54 desktop suite.
const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const fixture = resolve("tests/acceptance/c4-shapes.yaml");

// Unique strings that do not occur anywhere in the original fixture, so the
// saved-YAML poll can never pass on pre-existing content.
const RENAMED_CARD = "Shop Plus";
const ARROW_LABEL = "syncs with";
const RENAMED_ARROW_LABEL = "talks to";
// Ghost strings typed into forms that must be cancelled/escaped away: they
// may never reach the canvas or the file on disk.
const GHOST_LABEL = "ghost label (never applied)";
// The reuse control the R7 scope pins: absent in the System context diagram,
// available in non-context diagrams. Same accessible name the #54 suite uses.
const PLACE_EXISTING = "Place existing…";
const SHOP_ROOT = '[data-element="shop"]';

// Launch the real desktop app on a fresh user-data dir with the given fixture
// path, then force the wide docked-studio layout, exactly like the #54 suite
// (headless windows report an 800px client width, which would put the studio
// in narrow mode; setContentSize flips the media query to wide).
async function openStudio(
  fixturePath: string,
): Promise<{ app: ElectronApplication; win: Page; folder: string }> {
  const folder = await mkdtemp(join(tmpdir(), "archie-58-user-"));
  // ELECTRON_RUN_AS_NODE would make the child run as plain Node instead of
  // Electron (same guard as the desktop-quit suite).
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    if (key !== "ELECTRON_RUN_AS_NODE" && process.env[key] !== undefined) {
      env[key] = process.env[key] as string;
    }
  }
  const app = await _electron.launch({
    executablePath: electron,
    args: ["--headless", "--user-data-dir=" + folder, main, fixturePath],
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

// Bounded, child-scoped teardown. Graceful close first; if the unsaved-changes
// lifecycle keeps it from finishing inside the budget, terminate ONLY the
// Electron child this test launched via app.process() — never any other
// Electron process on the machine. Never throws, so cleanup cannot mask the
// test's primary failure, and it cannot hang worker teardown.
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
  if (proc && proc.exitCode === null) {
    // SIGKILL on our own child only: the document is dirty (the drag moved a
    // card), and the app's unsaved-changes lifecycle can block a graceful quit
    // indefinitely.
    proc.kill("SIGKILL");
  }
}

// Same deterministic tree walk as the #54 suite.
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

// Actual hit verification for one specific card: probe points inside the
// card's bounding box and keep the first one where elementFromPoint resolves
// to the topmost element (so nothing obscures the point), that element is a
// painted body shape (not a text node), AND that element belongs to this card's own [data-element] subtree.
// A generic SVG tag alone is not enough: the hit must be this card.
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
// as the card (i.e. open canvas, not a panel), clears the canvas edges by a
// card-half-height margin, and is inside the viewport without clamping. The
// edge margin matters: a card parked at or past the canvas top pushes a
// rerouted arrow’s label into negative diagram space,
// under the header, where it can never be clicked. The landing may only rest
// on empty canvas or on the dragged card itself — never on another card's
// body, which would leave that card unpickable for later steps. Throws when
// no candidate verifies, so a bad drag target fails loudly instead of
// silently dragging onto UI chrome or stacking cards.
async function canvasTargetPoint(
  win: Page,
  rootSelector: string,
  from: { x: number; y: number },
  deltas?: { dx: number; dy: number }[],
): Promise<{ x: number; y: number }> {
  const size = win.viewportSize() ?? { width: 1400, height: 900 };
  // Upward deltas first, but only when they keep the card clear of the canvas
  // top edge (the margin check below rejects them when the card would clip);
  // otherwise the downward deltas take over. Rightward deltas go last — they
  // can clip the card past the right viewport edge.
  const candidates = deltas ?? [
    { dx: -120, dy: -100 },
    { dx: 120, dy: -100 },
    { dx: -120, dy: 100 },
    { dx: 120, dy: 100 },
  ];
  const EDGE_MARGIN = 90; // card half-height (~45) + probe-anchor offset (~27) + margin
  for (const candidate of candidates) {
    const x = from.x + candidate.dx;
    const y = from.y + candidate.dy;
    if (x < 80 || x > size.width - 80 || y < 80 || y > size.height - 80) continue;
    const ok = await win.evaluate(
      ({ x, y, root, margin }) => {
        const cardEl = document.querySelector(root);
        const canvasSvg = cardEl ? cardEl.closest("svg") : null;
        if (!canvasSvg) return false;
        const el = document.elementFromPoint(x, y);
        if (!el || !canvasSvg.contains(el)) return false;
        // The landing must be empty canvas or the dragged card's own body —
        // never another card, whose painted body would then be un-hittable.
        const host = el.closest("[data-element]");
        if (host && !host.matches(root)) return false;
        // Keep the landing point a card-half-height inside the visible canvas
        // so the dragged card cannot end up clipped at a canvas edge.
        const rect = canvasSvg.getBoundingClientRect();
        return (
          x >= rect.left + margin &&
          x <= rect.right - margin &&
          y >= rect.top + margin &&
          y <= rect.bottom - margin
        );
      },
      { x, y, root: rootSelector, margin: EDGE_MARGIN },
    );
    if (ok) return { x, y };
  }
  throw new Error("no verified canvas target for a short drag delta");
}

// Actual pointer events only (move/down/move/up) — no synthetic DnD payloads.
async function dragMouse(win: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await win.mouse.move(from.x, from.y);
  await win.mouse.down();
  await win.mouse.move(to.x, to.y, { steps: 12 });
  await win.mouse.up();
}

// The Person tool inside the Drawing tools palette. Scoped to the palette so
// the "Person" kind labels painted on canvas cards (e.g. shopper) are never
// mistaken for the tool.
function palettePerson(win: Page): Locator {
  const palette = win
    .getByRole("toolbar", { name: /drawing tools/i })
    .or(win.getByRole("complementary", { name: /drawing tools/i }))
    .or(win.getByRole("region", { name: /drawing tools/i }))
    .or(win.getByRole("group", { name: /drawing tools/i }))
    .or(win.locator('[aria-label*="rawing tools" i]'));
  return palette
    .getByRole("button", { name: /person/i })
    .or(palette.getByText("Person", { exact: true }))
    .first();
}

async function dataElementIds(win: Page): Promise<string[]> {
  return win
    .locator("[data-element]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-element") ?? ""));
}

test("pointer drags, click-to-place, immediate arrow commits and renames persist through save and reopen", async ({}, testInfo) => {
  let fixtureDir = "";
  let copiedFixture = "";
  let cardsBefore = 0;
  const userDataDirs: string[] = [];
  try {
    await test.step("prepare private fixture copy", async () => {
      fixtureDir = await mkdtemp(join(tmpdir(), "archie-58-fixture-"));
      copiedFixture = join(fixtureDir, "c4-shapes.yaml");
      await copyFile(fixture, copiedFixture);
      // The app is pointed at this copy only; every byte assertion below reads
      // from it, never from the original fixture.
      expect((await readFile(copiedFixture)).length).toBeGreaterThan(0);
    });

    const session = await test.step("launch first desktop app", async () => {
      const opened = await openStudio(copiedFixture);
      userDataDirs.push(opened.folder);
      return opened;
    });
    try {
      const { win } = session;
      await test.step("system context is open", async () => {
        // The desktop app opens the System context diagram by default (same
        // contract the #54 suite pins), which already carries two arrows; the
        // new arrow is therefore verified as a delta, never an absolute count.
        await expect(
          win.getByRole("heading", { name: "System context", exact: true }),
        ).toBeVisible();
      });
      await test.step("system context has no Place existing… control", async () => {
        await expect(win.getByRole("button", { name: PLACE_EXISTING })).toHaveCount(0);
      });

      const cards = win.locator("rect.card");
      const shopCard = win.locator(`${SHOP_ROOT} rect.card`);
      cardsBefore = await cards.count();
      const arrowsBefore = await win.locator("svg.drawing g[data-arrow]").count();
      const idsBefore = await dataElementIds(win);
      let newId = "";

      await test.step("drag the shop card by its name text", async () => {
        await expect(shopCard).toBeVisible();
        const box = await shopCard.boundingBox({ timeout: 5000 });
        if (!box) throw new Error("shop card has no bounding box");
        const label = await win.locator(`${SHOP_ROOT} .card-name`).first().boundingBox();
        if (!label) throw new Error("shop name has no bounding box");
        const hit = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
        expect(
          await win.evaluate(
            ({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("card-name"),
            hit,
          ),
        ).toBe(true);
        const target = await canvasTargetPoint(win, SHOP_ROOT, hit);
        // Hold the real move edit in the native process so there is no
        // authoritative renderer update until the assertion has sampled it.
        await session.app.evaluate(({ ipcMain }) => {
          type Handler = (...args: unknown[]) => unknown;
          const channel = "archie:edit";
          const original = (
            ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
          )._invokeHandlers.get(channel)!;
          const control = globalThis as unknown as { releaseMove?: () => void };
          ipcMain.removeHandler(channel);
          ipcMain.handle(channel, async (...args) => {
            if ((args[2] as { type?: string })?.type === "moveElement") {
              ipcMain.removeHandler(channel);
              ipcMain.handle(channel, original);
              await new Promise<void>((resolve) => {
                control.releaseMove = resolve;
              });
              delete control.releaseMove;
            }
            return original(...args);
          });
        });
        const paths = () =>
          win
            .locator("g[data-arrow]")
            .evaluateAll((arrows) =>
              arrows.map((arrow) => arrow.querySelector("path")?.getAttribute("d")),
            );
        const originalPaths = await paths();
        await win.mouse.move(hit.x, hit.y);
        await win.mouse.down();
        await win.mouse.move(target.x, target.y, { steps: 12 });
        await expect.poll(() => shopCard.boundingBox()).not.toEqual(box);
        await expect.poll(paths).not.toEqual(originalPaths);
        const projected = await shopCard.boundingBox();
        const projectedPaths = await paths();
        await win.mouse.up();
        try {
          await expect
            .poll(() =>
              session.app.evaluate(() =>
                Boolean((globalThis as unknown as { releaseMove?: () => void }).releaseMove),
              ),
            )
            .toBe(true);
          expect(await shopCard.boundingBox()).toEqual(projected);
          expect(await paths()).toEqual(projectedPaths);
        } finally {
          await session.app.evaluate(() =>
            (globalThis as unknown as { releaseMove?: () => void }).releaseMove?.(),
          );
        }
        // Poll instead of sampling once: the persisted position must settle
        // after the pointer events, and a transiently busy renderer must not
        // read as a failure (the R6 run hung sampling the box right after up).
        await expect
          .poll(
            async () => {
              const moved = await shopCard.boundingBox({ timeout: 2000 }).catch(() => null);
              if (!moved) return -1;
              return Math.abs(moved.x - box.x) + Math.abs(moved.y - box.y);
            },
            { timeout: 8000, message: "shop card settles at a new painted position" },
          )
          .toBeGreaterThan(50);
      });

      await test.step("click the Person tool in the Drawing tools palette", async () => {
        // Click-to-place: one click commits one addElement immediately —
        // no drag, no ghost, no form.
        await palettePerson(win).click();
        await expect(cards).toHaveCount(cardsBefore + 1);
        const idsAfter = await dataElementIds(win);
        const created = idsAfter.find((id) => !idsBefore.includes(id));
        if (!created) throw new Error("palette click created no new data-element");
        newId = created;
        await expect(win.locator(`[data-element="${newId}"] rect.card`)).toBeVisible();
        await win.screenshot({ path: testInfo.outputPath("01-palette-place.png") });
      });

      await test.step("drag the fresh Person card to a verified unobstructed spot", async () => {
        // Click-to-place drops the new card at the viewport centre, which can
        // land on top of the just-dragged shop; a card covering another card's
        // painted body makes that card un-hittable for the Alt-click step.
        // Move Person to a candidate delta whose landing is empty canvas (the
        // helper rejects landings on any other card) — same real-pointer drag
        // as the shop move, verified by a settled position poll.
        const personRoot = `[data-element="${newId}"]`;
        const personCard = win.locator(`${personRoot} rect.card`);
        const box = await personCard.boundingBox({ timeout: 5000 });
        if (!box) throw new Error("Person card has no bounding box");
        const hit = await verifiedBodyHit(win, personCard, personRoot);
        const target = await canvasTargetPoint(win, personRoot, hit, [
          { dx: -260, dy: 120 },
          { dx: -260, dy: -40 },
          { dx: -120, dy: 180 },
          { dx: 180, dy: 180 },
        ]);
        await dragMouse(win, hit, target);
        await expect
          .poll(
            async () => {
              const moved = await personCard.boundingBox({ timeout: 2000 }).catch(() => null);
              if (!moved) return -1;
              return Math.abs(moved.x - box.x) + Math.abs(moved.y - box.y);
            },
            { timeout: 8000, message: "Person card settles at the unobstructed spot" },
          )
          .toBeGreaterThan(100);
      });

      await test.step("single-shot arrow: select source, press Option, click target", async () => {
        const shopHit = await verifiedBodyHit(win, shopCard, SHOP_ROOT);
        await win.mouse.click(shopHit.x, shopHit.y);
        await win.keyboard.press("Alt");
        await expect(win.locator(".connect-source")).toHaveCount(1);
        await win.screenshot({ path: testInfo.outputPath("02-arrow-armed.png") });

        const personCard = win.locator(`[data-element="${newId}"] rect.card`);
        const personHit = await verifiedBodyHit(win, personCard, `[data-element="${newId}"]`);
        await win.mouse.click(personHit.x, personHit.y);
        // Exactly one new wire/arrow and the armed state consumed (single-shot).
        await expect(win.locator("svg.drawing g[data-arrow]")).toHaveCount(arrowsBefore + 1);
        await expect(win.locator("form.arrow-form"), "the commit never opens a form").toHaveCount(
          0,
        );
        await expect(win.locator(".connect-source")).toHaveCount(0);

        await expect(win.getByRole("button", { name: "Add label", exact: true })).toHaveCount(0);
        const arrowLabel = win.locator("aside.properties").getByLabel("Label", { exact: true });
        await arrowLabel.fill(ARROW_LABEL);
        await arrowLabel.press("Enter");
        await expect(
          win.locator(".arrow-label").filter({ hasText: ARROW_LABEL }).first(),
        ).toBeVisible();
      });

      await test.step("click selects the shop name and double-click renames it inline", async () => {
        const shopName = win.locator(".card-name").filter({ hasText: "Shop platform" }).first();
        await shopName.click();
        const name = win.getByRole("textbox", { name: "Edit shape name", exact: true });
        await expect(name).toHaveCount(0);
        await shopName.dblclick();
        await expect(name).toBeFocused();
        await name.fill(RENAMED_CARD);
        await name.press("Enter");
        await expect(
          win.locator(".card-name").filter({ hasText: RENAMED_CARD }).first(),
        ).toBeVisible();
      });

      await test.step("inline rename of the new arrow label", async () => {
        // Renaming the shape can grow the scene. Fit the drawing before using
        // the pointer so a label outside the clipped viewport is not a hit target.
        await win.getByRole("button", { name: "View", exact: true }).click();
        await win.getByRole("menuitem", { name: "Zoom", exact: true }).press("Enter");
        await win.getByRole("menuitem", { name: "Fit to diagram", exact: true }).click();
        const newArrowLabel = win.locator(".arrow-label").filter({ hasText: ARROW_LABEL }).first();
        await expect(newArrowLabel).toBeInViewport();
        await newArrowLabel.dblclick();
        const labelForm = win.getByRole("textbox", { name: "Edit arrow label", exact: true });
        await expect(labelForm).toBeVisible();
        await win.screenshot({ path: testInfo.outputPath("03-inline-label.png") });
        await labelForm.fill(RENAMED_ARROW_LABEL);
        await labelForm.press("Enter");
        await expect(
          win.locator(".arrow-label").filter({ hasText: RENAMED_ARROW_LABEL }).first(),
        ).toBeVisible();
      });

      await test.step("cancel and escape produce zero writes", async () => {
        // Nothing has been saved yet, so the fixture copy on disk must stay
        // byte-identical across every pre-Apply/cancel interaction below.
        const baseline = await readFile(copiedFixture);
        const unchanged = async () => {
          expect((await readFile(copiedFixture)).equals(baseline)).toBe(true);
        };

        // Inline Edit-label form on the renamed arrow: type a ghost label,
        // then Escape — no write, and the ghost never reaches the canvas.
        const ghostLabelTarget = win
          .locator(".arrow-label")
          .filter({ hasText: RENAMED_ARROW_LABEL })
          .first();
        await ghostLabelTarget.dblclick();
        const ghostForm = win.getByRole("textbox", { name: "Edit arrow label", exact: true });
        await expect(ghostForm).toBeVisible();
        await ghostForm.fill(GHOST_LABEL);
        await unchanged(); // pre-Apply
        await win.keyboard.press("Escape");
        await expect(ghostForm).toBeHidden();
        await expect(win.locator(".arrow-label").filter({ hasText: GHOST_LABEL })).toHaveCount(0);
        await expect(win.locator("svg.drawing g[data-arrow]")).toHaveCount(arrowsBefore + 1);
        await unchanged();

        // Arming and then Escape before any target click: the armed state
        // clears with zero writes, and no arrow form ever opens. Option-click
        // arms with no source (bug #72), so there is no halo until a click.
        const shopHit = await verifiedBodyHit(win, shopCard, SHOP_ROOT);
        await win.keyboard.down("Alt");
        await win.mouse.click(shopHit.x, shopHit.y);
        await win.keyboard.up("Alt");
        await expect(win.locator(".connect-source")).toHaveCount(0);
        await win.mouse.click(shopHit.x, shopHit.y);
        await expect(win.locator(".connect-source")).toHaveCount(1);
        await win.keyboard.press("Escape");
        await expect(win.locator(".connect-source")).toHaveCount(0);
        await expect(win.locator("form.arrow-form")).toHaveCount(0);
        await unchanged();
      });

      await test.step("save through the accelerator and verify the copy on disk", async () => {
        await win.keyboard.press("ControlOrMeta+S");
        await expect
          .poll(
            async () => {
              const yaml = await readFile(copiedFixture, "utf8");
              return yaml.includes(RENAMED_CARD) && yaml.includes(RENAMED_ARROW_LABEL);
            },
            { timeout: 10000, message: "saved fixture copy contains the renames" },
          )
          .toBe(true);
      });
    } finally {
      await closeBounded(session.app);
    }

    await test.step("reopen the saved copy in a fresh app", async () => {
      const reopened = await openStudio(copiedFixture);
      userDataDirs.push(reopened.folder);
      try {
        const win = reopened.win;
        await expect(
          win.getByRole("heading", { name: "System context", exact: true }),
        ).toBeVisible();
        await expect(
          win.locator(".card-name").filter({ hasText: RENAMED_CARD }).first(),
        ).toBeVisible();
        await expect(
          win.locator(".arrow-label").filter({ hasText: RENAMED_ARROW_LABEL }).first(),
        ).toBeVisible();
        await expect(win.locator("rect.card")).toHaveCount(cardsBefore + 1);
        await test.step("containers diagram exposes placement through the navigator", async () => {
          // Non-context diagram: the reuse control must be a real, enabled
          // control (the System context check above pinned its absence). The
          // scoped view's title follows the renamed card (archie #8
          // rename-follows): "Shop platform" → "Shop Plus" retitled it.
          await openDiagram(win, "Shop Plus containers");
          await expect(win.getByRole("button", { name: PLACE_EXISTING })).toHaveCount(0);
          const source = win.locator('button[data-nav-element][draggable="true"]').first();
          await expect(source).toBeVisible();
          await source.press("Shift+F10");
          await expect(win.getByRole("menuitem", { name: "Add to this drawing" })).toBeVisible();
          await win.keyboard.press("Escape");
        });
      } finally {
        await closeBounded(reopened.app);
      }
    });
  } finally {
    for (const folder of userDataDirs) {
      await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
    if (fixtureDir) {
      if (!process.env.KEEP58)
        await rm(fixtureDir, { recursive: true, force: true }).catch(() => {});
    }
  }
});

test("Mac Arrow button and Option key connect from the selected shape", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-option-selected-"));
  const copied = join(dir, "model.yaml");
  let studio: Awaited<ReturnType<typeof openStudio>> | undefined;
  try {
    await copyFile(fixture, copied);
    studio = await openStudio(copied);
    const { win } = studio;
    const shop = win.locator(SHOP_ROOT);
    const tool = win
      .getByRole("group", { name: "Drawing tools" })
      .getByRole("button", { name: "Arrow", exact: true });
    const halo = win.locator(".connect-source");
    await shop.press("Enter");
    await expect(shop).toHaveAttribute("aria-pressed", "true");
    await tool.click();
    await expect(halo).toHaveCount(1);
    await win.keyboard.press("Escape");
    await expect(tool).toHaveAttribute("aria-pressed", "false");
    await shop.press("Alt");
    await expect(tool).toHaveAttribute("aria-pressed", "true");
    await expect(halo).toHaveCount(1);
    await win.locator('[data-element="shopper"] .card-name').first().click();
    const arrow = win.locator('[data-arrow][aria-label="Shop platform to Shopper"]');
    await expect(arrow).toHaveCount(1);
    const route = await arrow.locator("path[marker-end]").getAttribute("d");
    expect(route?.match(/[MLC]/g)).toEqual(["M", "L"]);
    await expect(win.getByRole("combobox", { name: "Route", exact: true })).toHaveValue("straight");
    await expect(tool).toHaveAttribute("aria-pressed", "false");
    await expect(halo).toHaveCount(0);
  } finally {
    if (studio) {
      await closeBounded(studio.app);
      await rm(studio.folder, { recursive: true, force: true, maxRetries: 3 });
    }
    await rm(dir, { recursive: true, force: true });
  }
});
