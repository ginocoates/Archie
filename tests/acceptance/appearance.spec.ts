import { expect, test, type Page } from "@playwright/test";
import { card, drawing, heading } from "./support/shared-facts";
import {
  editSettled,
  holdWorkerEdit,
  installWire,
  readModelView,
  wireBaseline,
} from "./support/model-wire";

const workspace = (page: Page) => page.locator(".workspace");
const app = (page: Page) => card(page, "application-b").locator(".card").first();
const edge = (page: Page, id: string) => page.locator(`[data-arrow="${id}"] path[marker-end]`);
const context = "System context";
const viewA = "System B containers";
const viewB = "Application A components";
const orange = "#d16b32";
const slate = "Slate & Blue";
const paper = "Paper & Plum";

async function begin(page: Page) {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, context)).toBeVisible();
}
async function themeMenu(page: Page, theme: string) {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "View", exact: true }).click();
  const trigger = page.getByRole("menuitem", { name: "Theme", exact: true });
  if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.press("Enter");
  return page.getByRole("menuitemradio", { name: theme, exact: true });
}
async function changeTheme(page: Page, theme: string, id: string) {
  await (await themeMenu(page, theme)).press("Enter");
  await expect(workspace(page)).toHaveAttribute("data-theme", id);
  await page.keyboard.press("Escape");
}
async function openShapeAppearance(page: Page, target: string) {
  await card(page, target).locator(".card-name").first().click();
  const appearance = page.locator(".properties .shape-appearance:visible");
  await expect(appearance.getByRole("heading", { name: "Appearance", exact: true })).toBeVisible();
  await expect(appearance.locator("summary, .appearance-preview")).toHaveCount(0);
  return appearance.getByRole("group", { name: "Shape appearance", exact: true });
}

async function hex(page: Page, target: string, kind: "shape" | "arrow", colour: string) {
  if (kind === "shape") {
    const appearance = await openShapeAppearance(page, target);
    const field = appearance.getByLabel("Hex colour");
    await field.fill(colour);
    await field.press("Enter");
    return;
  }
  const dialog = await openArrowAppearance(page, target);
  const field = dialog.getByLabel("Hex colour");
  await field.fill(colour);
  await field.press("Tab");
}
async function openArrowAppearance(page: Page, target: string) {
  const item = page.locator(`[data-arrow="${target}"]`);
  await item.press("Enter");
  return page.getByRole("group", { name: "Arrow appearance", exact: true });
}
async function goA(page: Page) {
  await card(page, "system-b").dblclick();
  await expect(heading(page, viewA)).toBeFocused();
}
async function switchDrawing(page: Page, title: string) {
  if (title === viewB) {
    await card(page, "application-a").dblclick();
    await expect(heading(page, viewB)).toBeVisible();
  } else if (title === viewA) {
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("button", { name: "Containers", exact: true })
      .click();
    await expect(heading(page, viewA)).toBeVisible();
  } else {
    await drawing(page, title);
    await expect(heading(page, title)).toBeVisible();
  }
}
test("a supplied theme updates defaults in two diagrams without changing authored positions or paths", async ({
  page,
}) => {
  await begin(page);
  await goA(page);
  const oldPath = await edge(page, "records").getAttribute("d");
  const oldFill = await app(page).evaluate((rect) => getComputedStyle(rect).fill);
  const oldX = await app(page).getAttribute("x");
  const oldPlacementModel = (await readModelView(page)).model!.diagrams;
  await switchDrawing(page, viewB);
  const oldOtherPath = await edge(page, "records").getAttribute("d");
  await changeTheme(page, slate, "slate-blue");
  await expect(heading(page, viewB)).toBeVisible();
  await expect(app(page)).not.toHaveCSS("fill", oldFill);
  await expect(edge(page, "records")).toHaveCSS("stroke", "rgb(29, 41, 58)");
  await expect(edge(page, "records")).toHaveCSS("stroke-dasharray", "8px, 4px");
  await expect(edge(page, "records")).toHaveAttribute("d", oldOtherPath!);
  await switchDrawing(page, viewA);
  await expect(app(page)).not.toHaveCSS("fill", oldFill);
  await expect(app(page)).toHaveAttribute("x", oldX!);
  await expect(edge(page, "records")).toHaveAttribute("d", oldPath!);
  await expect(edge(page, "records")).toHaveCSS("stroke-dasharray", "8px, 4px");
  expect((await readModelView(page)).model?.theme).toBe("archie-slate-blue-1");
  expect((await readModelView(page)).model?.diagrams).toEqual(oldPlacementModel);
  expect(
    await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].some(
        (font) => font.family === "ArchieJP" && font.status === "loaded",
      );
    }),
  ).toBe(true);
});

test("an orange card is local, arrow and arrowhead overrides survive a theme change, and reset follows the new theme", async ({
  page,
}) => {
  await begin(page);
  await goA(page);
  await hex(page, "application-b", "shape", orange);
  await expect(app(page)).toHaveCSS("fill", "rgb(209, 107, 50)");
  await switchDrawing(page, viewB);
  await expect(app(page)).not.toHaveCSS("fill", "rgb(209, 107, 50)");
  await switchDrawing(page, viewA);
  await hex(page, "request", "arrow", orange);
  await changeTheme(page, paper, "paper-plum");
  await expect(edge(page, "request")).toHaveCSS("stroke", "rgb(209, 107, 50)");
  const marker = (await edge(page, "request").getAttribute("marker-end"))!.slice(4, -1);
  await expect(page.locator(marker + " path")).toHaveCSS("fill", "rgb(209, 107, 50)");
  await expect(edge(page, "records")).toHaveCSS("stroke", "rgb(48, 38, 42)");
  await expect(edge(page, "records")).toHaveCSS("stroke-dasharray", "2px, 4px");
  await expect(app(page)).toHaveCSS("fill", "rgb(209, 107, 50)");
  if (process.env.ARCHIE_26_SCREENSHOT) {
    await expect(page.getByRole("menu", { name: "View", exact: true })).toBeHidden();
    await page.screenshot({ path: process.env.ARCHIE_26_SCREENSHOT });
  }
  const appearance = await openShapeAppearance(page, "application-b");
  await appearance.getByLabel("Use theme colour").click();
  await expect(app(page)).toHaveCSS("fill", "rgb(247, 241, 239)");
});

test("a selected icon and dashed border distinguish System C without changing its name", async ({
  page,
}) => {
  await begin(page);
  const system = card(page, "system-c");
  const appearance = await openShapeAppearance(page, "system-c");
  await appearance.getByRole("button", { name: "Icon: No icon", exact: true }).click();
  await appearance.getByRole("button", { name: "External link", exact: true }).click();
  await expect(system.locator('[data-depiction-icon="external-link"]')).toBeVisible();
  await appearance.getByRole("combobox", { name: "Border", exact: true }).selectOption("dashed");
  await expect(system.locator(".card").first()).toHaveCSS("stroke-dasharray", "8px, 5px");
  await expect(system.locator(".card-name")).toHaveText("System C");
});

test("the grouped icon picker searches, previews, saves and clears architecture icons", async ({
  page,
}) => {
  await begin(page);
  const appearance = await openShapeAppearance(page, "system-b");
  const trigger = appearance.getByRole("button", { name: /^Icon:/ });
  await trigger.press("Enter");
  const search = appearance.getByRole("searchbox", { name: "Search icons" });
  await expect(search).toBeFocused();
  await expect(
    appearance.getByRole("button", { name: "External link", exact: true }),
  ).toBeInViewport();
  const infra = appearance.getByRole("group", { name: "Cloud and infrastructure", exact: true });
  await expect(
    infra.getByRole("button", { name: "Server", exact: true }).locator("svg"),
  ).toBeVisible();
  await expect(
    appearance.getByRole("group", { name: "Development and workflow", exact: true }),
  ).toHaveCount(1);
  if (process.env.ARCHIE_181_SCREENSHOT) {
    await page.screenshot({ path: process.env.ARCHIE_181_SCREENSHOT });
  }

  const beforeSearch = await wireBaseline(page);
  await search.fill("non-existing option");
  await expect(appearance.getByText("No matching icons.")).toBeVisible();
  await search.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(await wireBaseline(page)).toEqual(beforeSearch);
  await trigger.press("Enter");
  await search.fill("RoUtEr");
  await expect(infra).toHaveCount(0);
  const router = appearance.getByRole("button", { name: "Router", exact: true });
  await expect(router.locator("svg")).toBeVisible();
  await router.press("Enter");
  await editSettled(page, beforeSearch, (intent) => intent.type === "setDepictionAppearance");
  const glyph = card(page, "system-b").locator('[data-depiction-icon="router"]');
  await expect(glyph.locator("svg")).toBeVisible();
  expect(await glyph.locator("path").count()).toBeGreaterThan(0);
  await expect(trigger).toHaveText("Icon: Router");

  await page.reload();
  await expect(heading(page, context)).toBeVisible();
  const reopened = await openShapeAppearance(page, "system-b");
  await expect(glyph).toBeVisible();
  await reopened.getByRole("button", { name: "Icon: Router", exact: true }).click();
  await expect(reopened.getByRole("button", { name: "Router", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await reopened.getByRole("button", { name: "No icon", exact: true }).click();
  await expect(glyph).toHaveCount(0);
  await expect(reopened.getByRole("button", { name: "Icon: No icon", exact: true })).toBeVisible();
});

test("Undo uses the original inherited theme, and the displayed legacy colour can be pinned explicitly", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("archie.editor.theme", "paper-plum"));
  await begin(page);
  await expect(workspace(page)).toHaveAttribute("data-theme", "paper-plum");
  await changeTheme(page, slate, "slate-blue");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Undo Change model theme", exact: true }).click();
  await expect(workspace(page)).toHaveAttribute("data-theme", "paper-plum");
  expect(await page.evaluate(() => localStorage.getItem("archie.editor.theme"))).toBe("slate-blue");
  await (await themeMenu(page, paper)).press("Enter");
  await expect
    .poll(async () => (await readModelView(page)).model?.theme)
    .toBe("archie-paper-plum-1");
});

test("a theme cannot interrupt a Properties edit while its blur commit is pending", async ({
  page,
}) => {
  await holdWorkerEdit(page, "editElement");
  await begin(page);
  await card(page, "system-b").press("Enter");
  const field = page.getByRole("textbox", { name: "Name", exact: true });
  const before = await field.inputValue();
  const after = "Updated System B";
  const baseline = await wireBaseline(page);
  await field.fill(after);
  await expect(field).toBeFocused();

  await field.press("Tab");
  await expect.poll(() => page.evaluate(() => !!window.archieReleaseHeldEdit)).toBe(true);
  await page.getByRole("button", { name: "View", exact: true }).click();
  const trigger = page.getByRole("menuitem", { name: "Theme", exact: true });
  if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.press("Enter");
  const option = page.getByRole("menuitemradio", { name: slate, exact: true });
  await expect(option).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "View", exact: true })).toBeFocused();
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await editSettled(page, baseline, (intent) => intent.type === "editElement");
  await expect(field).toHaveValue(after);
  await expect(card(page, "system-b").locator(".card-name").first()).toHaveText(after);
  await expect(page.getByRole("button", { name: "View", exact: true })).toBeFocused();

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect(field).toHaveValue(before);
});

test("sequence and deployment connections use the same model theme without changing the paths", async ({
  page,
}) => {
  await begin(page);
  await switchDrawing(page, "Appearance sequence");
  const step = page.locator("[data-step=seq-request] path[marker-end]");
  const seqPath = await step.getAttribute("d");
  await switchDrawing(page, "Appearance deployment");
  const depPath = await edge(page, "records").getAttribute("d");
  await changeTheme(page, slate, "slate-blue");
  await expect(edge(page, "records")).toHaveCSS("stroke-dasharray", "8px, 4px");
  await expect(edge(page, "records")).toHaveAttribute("d", depPath!);
  await switchDrawing(page, "Appearance sequence");
  await expect(step).toHaveCSS("stroke-dasharray", "8px, 4px");
  await expect(step).toHaveCSS("stroke", "rgb(29, 41, 58)");
  await expect(step).toHaveAttribute("d", seqPath!);
});

test("Escape closes View and restores trigger focus while a keyboard theme edit is pending", async ({
  page,
}) => {
  await holdWorkerEdit(page, "setModelTheme");
  await begin(page);
  const baseline = await wireBaseline(page);
  const item = await themeMenu(page, slate);
  await item.press("Enter");
  await expect(item).toBeDisabled();
  await expect(item).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "View", exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "View", exact: true })).toBeFocused();
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await editSettled(page, baseline, (intent) => intent.type === "setModelTheme");
  await expect(workspace(page)).toHaveAttribute("data-theme", "slate-blue");
});

test("a shape’s Appearance section does not consume Redo or write an unchanged value", async ({
  page,
}) => {
  await begin(page);
  await goA(page);
  await hex(page, "application-b", "shape", orange);
  await expect(app(page)).toHaveCSS("fill", "rgb(209, 107, 50)");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "Undo Change appearance of Application B", exact: true })
    .click();
  await expect(app(page)).not.toHaveCSS("fill", "rgb(209, 107, 50)");
  const baseline = await wireBaseline(page);
  const appearance = await openShapeAppearance(page, "application-b");
  await expect(appearance.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
  await expect(appearance.getByLabel("Use theme colour")).toBeChecked();
  const hexColour = appearance.getByLabel("Hex colour");
  await hexColour.fill("#135a89");
  await hexColour.press("Escape");
  await hexColour.press("Tab");
  expect(await wireBaseline(page)).toEqual(baseline);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: "Redo Change appearance of Application B", exact: true }),
  ).toBeEnabled();
});

test("shape colour presets and the native custom picker commit immediately", async ({ page }) => {
  const legacy = JSON.stringify([{ name: "Environment", colours: ["#00ff00"] }]);
  await page.addInitScript(
    (saved) => localStorage.setItem("archie.editor.swatches.v1", saved),
    legacy,
  );
  await begin(page);
  await card(page, "system-c").locator(".card-name").click({ button: "right" });
  await expect(
    page
      .getByRole("menu", { name: "Shape System C" })
      .getByRole("menuitem", { name: "Appearance…" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  const appearance = await openShapeAppearance(page, "system-c");
  const palette = appearance.getByRole("group", { name: "Fill colour", exact: true });
  const swatches = palette.getByRole("group", { name: "Colour presets", exact: true });
  await expect(swatches.getByRole("button")).toHaveCount(8);
  const positions = await swatches
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
  expect(new Set(positions).size).toBe(1);
  await expect(palette.getByText(/Swatch collections|Colour format|HSV/u)).toHaveCount(0);
  const blue = swatches.getByRole("button", { name: "Blue #397ab4" });
  await blue.press("Space");
  const box = card(page, "system-c").locator(".card").first();
  await expect(box).toHaveCSS("fill", "rgb(57, 122, 180)");
  await expect(blue).toHaveAttribute("aria-pressed", "true");
  await expect(appearance.getByLabel("Use theme colour")).not.toBeChecked();

  const custom = palette.getByLabel("Custom colour", { exact: true });
  await expect(custom).toHaveAttribute("type", "color");
  await expect(custom).toHaveValue("#397ab4");
  const baseline = await wireBaseline(page);
  await custom.evaluate((node) => {
    const picker = node as HTMLInputElement;
    picker.value = "#348731";
    picker.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(await wireBaseline(page)).toEqual(baseline);
  await custom.dispatchEvent("change");
  await editSettled(page, baseline, (intent) => intent.type === "setDepictionAppearance");
  await expect(box).toHaveCSS("fill", "rgb(52, 135, 49)");
  await expect(palette.getByLabel("Hex colour")).toHaveValue("#348731");
  await expect(blue).toHaveAttribute("aria-pressed", "false");
  await expect(appearance.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("archie.editor.swatches.v1"))).toBe(legacy);

  if (process.env.ARCHIE_178_SCREENSHOT) {
    await palette.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: process.env.ARCHIE_178_SCREENSHOT.replace(/\.png$/, "-shape.png"),
    });
  }
  const resize = page.getByRole("separator", { name: "Resize navigator and properties" });
  await resize.press("Home");
  await expect(resize).toHaveAttribute("aria-valuenow", "200");
  const narrowRows = await swatches.getByRole("button").evaluateAll((buttons) => {
    const counts = new Map<number, number>();
    for (const button of buttons) {
      const y = button.getBoundingClientRect().top;
      counts.set(y, (counts.get(y) ?? 0) + 1);
    }
    return [...counts.values()];
  });
  expect(narrowRows).toEqual([4, 4]);
  if (process.env.ARCHIE_178_SCREENSHOT) {
    await appearance.screenshot({
      path: process.env.ARCHIE_178_SCREENSHOT.replace(/\.png$/, "-narrow.png"),
    });
  }
  await page.reload();
  await expect(heading(page, context)).toBeVisible();
  const reopened = await openShapeAppearance(page, "system-c");
  await expect(reopened.getByLabel("Custom colour", { exact: true })).toHaveValue("#348731");
  await expect(box).toHaveCSS("fill", "rgb(52, 135, 49)");
});

test("arrow Appearance uses the same presets and custom picker, and saves each change immediately", async ({
  page,
}) => {
  await begin(page);
  await goA(page);
  const shapeAppearance = await openShapeAppearance(page, "application-b");
  const names = await shapeAppearance
    .getByRole("group", { name: "Colour presets", exact: true })
    .getByRole("button")
    .evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));
  const arrow = edge(page, "request");
  const original = await arrow.evaluate((path) => getComputedStyle(path).stroke);
  const dialog = await openArrowAppearance(page, "request");
  const theme = dialog.getByLabel("Use theme colour");
  await expect(theme).toBeChecked();
  expect((await theme.boundingBox())!.width).toBeLessThan(30);
  const palette = dialog.getByRole("group", { name: "Line colour", exact: true });
  const swatches = palette.getByRole("group", { name: "Colour presets", exact: true });
  expect(
    await swatches
      .getByRole("button")
      .evaluateAll((items) => items.map((item) => item.getAttribute("aria-label"))),
  ).toEqual(names);
  await expect(palette.getByText(/Swatch collections|Colour format|HSV/u)).toHaveCount(0);
  const blue = swatches.getByRole("button", { name: "Blue #397ab4" });
  await blue.click();
  await expect(theme).not.toBeChecked();
  await expect(blue).toHaveAttribute("aria-pressed", "true");
  await expect(arrow).toHaveCSS("stroke", "rgb(57, 122, 180)");

  const custom = palette.getByLabel("Custom colour", { exact: true });
  await expect(custom).toHaveValue("#397ab4");
  await custom.fill(orange);
  await expect(palette.getByLabel("Hex colour")).toHaveValue(orange);
  await expect(blue).toHaveAttribute("aria-pressed", "false");
  await dialog.getByLabel("Line style").selectOption("dotted");
  if (process.env.ARCHIE_178_SCREENSHOT) {
    await page.screenshot({ path: process.env.ARCHIE_178_SCREENSHOT });
  }
  await expect(page.getByRole("dialog", { name: /^Appearance:/ })).toHaveCount(0);
  await expect(arrow).toHaveCSS("stroke", "rgb(209, 107, 50)");
  await expect(arrow).toHaveCSS("stroke-dasharray", "2px, 4px");

  const reopened = await openArrowAppearance(page, "request");
  await expect(reopened.getByLabel("Custom colour", { exact: true })).toHaveValue(orange);
  await reopened.getByLabel("Use theme colour").check();
  await expect(arrow).toHaveCSS("stroke", original);
  await page.locator('[data-arrow="request"]').press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Appearance…", exact: true })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
});

test("style and font follow the model across diagrams; Undo changes them independently", async ({
  page,
}) => {
  await begin(page);
  const choose = async (section: string, option: string) => {
    await page.getByRole("button", { name: "View", exact: true }).click();
    if (section === "Style" || section === "Font Size")
      await page.getByRole("menuitem", { name: "Font", exact: true }).click();
    await page.getByRole("menuitem", { name: section, exact: true }).click();
    await page.getByRole("menuitemradio", { name: option, exact: true }).click();
    await page.keyboard.press("Escape");
  };
  const svg = page.locator("svg.drawing");
  await expect(svg).toHaveAttribute("data-drawing-style", "clean");
  await goA(page);
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Drawing style", exact: true }).click();
  await expect(page.getByRole("menuitemradio").first()).toHaveText("Inked");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await choose("Drawing style", "Inked");
  await expect(svg).toHaveAttribute("data-drawing-style", "hand-drawn");
  await expect(svg.locator('[data-ink-stroke="rim"]').first()).toHaveAttribute("d", /^M.*Q.*Z/u);
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font", exact: true }).click();
  await page.getByRole("menuitem", { name: "Style", exact: true }).click();
  await expect(page.getByRole("menuitemradio").first()).toHaveText("Script");
  await page.getByRole("menuitemradio", { name: "Script", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(svg.locator(".card-name").first()).toHaveCSS("font-family", /ArchieSketch/u);
  await page.getByRole("button", { name: "System Context", exact: true }).click();
  await expect(svg).toHaveAttribute("data-drawing-font", "draw");
  await expect(svg).toHaveAttribute("data-drawing-style", "hand-drawn");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect(svg).toHaveAttribute("data-drawing-font", "sans");
  await expect(svg).toHaveAttribute("data-drawing-style", "hand-drawn");
  await goA(page);
  await expect(svg).toHaveAttribute("data-drawing-font", "sans");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Redo / }).click();
  await expect(svg).toHaveAttribute("data-drawing-font", "draw");
  await expect
    .poll(async () => (await readModelView(page)).model?.presentation)
    .toEqual({
      style: "hand-drawn",
      font: "draw",
    });
});

test("the browser retains the selected theme after a real refresh", async ({ page }) => {
  await begin(page);
  await changeTheme(page, slate, "slate-blue");
  await page.reload();
  await expect(heading(page, context)).toBeVisible();
  await expect(workspace(page)).toHaveAttribute("data-theme", "slate-blue");
  await expect(await themeMenu(page, slate)).toHaveAttribute("aria-checked", "true");
});

test("Inked paints pressure contours without changing shape geometry, hit targets or the authored route", async ({
  page,
}) => {
  await begin(page);
  await goA(page);
  await changeTheme(page, slate, "slate-blue");
  const shape = app(page);
  const arrow = edge(page, "records");
  const svg = page.locator("svg.drawing");
  const path = await arrow.getAttribute("d");
  const solidEdge = edge(page, "request");
  const solidPath = await solidEdge.getAttribute("d");
  const rect = await shape.evaluate((element) =>
    ["x", "y", "width", "height", "rx"].map((attribute) => element.getAttribute(attribute)),
  );
  await expect(svg.locator("[data-ink-stroke]")).toHaveCount(0);
  await expect(arrow).toHaveCSS("stroke-dasharray", "8px, 4px");
  const markerPath = svg.locator("defs marker").first().locator("path");
  await expect(markerPath).not.toHaveAttribute("fill", "none");

  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Drawing style", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Inked", exact: true }).click();

  await expect(card(page, "application-b").locator('[data-ink-stroke="rim"]')).toHaveAttribute(
    "d",
    /^M.*Q.*Z/u,
  );
  await expect(page.locator('[data-arrow="request"] [data-ink-stroke="line"]')).toHaveAttribute(
    "d",
    /^M.*Q.*Z/u,
  );
  await expect(solidEdge).toHaveAttribute("d", solidPath!);
  expect(
    await shape.evaluate((element) =>
      ["x", "y", "width", "height", "rx"].map((attribute) => element.getAttribute(attribute)),
    ),
  ).toEqual(rect);
  await expect(shape).toHaveCSS("stroke-linejoin", "round");
  await expect(arrow).toHaveCSS("stroke-width", "3.1px");
  await expect(arrow).toHaveCSS("stroke-linecap", "round");
  await expect(arrow).toHaveCSS("stroke-linejoin", "round");
  await expect(arrow).toHaveCSS("stroke-dasharray", "7px, 7px");
  await expect(arrow).toHaveAttribute("d", path!);
  await expect(markerPath).toHaveAttribute("d", /^M.*Q.*Z/u);
  await expect(markerPath).toHaveAttribute("data-ink-stroke", "tip");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font", exact: true }).click();
  await page.getByRole("menuitem", { name: "Style", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Script", exact: true }).click();
  await page.keyboard.press("Escape");
  const cylinder = card(page, "data-store-b");
  await expect(cylinder.locator(".card-name")).toHaveCSS("font-family", /ArchieSketch/u);
  await page.evaluate(() => document.fonts.ready);
  // The thicker rim must leave clearance above handwritten text.
  const rim = (await cylinder.locator(".cylinder-seam").boundingBox())!;
  const label = (await cylinder.locator(".card-name").boundingBox())!;
  expect(label.y - (rim.y + rim.height)).toBeGreaterThan(2);
  if (process.env.ARCHIE_INKED_SHOT) {
    await svg.screenshot({ path: process.env.ARCHIE_INKED_SHOT });
  }
});

test("nested font controls support the keyboard and change every diagram without changing zoom", async ({
  page,
}) => {
  await begin(page);
  const drawing = page.locator("svg.drawing");
  const title = drawing.locator(".card-name").first();
  await expect(title).toHaveCSS("font-size", "16px");
  const zoomBefore = await drawing.evaluate((svg) => (svg as SVGSVGElement).getScreenCTM()?.a);
  await page.getByRole("button", { name: "View", exact: true }).click();
  const font = page.getByRole("menuitem", { name: "Font", exact: true });
  await font.press("ArrowRight");
  const size = page.getByRole("menuitem", { name: "Font Size", exact: true });
  await expect(size).toBeFocused();
  await size.press("ArrowRight");
  const sizes = page.getByRole("menu", { name: "Font Size", exact: true });
  await expect(sizes.getByRole("menuitemradio", { name: "16 px" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await sizes.getByRole("menuitemradio", { name: "20 px" }).press("Enter");
  await expect(title).toHaveCSS("font-size", "20px");
  expect(await drawing.evaluate((svg) => (svg as SVGSVGElement).getScreenCTM()?.a)).toBe(
    zoomBefore,
  );
  await sizes.getByRole("menuitemradio", { name: "20 px" }).press("ArrowLeft");
  await expect(size).toBeFocused();
  await expect(sizes).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Style", exact: true }).press("ArrowRight");
  await page.getByRole("menuitemradio", { name: "Serif", exact: true }).press("Enter");
  await expect(drawing).toHaveAttribute("data-drawing-font", "serif");
  await page.keyboard.press("Escape");
  await goA(page);
  await expect(title).toHaveCSS("font-size", "20px");
  await expect(drawing).toHaveAttribute("data-drawing-font", "serif");
  await expect
    .poll(async () => (await readModelView(page)).model?.presentation)
    .toEqual({
      fontSize: 20,
      font: "serif",
    });
});

test("large technology text wraps inside a narrow, resized container", async ({ page }) => {
  await begin(page);
  await goA(page);
  const container = card(page, "application-b");
  await container.locator(".card-name").first().click();
  const properties = page.locator(".properties");
  const technology = properties.getByRole("textbox", { name: "Technology", exact: true });
  await technology.fill("PostgreSQL with pgvector version 16");
  await technology.press("Tab");
  await expect
    .poll(
      async () =>
        (await readModelView(page)).model?.elements.find((item) => item.id === "application-b")
          ?.technology,
    )
    .toBe("PostgreSQL with pgvector version 16");
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font Size", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "20 px", exact: true }).click();
  await expect(container.locator(".card-tech").first()).toHaveCSS("font-size", "16.25px");
  expect(await container.locator(".card-tech").count()).toBeGreaterThan(1);
  expect(
    await container.evaluate((group) => {
      const box = group.querySelector<SVGRectElement>("rect.card")!.getBBox();
      return [...group.querySelectorAll<SVGTSpanElement>(".card-tech")].every((row) => {
        const b = row.getBBox();
        return (
          b.x >= box.x + 8 &&
          b.x + b.width <= box.x + box.width - 8 &&
          b.y >= box.y &&
          b.y + b.height <= box.y + box.height
        );
      });
    }),
  ).toBe(true);
});
