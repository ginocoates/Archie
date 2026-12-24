import { addNoteFromPalette, fillInlineNote, inlineNote } from "./support/inline-note";
import { expect, test, type Page } from "@playwright/test";
import { card, drawing, heading } from "./support/shared-facts";
import { drawingCanvas } from "./support/canvas-menu";
import {
  editSettled,
  holdWorkerEdit,
  installWire,
  readModelView,
  wireBaseline,
} from "./support/model-wire";

const diagramId = "containers-system-b";
const group = "Group A";
const note = "External interface under review";
const members = ["application-b", "data-store-b"];

async function visitContainers(page: Page) {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  await card(page, "system-b").dblclick();
  await expect(heading(page, "System B containers")).toBeFocused();
}

function annotationGroup(page: Page) {
  return page.getByRole("button", { name: group, exact: true });
}

async function readDiagram(page: Page, id = diagramId) {
  return (await readModelView(page)).model?.diagrams.find((diagram) => diagram.id === id);
}

async function editMenu(page: Page, action: string) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function addGroup(page: Page) {
  await card(page, members[0]).press("Enter");
  await card(page, members[1]).press("Shift+Enter");
  await editMenu(page, "Group Selection…");
  const dialog = page.getByRole("dialog", { name: "Group selection" });
  await dialog.getByLabel("Label").fill(group);
  await dialog.getByRole("button", { name: "Group", exact: true }).click();
  await expect(annotationGroup(page)).toBeVisible();
}

async function pointOnCanvas(page: Page, x: number, y: number) {
  return page.locator("svg.drawing").evaluate(
    (node, { x, y }) => {
      const p = new DOMPoint(x, y).matrixTransform((node as SVGSVGElement).getScreenCTM()!);
      return { x: p.x, y: p.y };
    },
    { x, y },
  );
}

async function visibleNotePoint(page: Page) {
  return drawingCanvas(page).evaluate((canvas) => {
    const bounds = canvas.getBoundingClientRect();
    const x = bounds.left + canvas.clientLeft + canvas.clientWidth / 2;
    const y = bounds.top + canvas.clientTop + canvas.clientHeight / 2;
    const svg = canvas.querySelector("svg.drawing") as SVGSVGElement;
    const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: Math.round(p.x), y: Math.round(p.y) };
  });
}

async function addNote(page: Page, text: string, at?: { x: number; y: number }) {
  if (at) {
    await drawingCanvas(page).evaluate((canvas, point) => {
      const bounds = canvas.getBoundingClientRect();
      const svg = canvas.querySelector("svg.drawing") as SVGSVGElement;
      const screen = new DOMPoint(point.x, point.y).matrixTransform(svg.getScreenCTM()!);
      canvas.dispatchEvent(
        new WheelEvent("wheel", {
          deltaX: screen.x - (bounds.left + canvas.clientLeft + canvas.clientWidth / 2),
          deltaY: screen.y - (bounds.top + canvas.clientTop + canvas.clientHeight / 2),
          bubbles: true,
          cancelable: true,
        }),
      );
    }, at);
    await expect.poll(() => visibleNotePoint(page)).toEqual(at);
  }
  await addNoteFromPalette(page, text);
}

test("group, add a note, move the group once at 150%, and ungroup without changing model facts", async ({
  page,
}) => {
  await visitContainers(page);
  const original = (await readDiagram(page))!;
  const originalOther = await readDiagram(page, "components-application-a");
  await addGroup(page);
  await expect
    .poll(async () => (await readDiagram(page))?.visualGroups?.[0].members)
    .toEqual(members);
  await addNote(page, note, { x: 320, y: 40 });
  const renderedNote = page.locator("[data-diagram-note]");
  await expect(renderedNote).toBeVisible();
  await expect
    .poll(async () => (await readDiagram(page))?.notes?.[0])
    .toMatchObject({ x: 320, y: 40, text: note });
  const grip = annotationGroup(page).locator("rect");
  if (process.env.ARCHIE_25_SCREENSHOT) {
    await page.locator("svg.drawing").screenshot({ path: process.env.ARCHIE_25_SCREENSHOT });
  }
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Zoom", exact: true }).click();
  const zoom = page.getByRole("menuitem", { name: "Zoom In", exact: true });
  await zoom.click();
  await zoom.click();
  await page.keyboard.press("Escape");
  await grip.scrollIntoViewIfNeeded();
  async function drag() {
    const b = (await grip.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 30, { steps: 6 });
  }
  const baseline = await wireBaseline(page);
  await drag();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await wireBaseline(page)).toEqual(baseline);
  await drag();
  await page.mouse.up();
  await editSettled(
    page,
    baseline,
    (intent) => intent.type === "moveVisualGroup" && intent.delta.x === 40 && intent.delta.y === 20,
  );
  const moved = (await readDiagram(page))!;
  expect(moved.placements.map(({ element, x, y }) => [element, x, y])).toEqual([
    ["application-a", 260, 310],
    ["application-b", 260, 190],
    ["data-store-b", 500, 190],
  ]);
  expect(moved.relationships).toEqual(original.relationships);
  expect(moved.scope).toEqual(original.scope);
  expect(await readDiagram(page, "components-application-a")).toEqual(originalOther);
  await annotationGroup(page).press("Shift+F10");
  await page.getByRole("menuitem", { name: "Ungroup", exact: true }).click();
  await expect(annotationGroup(page)).toHaveCount(0);
  const after = (await readDiagram(page))!;
  expect(after).toEqual({ ...moved, visualGroups: undefined });
  await editMenu(page, "Undo Ungroup Group A");
  await expect(annotationGroup(page)).toBeVisible();
});

test("one keyboard activation adds the note and Escape discards only the draft", async ({
  page,
}) => {
  await visitContainers(page);
  const expected = await visibleNotePoint(page);
  const baseline = await wireBaseline(page);
  await page.getByRole("button", { name: "Sticky note", exact: true }).press("Enter");
  await expect(inlineNote(page)).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Add note" })).toHaveCount(0);
  await editSettled(page, baseline, (intent) => intent.type === "addDiagramNote");
  await inlineNote(page).fill("Draft text");
  const beforeEscape = await wireBaseline(page);
  await inlineNote(page).press("Escape");
  await expect(inlineNote(page)).toHaveCount(0);
  expect(await wireBaseline(page)).toEqual(beforeEscape);
  expect((await readDiagram(page))?.notes?.[0]).toMatchObject({ ...expected, text: "Note" });
  await editMenu(page, "Undo Add note");
  await expect(page.locator("[data-diagram-note]")).toHaveCount(0);
});

test("the palette cannot add a duplicate while the first note is saving", async ({ page }) => {
  await holdWorkerEdit(page, "addDiagramNote");
  await visitContainers(page);
  const palette = page.getByRole("button", { name: "Sticky note", exact: true });
  const baseline = await wireBaseline(page);
  await palette.click();
  await expect(palette).toBeDisabled();
  await expect(inlineNote(page)).toHaveCount(0);
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await editSettled(page, baseline, (intent) => intent.type === "addDiagramNote");
  await expect(inlineNote(page)).toBeFocused();
  expect((await readDiagram(page))?.notes).toHaveLength(1);
});

test("a sticky note behind a card does not steal its hit target", async ({ page }) => {
  await visitContainers(page);
  await addNote(page, note, { x: 179, y: 123 });
  const overlay = page.locator("[data-diagram-note] .note-paper");
  await expect(overlay).toBeVisible();
  const body = await card(page, "application-b").locator("rect.card").boundingBox();
  const paper = await overlay.boundingBox();
  const x = Math.max(body!.x, paper!.x) + 6;
  const y = Math.max(body!.y, paper!.y) + 7;
  expect(x).toBeLessThan(Math.min(body!.x + body!.width, paper!.x + paper!.width));
  expect(y).toBeLessThan(Math.min(body!.y + body!.height, paper!.y + paper!.height));
  await page.mouse.click(x, y);
  await expect(card(page, "application-b")).toHaveAttribute("aria-pressed", "true");
});

test("the captured header follows the pointer when dragged out of a packed overlap", async ({
  page,
}) => {
  await visitContainers(page);
  await drawing(page, "Overlapping groups");
  const moving = page.locator("[data-group-header=moving-group] rect");
  const fixed = page.locator("[data-group-header=fixed-group] rect");
  const baseline = await wireBaseline(page);
  const start = (await moving.boundingBox())!;
  const fixedStart = (await fixed.boundingBox())!;
  expect(start.y).toBeLessThan(fixedStart.y);
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 175, y + 6, { steps: 7 });
  await expect.poll(async () => Math.round((await moving.boundingBox())!.x - start.x)).toBe(175);
  expect(Math.abs((await moving.boundingBox())!.y - start.y - 6)).toBeLessThanOrEqual(1);
  expect((await fixed.boundingBox())!.y).toBe(fixedStart.y);
  await page.mouse.up();
  await editSettled(page, baseline, (intent) => intent.type === "moveVisualGroup");
  const placed = (await readDiagram(page, "overlapping-groups"))!.placements;
  expect(placed.map(({ element, x, y }) => [element, x, y])).toEqual([
    ["system-b", 310, 230],
    ["system-c", 630, 230],
    ["other-a", 485, 236],
    ["other-b", 805, 251],
  ]);
});

test("existing notes can be edited inline with double-click or F2", async ({ page }) => {
  await visitContainers(page);
  await addNote(page, note, { x: 320, y: -65 });
  const sticky = page.getByRole("button", { name: "Sticky note: " + note });
  await sticky.locator("text").dblclick();
  await expect(inlineNote(page)).toBeFocused();
  await inlineNote(page).fill("Check the interface");
  await inlineNote(page).press("End");
  await inlineNote(page).press("Shift+Enter");
  await inlineNote(page).pressSequentially("Confirm retry limits");
  if (process.env.ARCHIE_INLINE_NOTE_SCREENSHOT) {
    await page.screenshot({ path: process.env.ARCHIE_INLINE_NOTE_SCREENSHOT });
  }
  await inlineNote(page).press("Enter");
  await expect
    .poll(async () => (await readDiagram(page))?.notes?.[0]?.text)
    .toBe("Check the interface\nConfirm retry limits");
  await page.locator("[data-diagram-note]").press("F2");
  await expect(inlineNote(page)).toBeFocused();
  await inlineNote(page).fill("Edited again");
  await inlineNote(page).press("Tab");
  await expect.poll(async () => (await readDiagram(page))?.notes?.[0]?.text).toBe("Edited again");
  await editMenu(page, "Undo Edit sticky note");
  await expect
    .poll(async () => (await readDiagram(page))?.notes?.[0]?.text)
    .toBe("Check the interface\nConfirm retry limits");
});

for (const [id, title] of [
  ["sequence-notes", "Sequence notes"],
  ["numbered-notes", "Numbered notes"],
]) {
  test("the sticky note palette works from the keyboard on " + title, async ({ page }) => {
    await visitContainers(page);
    await drawing(page, title);
    await page.getByRole("button", { name: "Sticky note", exact: true }).press("Enter");
    await fillInlineNote(page, note);
    await expect(page.locator("[data-diagram-note]")).toContainText("External interface");
    expect((await readDiagram(page, id))?.notes?.[0].text).toBe(note);
    expect((await readDiagram(page, id))?.steps).toEqual([]);
    expect((await readDiagram(page))?.notes).toBeUndefined();
  });
}

test("a sticky note drags from its text and edits in Properties on blur", async ({ page }) => {
  await visitContainers(page);
  await addNote(page, note, { x: 320, y: -65 });
  const sticky = page.getByRole("button", { name: "Sticky note: " + note });
  await sticky.scrollIntoViewIfNeeded();
  await expect(sticky).toBeVisible();
  const before = await wireBaseline(page);
  const start = await pointOnCanvas(page, 345, -43);
  const end = await pointOnCanvas(page, 470, 7);
  async function dragFromText() {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 6 });
  }
  await dragFromText();
  expect(await wireBaseline(page)).toEqual(before);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await wireBaseline(page)).toEqual(before);
  await dragFromText();
  await page.mouse.up();
  await editSettled(
    page,
    before,
    (intent) =>
      intent.type === "moveDiagramNote" && intent.position.x === 445 && intent.position.y === -15,
  );
  await expect(sticky).toHaveAttribute("aria-pressed", "true");
  const properties = page.locator("aside.properties:visible");
  const field = properties.getByRole("textbox", { name: "Note", exact: true });
  const moved = await wireBaseline(page);
  await field.fill("Checked with engineering");
  await field.press("Tab");
  await editSettled(
    page,
    moved,
    (intent) => intent.type === "editDiagramNote" && intent.text === "Checked with engineering",
  );
  await expect(
    page.getByRole("button", { name: "Sticky note: Checked with engineering" }),
  ).toBeVisible();
  expect((await readDiagram(page))?.notes?.[0]).toMatchObject({
    x: 445,
    y: -15,
    text: "Checked with engineering",
  });
  await editMenu(page, "Undo Edit sticky note");
  await expect(sticky).toBeVisible();
});

test("folded notes format immediately, keep text, and Undo their last style change", async ({
  page,
}) => {
  await visitContainers(page);
  const content = "Review payment retries before release.";
  await addNote(page, content, { x: 320, y: -65 });
  const sticky = page.getByRole("button", { name: "Sticky note: " + content });
  await sticky.press("Enter");
  const form = page.getByRole("group", { name: "Note formatting" });
  const face = sticky.locator(".note-paper");
  await expect(sticky.locator(".note-fold")).toHaveCount(1);
  const originalPath = await face.getAttribute("d");
  const originalFill = await face.evaluate((element) => getComputedStyle(element).fill);
  await form.getByLabel("Text alignment").selectOption("right");
  await expect(sticky.locator("text")).toHaveAttribute("text-anchor", "end");
  await form.getByRole("textbox", { name: "Hex colour" }).fill("#25364b");
  await form.getByRole("textbox", { name: "Hex colour" }).press("Tab");
  await expect(face).toHaveAttribute("fill", "#25364b");
  await expect(sticky.locator("text")).toHaveCSS("fill", "rgb(255, 255, 255)");
  await form.getByRole("button", { name: "Icon: No icon" }).click();
  await form.getByRole("searchbox", { name: "Search icons" }).fill("database");
  await form.getByRole("button", { name: "Database", exact: true }).click();
  await expect(sticky.locator('[data-depiction-icon="database"]')).toBeVisible();
  await expect(face).not.toHaveAttribute("d", originalPath!);
  expect((await readDiagram(page))?.notes?.[0]).toMatchObject({
    text: content,
    alignment: "right",
    fill: "#25364b",
    icon: "database",
  });
  const colourControls = form.getByRole("group", { name: "Fill colour" });
  await colourControls.scrollIntoViewIfNeeded();
  await expect(colourControls.getByRole("button", { name: "Slate #667789" })).toBeInViewport();
  if (process.env.ARCHIE_NOTE_FORMAT_SCREENSHOT) {
    await page.screenshot({ path: process.env.ARCHIE_NOTE_FORMAT_SCREENSHOT });
  }
  await editMenu(page, "Undo Format sticky note");
  await expect(sticky.locator("[data-depiction-icon]")).toHaveCount(0);
  await expect(sticky.locator("text")).toHaveAttribute("text-anchor", "end");
  await expect(face).toHaveAttribute("fill", "#25364b");
  await form.getByRole("button", { name: "Reset note colour" }).click();
  await expect(face).toHaveCSS("fill", originalFill);
});

test("formatting a note waits for the text edit triggered by blur", async ({ page }) => {
  await holdWorkerEdit(page, "editDiagramNote");
  await visitContainers(page);
  await page.getByRole("button", { name: "Sticky note", exact: true }).click();
  await inlineNote(page).press("Escape");
  await page.getByRole("button", { name: "Sticky note: Note" }).press("Enter");
  const properties = page.locator("aside.properties:visible");
  const baseline = await wireBaseline(page);
  await properties.getByRole("textbox", { name: "Note", exact: true }).fill("Updated note");
  await properties.getByRole("button", { name: "Teal #258780" }).click();
  await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
  await expect(properties.getByRole("button", { name: "Teal #258780" })).toBeDisabled();
  expect(await wireBaseline(page)).toMatchObject({ revision: baseline.revision });
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await editSettled(page, baseline, (intent) => intent.type === "formatDiagramNote");
  expect((await readDiagram(page))?.notes?.[0]).toMatchObject({
    text: "Updated note",
    fill: "#258780",
  });
});

test("default note ink has readable contrast and follows the active theme", async ({ page }) => {
  await visitContainers(page);
  const workspace = page.locator(".workspace");
  async function pickTheme(name: string, id: string) {
    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("menuitem", { name: "Theme", exact: true }).press("Enter");
    await page.getByRole("menuitemradio", { name, exact: true }).press("Enter");
    await expect(workspace).toHaveAttribute("data-theme", id);
    await page.keyboard.press("Escape");
  }

  await pickTheme("Charcoal & Amber", "charcoal-amber");
  const content = "Desktop works offline. Models transfer as editable YAML copies.";
  await addNote(page, content, { x: 320, y: -65 });
  const sticky = page.getByRole("button", { name: "Sticky note: " + content });
  await expect(sticky).toBeInViewport();
  async function paints() {
    return sticky.evaluate((element) => {
      const background = getComputedStyle(element.querySelector(".note-paper")!).fill;
      const foreground = getComputedStyle(element.querySelector("tspan")!).fill;
      const luma = (rgb: string) =>
        rgb
          .match(/\d+/g)!
          .slice(0, 3)
          .reduce((value, raw, i) => {
            const c = Number(raw) / 255;
            const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            return value + linear * [0.2126, 0.7152, 0.0722][i];
          }, 0);
      const a = luma(background),
        b = luma(foreground);
      return { background, foreground, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
    });
  }

  const dark = await paints();
  expect(dark.ratio).toBeGreaterThanOrEqual(4.5);
  if (process.env.ARCHIE_NOTE_CONTRAST_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_NOTE_CONTRAST_SCREENSHOT });
  await pickTheme("Slate & Blue", "slate-blue");
  const light = await paints();
  expect(light.ratio).toBeGreaterThanOrEqual(4.5);
  expect(light.background).not.toBe(dark.background);

  await sticky.press("Enter");
  const input = page.getByRole("textbox", { name: "Hex colour" });
  await input.fill("#fff3b0");
  await input.press("Tab");
  await expect.poll(async () => (await paints()).background).toBe("rgb(255, 243, 176)");
  await pickTheme("Charcoal & Amber", "charcoal-amber");
  expect((await paints()).background).toBe("rgb(255, 243, 176)");
  expect((await paints()).ratio).toBeGreaterThanOrEqual(4.5);
});

test("the compact inspector shows a selected sticky note and then the blank diagram", async ({
  page,
}) => {
  await visitContainers(page);
  await addNote(page, note, { x: 320, y: -65 });
  await page.setViewportSize({ width: 700, height: 850 });
  const compact = page.getByRole("complementary", { name: "Properties", exact: true });
  await page.getByRole("button", { name: "Sticky note: " + note }).press("Enter");
  await expect(compact.getByRole("textbox", { name: "Note", exact: true })).toHaveValue(note);
  if (process.env.ARCHIE_194_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_194_SCREENSHOT });

  await drawingCanvas(page).click({ position: { x: 6, y: 6 } });
  const form = compact.getByRole("form", { name: "Diagram properties", exact: true });
  await expect(form.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
    "System B containers",
  );
  await expect(compact.getByRole("textbox", { name: "Note", exact: true })).toHaveCount(0);
});

test("a note’s own context menu deletes only that note and Undo restores it", async ({ page }) => {
  await visitContainers(page);
  await addNote(page, "Keep this note", { x: 320, y: -65 });
  await addNote(page, "Delete this note", { x: 650, y: -65 });
  const subject = page.getByRole("button", { name: "Sticky note: Delete this note", exact: true });
  const before = (await readDiagram(page))!;
  const baseline = await wireBaseline(page);
  await subject.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Sticky note", exact: true });
  const remove = menu.getByRole("menuitem", { name: "Delete", exact: true });
  await expect(remove).toBeFocused();
  await remove.click();
  await editSettled(page, baseline, (intent) => intent.type === "deleteDiagramNote");
  await expect(subject).toHaveCount(0);
  expect(await readDiagram(page)).toEqual({
    ...before,
    notes: before.notes!.filter((entry) => entry.text !== "Delete this note"),
  });
  await editMenu(page, "Undo Delete sticky note");
  await expect(subject).toBeVisible();
  expect(await readDiagram(page)).toEqual(before);
});
