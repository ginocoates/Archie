import { openFileExport } from "./support/open-file-export";
import { _electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, heading } from "./support/shared-facts";

const electronPath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");

async function launch(file: string, profile: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => key !== "ELECTRON_RUN_AS_NODE" && value !== undefined,
    ),
  ) as Record<string, string>;
  const application = await _electron.launch({
    executablePath: electronPath,
    args: ["--headless", "--user-data-dir=" + profile, main, file],
    env,
    timeout: 30000,
  });
  const page = await application.firstWindow();
  await application.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1760, 900);
  });
  return { application, page };
}

async function closeTestApp(app: ElectronApplication) {
  const child = app.process();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      app.close(),
      new Promise<void>((done) => {
        timer = setTimeout(done, 5000);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (child?.exitCode === null) child.kill("SIGKILL");
  }
}

async function drillSystemB(page: Page) {
  const body = card(page, "system-b").locator("rect.card").first();
  await body.dblclick({ position: { x: 10, y: 12 }, timeout: 5000 });
  await expect(heading(page, "System B containers")).toBeVisible();
}

test("desktop preserves the edited curve and exact local label anchor after reopen", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-23-desktop-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/arrow-layout.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    await drillSystemB(page);
    await expect(heading(page, "System B containers")).toBeFocused();
    await page.locator('[data-arrow="sends"]').press("Enter");
    const pane = page.locator(".properties");
    await pane.getByRole("combobox", { name: "Route", exact: true }).selectOption("curved");
    const handle = page.getByRole("button", { name: "Move curve", exact: true });
    await expect(handle).toBeVisible();
    const curve = { x: 392.5, y: 148.5 };
    await handle.press("Shift+ArrowUp");
    const path = page.locator('[data-arrow="sends"] path[marker-end]');
    await expect(path).toHaveAttribute("d", /392\.5 148\.5 C/);
    const edited = (await path.getAttribute("d"))!;
    await pane.getByRole("spinbutton", { name: "Label X", exact: true }).fill("355");
    await pane.getByRole("spinbutton", { name: "Label Y", exact: true }).fill("65");
    await pane.getByRole("spinbutton", { name: "Label Y", exact: true }).press("Enter");
    await expect(pane.locator("form")).toHaveAttribute("aria-busy", "false");
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const saved = decodeModel(await readFile(file));
        return saved.diagrams.find((d) => d.id === "containers-system-b")?.arrowLayouts;
      })
      .toEqual([{ arrow: "sends", route: "curved", curve, label: { x: 355, y: 65 } }]);
    await closeTestApp(first);
    application = undefined;

    const second = await launch(file, join(scratch, "second"));
    application = second.application;
    const reopened = second.page;
    await drillSystemB(reopened);
    await expect(heading(reopened, "System B containers")).toBeFocused();
    const arrow = reopened.locator('[data-arrow="sends"]');
    await expect(arrow.locator("path[marker-end]")).toHaveAttribute("d", edited);
    await expect(reopened.locator('[data-arrow-label="sends"] .arrow-label')).toHaveText(
      "Sends a request",
    );
    await arrow.press("Enter");
    const restored = reopened.locator(".properties");
    await expect(restored.getByRole("combobox", { name: "Route", exact: true })).toHaveValue(
      "curved",
    );
    await expect(restored.getByRole("spinbutton", { name: "Label X", exact: true })).toHaveValue(
      "355",
    );
    await expect(restored.getByRole("spinbutton", { name: "Label Y", exact: true })).toHaveValue(
      "65",
    );
    const out = join(scratch, "curve.svg");
    await application.evaluate(({ dialog }, dest) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest });
    }, out);
    const exports = await openFileExport(reopened);
    await exports.getByRole("menuitem", { name: "Diagram…", exact: true }).click();
    const form = reopened.getByRole("dialog", { name: "Export diagram", exact: true });
    await form.getByRole("combobox", { name: "Format", exact: true }).selectOption("svg");
    await form.getByRole("button", { name: "Prepare export", exact: true }).click();
    await form.getByRole("button", { name: "Save export…", exact: true }).click({ timeout: 60000 });
    await expect(form).toBeHidden();
    const svg = await readFile(out, "utf8");
    expect(svg).toContain('d="' + edited + '"');
    expect(svg).not.toContain("arrow-curve");
    await restored.getByRole("combobox", { name: "Route", exact: true }).selectOption("angled");
    await expect(reopened.getByRole("button", { name: "Move elbow 1", exact: true })).toBeVisible();
    await expect(reopened.getByRole("button", { name: "Move elbow 2", exact: true })).toBeVisible();
    await expect(reopened.locator('[data-arrow="sends"] path[marker-end]')).toHaveAttribute(
      "d",
      /^M[^C]+$/,
    );
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});

test("desktop reopens an edited elbow and exports its exact path without editor handles", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-elbows-"));
  const file = join(dir, "model.yaml");
  let app: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/arrow-layout.yaml"), file);
    const first = await launch(file, join(dir, "first"));
    app = first.application;
    const page = first.page;
    await drillSystemB(page);
    await page.locator('[data-arrow="sends"]').press("Enter");
    const pane = page.locator(".properties");
    await pane.getByRole("combobox", { name: "Route", exact: true }).selectOption("angled");
    const handle = page.getByRole("button", { name: "Move elbow 2", exact: true });
    const visibleRoute = () => page.locator('[data-arrow="sends"] path[marker-end]');
    await expect(handle).toBeVisible();
    await expect(visibleRoute()).toHaveAttribute("d", "M253 145 L392.5 145 L392.5 200 L532 200");
    await handle.press("Shift+ArrowRight");
    await expect(visibleRoute()).toHaveAttribute(
      "d",
      "M253 145 L392.5 145 L392.5 172.5 L416.5 172.5 L416.5 200 L532 200",
    );
    await handle.press("Shift+ArrowDown");
    const edited = "M253 145 L392.5 145 L392.5 224 L416.5 224 L416.5 200 L532 200";
    await expect(visibleRoute()).toHaveAttribute("d", edited);
    const labelSpan = '[data-arrow-label="sends"] .arrow-label tspan';
    await expect(page.locator(labelSpan)).toHaveAttribute("x", "385");
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const model = decodeModel(await readFile(file));
        return model.diagrams.find((d) => d.id === "containers-system-b")?.arrowLayouts?.[0]?.bends
          ?.second?.x;
      })
      .toBeGreaterThan(410);
    await closeTestApp(app);
    app = undefined;

    const second = await launch(file, join(dir, "second"));
    app = second.application;
    await drillSystemB(second.page);
    await expect(second.page.locator('[data-arrow="sends"] path[marker-end]')).toHaveAttribute(
      "d",
      edited,
    );
    await expect(second.page.locator(labelSpan)).toHaveAttribute("x", "385");
    const out = join(dir, "view.svg");
    await app.evaluate(({ dialog }, dest) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest });
    }, out);
    const exports = await openFileExport(second.page);
    await exports.getByRole("menuitem", { name: "Diagram…", exact: true }).click();
    const form = second.page.getByRole("dialog", { name: "Export diagram", exact: true });
    await form.getByRole("combobox", { name: "Format", exact: true }).selectOption("svg");
    await form.getByRole("button", { name: "Prepare export", exact: true }).click();
    await form.getByRole("button", { name: "Save export…", exact: true }).click({ timeout: 60000 });
    await expect(form).toBeHidden();
    const svg = await readFile(out, "utf8");
    expect(svg).toContain('d="' + edited + '"');
    expect(svg).toMatch(/<tspan x="385"[^>]*>Sends a request<\/tspan>/);
    expect(svg).not.toContain("arrow-elbow");
  } finally {
    if (app) await closeTestApp(app);
    await rm(dir, { recursive: true, force: true });
  }
});

test("desktop persists independent endpoint placements and reopens the same attachment path", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-anchors-"));
  const file = join(dir, "model.yaml");
  const endpoint = (slot: "start" | "end") => `Move arrow ${slot} attachment`;
  const anchors = {
    start: { side: "top", offset: 0.5 },
    end: { side: "bottom", offset: 0.5 },
  };
  let app: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/arrow-layout.yaml"), file);
    const first = await launch(file, join(dir, "first"));
    app = first.application;
    const page = first.page;
    await drillSystemB(page);
    const link = page.locator('[data-arrow="sends"]');
    await link.press("Enter");
    const path = link.locator("path[marker-end]");
    const automatic = await path.getAttribute("d");
    const start = page.getByRole("button", { name: endpoint("start"), exact: true });
    const end = page.getByRole("button", { name: endpoint("end"), exact: true });
    await start.press("ArrowUp");
    await expect(start).toHaveAttribute("aria-description", /^top attachment/);
    await end.press("ArrowDown");
    await expect(end).toHaveAttribute("aria-description", /^bottom attachment/);
    const edited = await path.getAttribute("d");
    expect(edited).not.toBe(automatic);
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const model = decodeModel(await readFile(file));
        return model.diagrams.find((d) => d.id === "containers-system-b")?.arrowLayouts?.[0]
          ?.anchors;
      })
      .toEqual(anchors);
    await closeTestApp(app);
    app = undefined;

    const second = await launch(file, join(dir, "second"));
    app = second.application;
    await drillSystemB(second.page);
    const reopened = second.page.locator('[data-arrow="sends"]');
    await expect(reopened.locator("path[marker-end]")).toHaveAttribute("d", edited!);
    await reopened.press("Enter");
    await expect(
      second.page.getByRole("button", { name: endpoint("end"), exact: true }),
    ).toHaveAttribute("aria-description", /^bottom attachment/);
  } finally {
    if (app) await closeTestApp(app);
    await rm(dir, { recursive: true, force: true });
  }
});

test("desktop keeps Straight after moving the tip across its target and reopening", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-straight-anchor-"));
  const file = join(dir, "model.yaml");
  let app: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/arrow-layout.yaml"), file);
    const first = await launch(file, join(dir, "first"));
    app = first.application;
    const page = first.page;
    await drillSystemB(page);
    const link = page.locator('[data-arrow="sends"]');
    await link.press("Enter");
    await page.getByRole("combobox", { name: "Route", exact: true }).selectOption("straight");
    const path = link.locator("path[marker-end]");
    await expect(path).toHaveAttribute("d", /^M[^LC]+L[^LC]+$/);
    const prior = await path.getAttribute("d");
    const end = page.getByRole("button", { name: "Move arrow end attachment", exact: true });
    await end.press("ArrowRight");
    await expect(end).toHaveAttribute("aria-description", /^right attachment/);
    await expect(path).not.toHaveAttribute("d", prior!);
    await expect(path).toHaveAttribute("d", /^M[^LC]+L[^LC]+$/);
    const edited = await path.getAttribute("d");
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const model = decodeModel(await readFile(file));
        return model.diagrams.find((d) => d.id === "containers-system-b")?.arrowLayouts?.[0];
      })
      .toMatchObject({ route: "straight", anchors: { end: { side: "right", offset: 0.5 } } });
    await closeTestApp(app);
    app = undefined;

    const second = await launch(file, join(dir, "second"));
    app = second.application;
    await drillSystemB(second.page);
    await expect(second.page.locator('[data-arrow="sends"] path[marker-end]')).toHaveAttribute(
      "d",
      edited!,
    );
  } finally {
    if (app) await closeTestApp(app);
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

test("desktop docks either endpoint, follows a moved shape, and reopens and exports the route", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-dock-anchor-"));
  const file = join(dir, "model.yaml");
  let app: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/arrow-layout.yaml"), file);
    const first = await launch(file, join(dir, "first"));
    app = first.application;
    const page = first.page;
    await drillSystemB(page);
    const connector = page.locator('[data-arrow="sends"]');
    await connector.press("Enter");
    const path = connector.locator("path[marker-end]");
    await page.getByRole("combobox", { name: "Route", exact: true }).selectOption("straight");
    const straight = /^M[^LC]+L[^LC]+$/;
    await expect(path).toHaveAttribute("d", straight);
    const automatic = (await path.getAttribute("d"))!;
    const anchor = (slot: "start" | "end") =>
      page.getByRole("button", { name: `Move arrow ${slot} attachment`, exact: true });
    await anchor("start").press("ArrowLeft");
    await expect(anchor("start")).toHaveAttribute("aria-description", /^left attachment/);
    await anchor("end").press("ArrowRight");
    await expect(anchor("end")).toHaveAttribute("aria-description", /^right attachment/);
    await expect(path).not.toHaveAttribute("d", automatic);

    const source = card(page, "application-c").locator("rect.card");
    const target = card(page, "application-b").locator("rect.card");
    const centre = async (item: typeof target) => {
      const box = (await item.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    for (const [slot, shape] of [
      ["end", target],
      ["start", source],
    ] as const) {
      const handle = anchor(slot);
      await expect(handle).toHaveAttribute("aria-disabled", "false");
      const knob = handle.locator(".arrow-anchor-knob");
      await knob.scrollIntoViewIfNeeded();
      const from = await centre(knob);
      const to = await centre(shape);
      const hit = await page.evaluate(
        ({ x, y }) =>
          document
            .elementFromPoint(x, y)
            ?.closest("[data-arrow-anchor]")
            ?.getAttribute("data-arrow-anchor"),
        from,
      );
      expect(hit, "press hits the selected endpoint, not the overlying label or shape").toBe(slot);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 10 });
      await expect(page.locator("[data-dock-slot]")).toHaveAttribute("data-dock-slot", slot);
      await expect(path).toHaveAttribute("d", straight);
      const preview = (await path.getAttribute("d"))!;
      await page.mouse.up();
      await expect(anchor(slot)).toHaveAttribute("aria-description", /^Automatic attachment/);
      await expect(
        page.getByRole("status").filter({ hasText: `Arrow ${slot} attachment is automatic.` }),
      ).toHaveCount(1);
      await expect(path).toHaveAttribute("d", preview);
      await expect(page.locator("[data-dock-slot]")).toHaveCount(0);
      if (slot === "end")
        await expect(anchor("start")).toHaveAttribute("aria-description", /^left attachment/);
    }
    await expect(path).toHaveAttribute("d", automatic);

    const from = await centre(target);
    const belowSource = await centre(source);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(belowSource.x, belowSource.y + 250, { steps: 10 });
    await page.mouse.up();
    await expect(path).not.toHaveAttribute("d", automatic);
    await expect(path).toHaveAttribute("d", straight);
    const moved = (await path.getAttribute("d"))!;
    const coords = moved.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    expect(coords[2]).toBeCloseTo(coords[0], -1);
    expect(coords[3]).toBeGreaterThan(coords[1]);
    const targetY = Number(await target.getAttribute("y"));
    expect(coords[3]).toBeCloseTo(targetY);

    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    const readDrawing = async () =>
      decodeModel(await readFile(file)).diagrams.find(
        (diagram) => diagram.id === "containers-system-b",
      );
    await expect.poll(async () => (await readDrawing())?.arrowLayouts?.[0]?.route).toBe("straight");
    const saved = (await readDrawing())!;
    expect(saved.arrowLayouts?.[0]?.anchors).toBeUndefined();
    expect(
      saved.placements.find((placement) => placement.element === "application-b")?.y,
    ).toBeGreaterThan(350);
    await closeTestApp(app);
    app = undefined;

    const second = await launch(file, join(dir, "second"));
    app = second.application;
    await drillSystemB(second.page);
    await expect(second.page.locator('[data-arrow="sends"] path[marker-end]')).toHaveAttribute(
      "d",
      moved,
    );
    await expect(second.page.locator('[data-arrow-label="sends"]')).toHaveText("Sends a request");
    const out = join(dir, "docked.svg");
    await app.evaluate(({ dialog }, dest) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest });
    }, out);
    const exports = await openFileExport(second.page);
    await exports.getByRole("menuitem", { name: "Diagram…", exact: true }).click();
    const form = second.page.getByRole("dialog", { name: "Export diagram", exact: true });
    await form.getByRole("combobox", { name: "Format", exact: true }).selectOption("svg");
    await form.getByRole("button", { name: "Prepare export", exact: true }).click();
    await form.getByRole("button", { name: "Save export…", exact: true }).click();
    await expect(form).toBeHidden();
    const svg = await readFile(out, "utf8");
    expect(svg).toContain('d="' + moved + '"');
    expect(svg).toContain("Sends a request");
    expect(svg).not.toContain("arrow-dock-edge");
  } finally {
    if (app) await closeTestApp(app);
    await rm(dir, { recursive: true, force: true });
  }
});

test("desktop reload keeps an angled conversion straight until an elbow moves", async () => {
  const dir = await mkdtemp(join(tmpdir(), "archie-straight-elbows-"));
  const file = join(dir, "model.yaml");
  let app: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/arrow-layout.yaml"), file);
    const first = await launch(file, join(dir, "first"));
    app = first.application;
    await drillSystemB(first.page);
    const arrow = first.page.locator('[data-arrow="sends"]');
    await arrow.press("Enter");
    const route = first.page.getByRole("combobox", { name: "Route", exact: true });
    await route.selectOption("straight");
    const segment = arrow.locator("path[marker-end]");
    await expect(segment).toHaveAttribute("d", /^M[^LC]+L[^LC]+$/);
    const pathBefore = (await segment.getAttribute("d"))!;
    await route.selectOption("angled");
    await expect(
      first.page.getByRole("button", { name: "Move elbow 1", exact: true }),
    ).toBeVisible();
    await expect(segment).toHaveAttribute("d", pathBefore);
    await first.page.getByRole("button", { name: "File", exact: true }).click();
    await first.page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect.poll(async () => readFile(file, "utf8")).toContain("elbowBase: straight");
    await closeTestApp(app);
    app = undefined;

    const reopened = await launch(file, join(dir, "second"));
    app = reopened.application;
    await drillSystemB(reopened.page);
    const reopenedArrow = reopened.page.locator('[data-arrow="sends"]');
    const reopenedSegment = reopenedArrow.locator("path[marker-end]");
    await expect(reopenedSegment).toHaveAttribute("d", pathBefore);
    await reopenedArrow.press("Enter");
    const elbow = reopened.page.getByRole("button", { name: "Move elbow 2", exact: true });
    await elbow.press("Shift+ArrowDown");
    await expect(reopenedSegment).not.toHaveAttribute("d", pathBefore);
    await elbow.press("Home");
    await expect(reopenedSegment).toHaveAttribute("d", pathBefore);
  } finally {
    if (app) await closeTestApp(app);
    await rm(dir, { recursive: true, force: true });
  }
});
