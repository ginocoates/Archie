import { expect, test, type Page } from "@playwright/test";
import { openNavigatorCreateForm } from "./support/canvas-menu";
import { editSettled, installWire, readModelView, wireBaseline } from "./support/model-wire";

const navigator = (page: Page) => page.getByRole("complementary", { name: "Model navigator" });
const card = (page: Page, id: string) => page.locator(`[data-element="${id}"] rect.card`);
const palette = (page: Page) => page.getByRole("group", { name: "Drawing tools" });

async function open(page: Page, name: string) {
  await page.goto("/");
  await navigator(page).getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

test("sequence heads line up and have separate lifelines even when saved X coordinates match", async ({
  page,
}) => {
  await open(page, "View C");
  const first = (await card(page, "system-a").boundingBox())!;
  const second = (await card(page, "system-b").boundingBox())!;
  expect(first.y).toBeCloseTo(second.y, 0);
  expect(second.x).toBeGreaterThan(first.x + first.width);
  const xs = await page
    .locator(".lifeline line")
    .evaluateAll((lines) => lines.map((line) => line.getAttribute("x1")));
  expect(new Set(xs).size).toBe(2);
  const message = page.locator('[data-step="seq-step-1"]');
  const path = await message.locator("path").first().getAttribute("d");
  expect(path).toMatch(/^M[^ ]+ [^ ]+ L[^ ]+ [^ ]+$/);
  await expect(message.locator("rect")).toHaveCSS("fill", "none");
  await expect(message.locator("rect")).toHaveCSS("pointer-events", "all");
  await expect(palette(page).getByRole("button")).toHaveText([
    "Actor",
    "Lifeline",
    "Message",
    "Sticky note",
    "Diagram title",
    "Diagram key",
    "Sequence frame",
    "Activation",
    "Termination marker",
    "Gate",
    "Combined fragment",
    "Interaction reference",
    "Duration constraint",
    "Time constraint",
    "Sequence note",
    "Self message",
    "Found message",
    "Lost message",
  ]);
});

test("numbered interactions keep the authored participant layout and separate opposing steps", async ({
  page,
}) => {
  await open(page, "View A");
  const first = (await card(page, "system-a").boundingBox())!;
  const second = (await card(page, "system-b").boundingBox())!;
  expect(second.y - first.y).toBeCloseTo(60, 0);
  expect(second.x - first.x).toBeCloseTo(220, 0);
  const step = page.locator('[data-step="step-1"]');
  await expect(step.locator("rect")).toHaveCSS("fill", "none");
  await expect(step.locator("rect")).toHaveCSS("pointer-events", "all");
  await expect(step.locator(".step-number")).toHaveText("1");
  const request = (await step.locator("rect").first().boundingBox())!;
  const response = (await page.locator('[data-step="step-2"] rect').first().boundingBox())!;
  expect(
    request.y + request.height <= response.y || response.y + response.height <= request.y,
  ).toBe(true);
  await expect(palette(page).getByRole("button")).toHaveText([
    "Person",
    "Software system",
    "Step",
    "Sticky note",
    "Diagram title",
    "Diagram key",
  ]);
});

test("a new dynamic diagram can introduce a software system without adding it to System Context", async ({
  page,
}) => {
  await page.goto("/");
  await openNavigatorCreateForm(page, "New dynamic diagram…");
  const form = page.getByRole("dialog", { name: "New dynamic diagram" });
  await form.getByLabel("Diagram name").fill("Returns");
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Returns", exact: true })).toBeVisible();
  await palette(page).getByRole("button", { name: "Software system", exact: true }).click();
  await expect(page.locator("svg.drawing [data-element]")).toHaveCount(1);
  await page.setViewportSize({ width: 700, height: 720 });
  await expect(palette(page).getByRole("button")).toHaveText([
    "Person",
    "Software system",
    "Step",
    "Sticky note",
    "Diagram title",
    "Diagram key",
  ]);
  await page.getByRole("button", { name: "Navigator", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Drawings" })
    .getByRole("button", { name: "System context", exact: true })
    .click();
  await expect(page.locator("svg.drawing [data-element]")).toHaveCount(3);
});

test("unlabelled numbered interactions stay inside the SVG frame when added", async ({ page }) => {
  await open(page, "View A");
  await palette(page).getByRole("button", { name: "Step", exact: true }).click();
  await page.locator('[data-element="system-a"]').click();
  await page.locator('[data-element="system-b"]').click();
  const step = page.locator("[data-step]").last();
  await expect(page.locator("[data-step]")).toHaveCount(3);
  await expect(step.locator(".step-number")).toHaveText("3");
  await expect(step.locator(".arrow-label")).toHaveCount(0);
  const insideFrame = await step.evaluate((group) => {
    const svg = group.closest("svg")!;
    const frame = svg.viewBox.baseVal;
    const geometry = (group as SVGGraphicsElement).getBBox();
    return (
      geometry.x >= frame.x &&
      geometry.y >= frame.y &&
      geometry.x + geometry.width <= frame.x + frame.width &&
      geometry.y + geometry.height <= frame.y + frame.height
    );
  });
  expect(insideFrame).toBe(true);
  await step.press("F2");
  const input = page.getByRole("textbox", { name: "Edit arrow label", exact: true });
  await input.fill("Retry");
  await input.press("Enter");
  await expect(step.locator(".arrow-label")).toHaveText("Retry");
});

test("small or vertical sequence drags do not write; crossing columns reorders once", async ({
  page,
}) => {
  await installWire(page);
  await open(page, "View C");
  const first = (await card(page, "system-a").boundingBox())!;
  const second = (await card(page, "system-b").boundingBox())!;
  const origin = { x: first.x + first.width / 2, y: first.y + first.height - 8 };
  const before = await wireBaseline(page);
  for (const [dx, dy] of [
    [9, 0],
    [0, 55],
  ]) {
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x + dx, origin.y + dy, { steps: 4 });
    await expect(card(page, "system-a")).toBeVisible();
    expect((await card(page, "system-a").boundingBox())?.x).toBeCloseTo(first.x, 0);
    await page.mouse.up();
  }
  expect(await wireBaseline(page)).toEqual(before);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width / 2, origin.y, { steps: 8 });
  await expect
    .poll(async () => (await card(page, "system-a").boundingBox())!.x)
    .toBeCloseTo(second.x, 0);
  await page.mouse.up();
  const { reply } = await editSettled(
    page,
    before,
    (intent) => intent.type === "moveSequenceParticipant",
  );
  const reordered = reply.view.model!.diagrams.find((diagram) => diagram.id === "view-c")!;
  expect(reordered.placements).toEqual([
    { element: "system-b", x: 120, y: 250 },
    { element: "system-a", x: 120, y: 100 },
  ]);
  expect((await wireBaseline(page)).commandCount - before.commandCount).toBe(1);
  expect((await card(page, "system-a").boundingBox())?.x).toBeCloseTo(second.x, 0);
});

test("a dynamic-only system does not take focal status from the first context system", async ({
  page,
}) => {
  await installWire(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "File", exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: "New Model", exact: true }).press("Enter");
  const creation = page.getByRole("dialog", { name: "Create model" });
  const guard = page.getByRole("dialog", { name: "Save changes before creating a new model?" });
  await expect(creation.or(guard)).toBeVisible();
  if (await guard.isVisible())
    await guard.getByRole("button", { name: "Discard", exact: true }).click();
  await creation.getByLabel("Model name").fill("Participant first");
  await creation.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Participant first", exact: true })).toBeVisible();
  await openNavigatorCreateForm(page, "New dynamic diagram…");
  const form = page.getByRole("dialog", { name: "New dynamic diagram" });
  await form.getByLabel("Diagram name").fill("Interaction");
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Interaction", exact: true })).toBeVisible();
  await palette(page).getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, "system")).toBeVisible();
  expect((await readModelView(page)).model.focalSystem).toBeNull();
  await navigator(page).getByRole("button", { name: "System context", exact: true }).click();
  await palette(page).getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, "system-2")).toBeVisible();
  expect((await readModelView(page)).model.focalSystem).toBe("system-2");
});

test("deployment connectors also have transparent, selectable labels", async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await openNavigatorCreateForm(page, "New deployment diagram…");
  const form = page.getByRole("dialog", { name: "New deployment diagram" });
  await form.getByLabel("Environment name", { exact: true }).fill("Deployment labels");
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Deployment labels", exact: true })).toBeVisible();
  const nodeTool = palette(page).getByRole("button", { name: "Deployment node", exact: true });
  await nodeTool.click();
  const pane = page.locator("aside.properties:visible");
  let baseline = await wireBaseline(page);
  const x = pane.getByRole("spinbutton", { name: "X", exact: true });
  await x.fill("135");
  await x.press("Enter");
  await editSettled(page, baseline, (intent) => intent.type === "editElement");
  await nodeTool.click();
  await expect(page.locator('[data-element="node-2"]')).toHaveAttribute("aria-pressed", "true");
  const source = page.locator('[data-element="node"]');
  await source.click();
  await expect(source).toHaveAttribute("aria-pressed", "true");
  await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
  baseline = await wireBaseline(page);
  await page.locator('[data-element="node-2"]').click();
  await editSettled(page, baseline, (intent) => intent.type === "addArrow");
  const label = pane.getByRole("textbox", { name: "Label", exact: true });
  await label.fill("Routes requests");
  await label.press("Enter");

  const connector = page.locator("[data-arrow-label]");
  await expect(connector.locator("text")).toHaveText("Routes requests");
  await expect(connector.locator("rect")).toHaveCSS("fill", "none");
  await expect(connector.locator("rect")).toHaveCSS("pointer-events", "all");
  await expect(
    page.getByRole("button", { name: "Move arrow end attachment", exact: true }),
  ).toBeVisible();
});

test("a dynamic step can share a participant ID without editing the participant", async ({
  page,
}) => {
  await installWire(page);
  await open(page, "Colliding identifiers");
  const step = page.locator('svg.drawing [data-step="system-a"]');
  const participant = page.locator('svg.drawing [data-element="system-a"]');
  const inspector = page.locator(".properties:visible");
  await step.locator("text.arrow-label").click();
  await expect(inspector.getByRole("heading", { name: "Step 1", exact: true })).toBeVisible();
  await expect(inspector.getByRole("textbox", { name: "Name", exact: true })).toHaveCount(0);
  await expect(participant).toHaveAttribute("aria-pressed", "false");
  await expect(step).toHaveAttribute("aria-pressed", "true");
  if (process.env.ARCHIE_STEP_SELECTION_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_STEP_SELECTION_SCREENSHOT });
  const label = inspector.getByRole("textbox", { name: "Label", exact: true });
  const beforeStep = await wireBaseline(page);
  await label.fill("Request completed");
  await label.press("Tab");
  await editSettled(page, beforeStep, (intent) => intent.type === "editStep");
  await expect(step.locator("text.arrow-label")).toHaveText("Request completed");
  await expect(participant.locator(".card-name")).toHaveText("System A");

  await participant.press("Enter");
  await expect(label).toHaveCount(0);
  const name = inspector.getByRole("textbox", { name: "Name", exact: true });
  const beforeElement = await wireBaseline(page);
  await name.fill("Renamed System A");
  await name.press("Tab");
  await editSettled(page, beforeElement, (intent) => intent.type === "editElement");
  await expect(step.locator("text.arrow-label")).toHaveText("Request completed");

  await step.press("F2");
  const inline = page.getByRole("textbox", { name: "Edit arrow label" });
  await expect(inline).toBeFocused();
  await inline.fill("Request confirmed");
  await inline.press("Enter");
  await expect(step).toBeFocused();
  await expect(step.locator("text.arrow-label")).toHaveText("Request confirmed");
  await expect(participant.locator(".card-name")).toHaveText("Renamed System A");
});
