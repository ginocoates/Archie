import { expect, test, type Page } from "@playwright/test";
import { drawingCanvas } from "./support/canvas-menu";
import { addDiagramKey } from "./support/diagram-annotation";
import { card, drawing, heading, properties } from "./support/shared-facts";
import { installWire, readModelView, wireBaseline } from "./support/model-wire";

const lint = (page: Page) => page.getByRole("region", { name: "Diagram lint", exact: true });
const issue = (page: Page, rule: string, target: string) =>
  lint(page).locator(`[data-lint-rule="${rule}"][data-lint-target="${target}"]`);

async function goA(page: Page) {
  await card(page, "system-b").dblclick();
  await expect(heading(page, "View A")).toBeFocused();
}
async function toggleViewItem(page: Page, item: string) {
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: item, exact: true }).press("Enter");
  await page.keyboard.press("Escape");
}
async function openLint(page: Page) {
  if (!(await lint(page).isVisible())) await toggleViewItem(page, "Diagram lint");
  await expect(lint(page)).toBeVisible();
}
test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
});

test("lint reports only the directional unlabelled arrow in the current drawing", async ({
  page,
}) => {
  const initial = await wireBaseline(page);
  await goA(page);
  await openLint(page);
  await expect(issue(page, "relationship-label", "c-to-b")).toContainText(
    "Application C to Application B",
  );
  await expect(issue(page, "relationship-label", "d-to-store")).toHaveCount(0);
  await expect(issue(page, "line-convention", "relationship-dashed")).toBeInViewport({ ratio: 1 });
  await lint(page).getByRole("list", { name: "Findings" }).focus();
  await expect(lint(page).getByRole("list", { name: "Findings" })).toBeFocused();
  if (process.env.ARCHIE_28_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_28_SCREENSHOT });
  await drawing(page, "View B");
  await expect(issue(page, "relationship-label", "d-to-store")).toContainText(
    "Application D to Data Store B",
  );
  await expect(issue(page, "relationship-label", "c-to-b")).toHaveCount(0);
  expect(await wireBaseline(page)).toEqual(initial);
});

for (const detail of ["Title", "Scope"] as const) {
  test(`lint identifies System B's missing ${detail.toLowerCase()}`, async ({ page }) => {
    await goA(page);
    await openLint(page);
    await drawingCanvas(page).click({ position: { x: 6, y: 6 } });
    const field = page.getByRole("form", { name: "Diagram properties" }).getByRole("textbox", {
      name: detail === "Scope" ? "Description" : detail,
      exact: true,
    });
    await field.fill("");
    await field.press("Tab");
    const row = issue(page, "diagram-" + detail.toLowerCase(), "view-a");
    await expect(row).toContainText("System B");
    await expect(row).toContainText(
      detail === "Title" ? "Add a diagram title" : "Describe the diagram’s scope",
    );
    if (detail === "Title") await expect(heading(page, "Untitled diagram (view-a)")).toBeVisible();
  });
}

for (const detail of ["Name", "Responsibility", "Technology"] as const) {
  test(`lint identifies container-b's missing ${detail.toLowerCase()}`, async ({ page }) => {
    await goA(page);
    await openLint(page);
    await card(page, "container-b").press("Enter");
    await properties(page).getByRole("textbox", { name: detail, exact: true }).fill("");
    await properties(page).getByRole("textbox", { name: detail, exact: true }).press("Tab");
    const row = issue(page, "element-" + detail.toLowerCase(), "container-b");
    await expect(row).toContainText("container-b");
    if (detail === "Name")
      await expect(card(page, "container-b").locator(".card-name")).toHaveText("container-b");
  });
}

test("the key clears just the custom line-convention finding", async ({ page }) => {
  await goA(page);
  await openLint(page);
  const rule = issue(page, "line-convention", "relationship-dashed");
  await expect(rule).toContainText("View A diagram key");
  await expect(rule).toContainText("Explain the dashed relationship line");
  await addDiagramKey(page);
  await page.getByRole("region", { name: "Diagram key", exact: true }).press("Enter");
  const keyEditor = page.getByRole("form", { name: "Diagram key properties", exact: true });
  const explanation = keyEditor.getByRole("textbox", {
    name: "Explanation for Dashed relationship",
    exact: true,
  });
  await explanation.fill("External connection");
  await explanation.press("Tab");
  await expect(rule).toHaveCount(0);
  await expect(issue(page, "relationship-label", "c-to-b")).toBeVisible();
});

test("a missing mechanism is reported until Protocol is marked undecided", async ({ page }) => {
  await goA(page);
  await openLint(page);
  const protocol = issue(page, "relationship-protocol", "c-to-b");
  await expect(protocol).toContainText("communication mechanism");
  await page.locator("[data-arrow=c-to-b]").press("Enter");
  await properties(page)
    .getByRole("button", { name: "Mark protocol undecided", exact: true })
    .click();
  await expect(protocol).toHaveCount(0);
  await expect(issue(page, "relationship-label", "c-to-b")).toBeVisible();
  expect((await readModelView(page)).model!.relationships[0].protocol).toBe("Undecided");
});

test("typing Undecided in Technology retains the explicit decision and clears the issue", async ({
  page,
}) => {
  await goA(page);
  await openLint(page);
  await card(page, "container-b").press("Enter");
  await properties(page).getByRole("textbox", { name: "Technology", exact: true }).fill("");
  await properties(page).getByRole("textbox", { name: "Technology", exact: true }).press("Tab");
  await expect(issue(page, "element-technology", "container-b")).toBeVisible();
  await expect(
    properties(page).getByRole("button", { name: "Mark technology undecided", exact: true }),
  ).toHaveCount(0);
  const technology = properties(page).getByRole("textbox", { name: "Technology", exact: true });
  await technology.fill("Undecided");
  await technology.press("Tab");
  await expect(issue(page, "element-technology", "container-b")).toHaveCount(0);
  expect(
    (await readModelView(page)).model!.elements.find((e) => e.id === "container-b")!.technology,
  ).toBe("Undecided");
});

test("fixing the arrow label clears its finding without losing directions or changing another view", async ({
  page,
}) => {
  await goA(page);
  await openLint(page);
  await expect(issue(page, "relationship-label", "c-to-b")).toBeVisible();
  const arrow = page.locator("[data-arrow=c-to-b]");
  await arrow.press("Enter");
  await properties(page).getByRole("textbox", { name: "Label", exact: true }).fill("Requests data");
  await properties(page).getByRole("textbox", { name: "Label", exact: true }).press("Enter");
  await expect(arrow).toHaveAttribute(
    "aria-label",
    /Application C to Application B, Requests data/,
  );
  await expect(issue(page, "relationship-label", "c-to-b")).toHaveCount(0);
  await drawing(page, "View B");
  await expect(issue(page, "relationship-label", "d-to-store")).toBeVisible();
});

test("the canvas fills the available height and yields only to the diagram details and lint panel", async ({
  page,
}) => {
  const canvas = drawingCanvas(page);
  const measure = () =>
    canvas.evaluate((element) => {
      const area = element.closest(".work-area")!;
      const contents = area.getBoundingClientRect();
      const padding = parseFloat(getComputedStyle(area).paddingBottom);
      const lintPanel = area.querySelector(".diagram-lint-panel");
      const last = lintPanel ?? element;
      return {
        gap: Math.abs(contents.bottom - padding - last.getBoundingClientRect().bottom),
        drawingHeight: element.getBoundingClientRect().height,
        footerBottom: document.querySelector(".editor-status-bar")!.getBoundingClientRect().bottom,
        screenHeight: innerHeight,
      };
    });
  for (const [width, height] of [
    [1727, 873],
    [1440, 1100],
    [700, 740],
  ]) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => (await measure()).gap).toBeLessThanOrEqual(2);
    const layout = await measure();
    expect(layout.footerBottom).toBe(layout.screenHeight);
    expect(layout.drawingHeight).toBeGreaterThan(350);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await goA(page);
  await expect.poll(async () => (await measure()).gap).toBeLessThanOrEqual(2);
  const expanded = (await measure()).drawingHeight;
  await openLint(page);
  await expect.poll(async () => (await measure()).gap).toBeLessThanOrEqual(2);
  expect((await measure()).drawingHeight).toBeLessThan(expanded);
  expect((await measure()).drawingHeight).toBeGreaterThan(320);
});
