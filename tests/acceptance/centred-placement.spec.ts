import { placeFromNavigator, revealNavigatorElement } from "./support/place-existing";
import { expect, test, type Page } from "@playwright/test";
import { openNavigatorCreateForm } from "./support/canvas-menu";
import { editSettled, installWire, wireBaseline } from "./support/model-wire";

const canvas = (page: Page) => page.getByLabel("Drawing canvas", { exact: true });
async function centre(page: Page) {
  return canvas(page).evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const svg = element.querySelector("svg.drawing") as SVGSVGElement;
    const ctm = svg.getScreenCTM()!;
    const point = new DOMPoint(
      bounds.left + element.clientLeft + element.clientWidth / 2,
      bounds.top + element.clientTop + element.clientHeight / 2,
    ).matrixTransform(ctm.inverse());
    return { x: Math.round(point.x), y: Math.round(point.y) };
  });
}

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
});

test("Keyboard placement records the canvas centre and navigator selection does not duplicate it", async ({
  page,
}) => {
  await page.locator('[data-element="system-a"]').dblclick();
  await page.locator('[data-element="application-a"]').dblclick();
  await expect(
    page.getByRole("heading", { name: "Application A components", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1050, height: 730 });
  await canvas(page).evaluate((element) => {
    element.scrollLeft = 160;
  });
  await expect
    .poll(() => canvas(page).evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);
  const position = await centre(page);
  const before = await wireBaseline(page);
  await placeFromNavigator(page, "system-b");
  const { intent } = await editSettled(page, before, (command) => command.type === "placeExisting");
  expect(intent).toMatchObject({ elementId: "system-b", position });
  await expect(page.locator('[data-element="system-b"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status").filter({ hasText: /Placed System B/ })).toHaveCount(1);
  await expect(page.locator('[data-element="system-b"]')).toBeFocused();
  const located = await wireBaseline(page);
  await (await revealNavigatorElement(page, "system-b")).click();
  expect(await wireBaseline(page)).toEqual(located);
  await expect(page.locator('[data-element="system-b"]')).toHaveCount(1);
});

test("deployment creates one selected replica at the visible centre from the navigator", async ({
  page,
}) => {
  await openNavigatorCreateForm(page, "New deployment diagram…");
  const form = page.getByRole("dialog");
  await form.getByLabel("Environment name").fill("QA deployment");
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "QA deployment", exact: true })).toBeVisible();
  const position = await centre(page);
  const before = await wireBaseline(page);
  await placeFromNavigator(page, "application-a", "Add instance to this drawing");
  const { intent } = await editSettled(page, before, (command) => command.type === "addInstance");
  expect(intent).toMatchObject({ instance: { element: "application-a", count: 1, ...position } });
  const firstReplica = page.locator('[data-instance="instance"]');
  await expect(firstReplica).toHaveAttribute("aria-pressed", "true");
  // The placement restores focus asynchronously; finish that interaction before opening the next menu.
  await expect(firstReplica).toBeFocused();
  expect((await wireBaseline(page)).commandCount - before.commandCount).toBe(1);

  const nextPosition = await centre(page);
  const next = await wireBaseline(page);
  await placeFromNavigator(page, "application-a", "Add instance to this drawing");
  const placed = await editSettled(page, next, (command) => command.type === "addInstance");
  expect(placed.intent).toMatchObject({ instance: { id: "instance-2", ...nextPosition } });
  const top = page.locator('[data-instance="instance-2"]');
  await expect(top).toHaveAttribute("aria-pressed", "true");
  const bounds = (await top.locator("rect.card").boundingBox())!;
  const press = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height - 8 };
  const priorDrag = await wireBaseline(page);
  await page.mouse.move(press.x, press.y);
  await page.mouse.down();
  await page.mouse.move(press.x + 100, press.y + 40, { steps: 5 });
  await page.mouse.up();
  const moved = await editSettled(page, priorDrag, (command) => command.type === "moveInstance");
  expect(moved.intent).toMatchObject({ instanceId: "instance-2" });
  expect(
    moved.reply.view
      .model!.diagrams.find((diagram) => diagram.title === "QA deployment")
      ?.instances?.find((instance) => instance.id === "instance"),
  ).toMatchObject(position);
});

test("a new sequence participant gets a centred saved position and stays aligned on the rendered row", async ({
  page,
}) => {
  await openNavigatorCreateForm(page, "New dynamic diagram…");
  const form = page.getByRole("dialog");
  await form.getByLabel("Diagram name").fill("QA sequence");
  await form.locator('input[value="sequence"]').check();
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "QA sequence", exact: true })).toBeVisible();
  for (const id of ["system-a", "system-b"]) {
    const position = await centre(page);
    const before = await wireBaseline(page);
    await placeFromNavigator(page, id);
    const { intent } = await editSettled(
      page,
      before,
      (command) => command.type === "placeExisting",
    );
    expect(intent).toMatchObject({ elementId: id, position });
  }
  const a = (await page.locator('[data-element="system-a"] rect.card').boundingBox())!;
  const b = (await page.locator('[data-element="system-b"] rect.card').boundingBox())!;
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.x - a.x)).toBeGreaterThanOrEqual(a.width);
  await expect(page.locator(".lifeline")).toHaveCount(2);
});
