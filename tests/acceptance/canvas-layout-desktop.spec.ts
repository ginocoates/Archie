import { addNoteFromPalette } from "./support/inline-note";
import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, drawing, heading } from "./support/shared-facts";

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

test("desktop saves and reopens the exact resized depiction", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-22-desktop-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/canvas-layout.yaml"), file);
    const { application: first, page } = await launch(file, join(scratch, "first"));
    application = first;
    await expect(heading(page, "System context")).toBeVisible();
    await card(page, "system-b").dblclick();
    await expect(heading(page, "System B containers")).toBeVisible();
    await card(page, "application-b").press("Enter");
    const pane = page.locator(".properties");
    await pane.getByRole("spinbutton", { name: "Width", exact: true }).fill("180");
    await pane.getByRole("spinbutton", { name: "Height", exact: true }).fill("120");
    await pane.getByLabel("Height", { exact: true }).press("Tab");
    await expect(card(page, "application-b").locator(".card")).toHaveAttribute("width", "180");
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        const saved = decodeModel(await readFile(file));
        return saved.diagrams
          .find((d) => d.id === "containers-system-b")
          ?.placements.find((p) => p.element === "application-b")?.size;
      })
      .toEqual({ width: 180, height: 120 });
    await closeTestApp(first);
    application = undefined;

    const second = await launch(file, join(scratch, "second"));
    application = second.application;
    const reopened = second.page;
    await card(reopened, "system-b").dblclick();
    const face = card(reopened, "application-b").locator(".card");
    await expect(face).toHaveAttribute("width", "180");
    await expect(face).toHaveAttribute("height", "120");
    const label = reopened.getByText("Stores a record", { exact: true });
    const original = (await label.boundingBox())!;
    await reopened.getByRole("button", { name: "View", exact: true }).click();
    await reopened.getByRole("menuitem", { name: "Zoom", exact: true }).click();
    await reopened.getByRole("menuitemradio", { name: "125%", exact: true }).click();
    await reopened.keyboard.press("Escape");
    await expect
      .poll(async () => (await label.boundingBox())?.height ?? 0)
      .toBeGreaterThan(original.height * 1.2);
    await drawing(reopened, "Landscape B");
    await expect(card(reopened, "system-b")).toBeVisible();
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});

test("desktop middle drag pans from a shape without changing selection or the file", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-22-middle-pan-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/canvas-layout.yaml"), file);
    const bytes = await readFile(file);
    const { application: started, page } = await launch(file, join(scratch, "profile"));
    application = started;
    await expect(heading(page, "System context")).toBeVisible();
    await drawing(page, "Landscape A");
    const shape = card(page, "system-b");
    const canvas = page.getByLabel("Drawing canvas", { exact: true });
    const label = (await shape.locator(".card-name").boundingBox())!;
    const x = label.x + label.width / 2;
    const y = label.y + label.height / 2;
    const origin = await canvas.evaluate((viewport) => viewport.scrollLeft);

    await page.mouse.move(x, y);
    await page.mouse.down({ button: "middle" });
    await expect(canvas).toHaveAttribute("data-hand-pan", "active");
    await page.mouse.move(x - 120, y, { steps: 6 });
    await page.mouse.up({ button: "middle" });
    await expect(canvas).not.toHaveAttribute("data-hand-pan");
    await expect
      .poll(() => canvas.evaluate((viewport) => viewport.scrollLeft))
      .toBeGreaterThan(origin + 100);
    await expect(shape).toHaveAttribute("aria-pressed", "false");
    expect(await readFile(file)).toEqual(bytes);
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});

test("desktop can pan beyond the old canvas and save a note at negative coordinates", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-22-infinite-pan-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/canvas-layout.yaml"), file);
    const bytes = await readFile(file);
    const launched = await launch(file, join(scratch, "profile"));
    application = launched.application;
    const { page } = launched;
    await expect(heading(page, "System context")).toBeVisible();
    const canvas = page.getByLabel("Drawing canvas", { exact: true });
    const rect = (await canvas.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.wheel(-2200, -1800);
    await expect
      .poll(() =>
        canvas.locator("svg.drawing").evaluate((svg) => (svg as SVGSVGElement).viewBox.baseVal.x),
      )
      .toBeLessThan(-1000);
    expect(await readFile(file)).toEqual(bytes);

    await addNoteFromPalette(page, "New space");
    await expect(page.getByRole("button", { name: "Sticky note: New space" })).toBeVisible();
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => decodeModel(await readFile(file)).diagrams[0].notes?.[0]?.x)
      .toBeLessThan(-1000);
    await closeTestApp(application);
    application = undefined;

    const reopened = await launch(file, join(scratch, "reopened"));
    application = reopened.application;
    await expect(
      reopened.page.getByRole("button", { name: "Sticky note: New space" }),
    ).toBeVisible();
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});

test("a shape stays visible while dragged into the right side of a wide Mac canvas", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-22-wide-canvas-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/canvas-layout.yaml"), file);
    const { application: started, page } = await launch(file, join(scratch, "profile"));
    application = started;
    await expect(heading(page, "System context")).toBeVisible();
    const canvas = page.getByLabel("Drawing canvas", { exact: true });
    const face = card(page, "system-b").locator("rect.card").first();
    const bounds = (await canvas.boundingBox())!;
    const start = (await face.boundingBox())!;
    const x = bounds.x + bounds.width - 150;
    const y = bounds.y + bounds.height - 145;

    await page.mouse.move(start.x + 15, start.y + 14);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    const hit = () =>
      page.evaluate(
        ({ x, y }) =>
          document.elementFromPoint(x, y)?.closest("[data-element]")?.getAttribute("data-element"),
        { x, y },
      );
    await expect.poll(hit).toBe("system-b");
    await page.mouse.up();
    await expect.poll(hit).toBe("system-b");
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});

test("Mac refits on return and Command-wheel zooms the drawing", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-22-fit-"));
  const file = join(scratch, "model.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/canvas-layout.yaml"), file);
    const { application: started, page } = await launch(file, join(scratch, "profile"));
    application = started;
    await expect(heading(page, "System context")).toBeVisible();
    await started.evaluate(() => {
      const { BrowserWindow } = process.mainModule!.require("electron");
      BrowserWindow.getAllWindows()[0].setContentSize(1380, 900);
    });
    await drawing(page, "Landscape A");
    const canvas = page.getByLabel("Drawing canvas", { exact: true });
    const readZoom = () =>
      canvas.locator("svg.drawing").evaluate((node: SVGSVGElement) => node.getScreenCTM()!.a);
    const fitted = await readZoom();
    expect(fitted).toBeLessThan(1);
    await expect(card(page, "system-c")).toBeInViewport({ ratio: 1 });
    const { x, y, width, height } = (await canvas.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.keyboard.down("Meta");
    try {
      // Lower-delta wheel notches must work, not just Playwright's default
      // high-delta input. Both directions should respond on their first tick.
      await page.mouse.wheel(0, -16);
      await expect.poll(readZoom).toBeGreaterThan(fitted);
      await page.mouse.wheel(0, -48); // Step past the minimum manual zoom.
      await expect.poll(readZoom).toBeGreaterThan(0.5);
      const zoomed = await readZoom();
      await page.mouse.wheel(0, 16);
      await expect.poll(readZoom).toBeLessThan(zoomed);
    } finally {
      await page.keyboard.up("Meta");
    }
    await drawing(page, "System context");
    await drawing(page, "Landscape A");
    expect(await readZoom()).toBeCloseTo(fitted);
    await expect(card(page, "system-c")).toBeInViewport({ ratio: 1 });
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
