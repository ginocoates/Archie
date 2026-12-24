import { expect, test, type Page } from "@playwright/test";

const dock = (page: Page) => page.getByRole("complementary", { name: "Model navigator" });
const row = (page: Page, name: string) => dock(page).getByRole("button", { name, exact: true });
const disclosure = (page: Page, name: string, expanded = false) =>
  row(page, (expanded ? "Collapse " : "Expand ") + name);
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
});

test("the compact tree indents each level and remembers collapsed branches", async ({ page }) => {
  const trail = [
    "System context",
    "System A",
    "System A containers",
    "Application A",
    "Application A components",
    "Component A",
    "Component A code",
  ];
  for (const name of ["System A", "Application A", "Component A"]) {
    await disclosure(page, name).click();
    await expect(disclosure(page, name, true)).toHaveAttribute("aria-expanded", "true");
  }
  for (const [name, label] of [
    ["System A containers", "Containers"],
    ["Application A components", "Components"],
    ["Component A code", "Code"],
  ]) {
    await expect(row(page, name).locator(".nav-row-label")).toHaveText(label);
  }
  const bounds = await Promise.all(trail.map((name) => row(page, name).boundingBox()));
  for (let i = 0; i < bounds.length; i++) {
    const current = bounds[i]!;
    expect(current.height).toBeLessThanOrEqual(29);
    if (i > 0) expect(current.x - bounds[i - 1]!.x).toBeCloseTo(16, 0);
  }
  await row(page, "Component A code").click();
  await expect(heading(page, "Component A code")).toBeVisible();
  await expect(row(page, "Component A code")).toHaveAttribute("aria-current", "page");
  await disclosure(page, "Application A", true).click();
  await expect(row(page, "Component A code")).toHaveCount(0);
  await row(page, "System context").click();
  await expect(disclosure(page, "Application A")).toHaveAttribute("aria-expanded", "false");
  await disclosure(page, "Application A").click();
  await expect(disclosure(page, "Component A", true)).toHaveAttribute("aria-expanded", "true");
  await expect(row(page, "Component A code")).toBeVisible();
});

test("keyboard focus moves among visible tree rows, and selecting a leaf inspects it", async ({
  page,
}) => {
  const tree = dock(page).getByRole("list", { name: "Model drawings" });
  await row(page, "System context").focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Person A")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "System A")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(disclosure(page, "System A", true)).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "System A containers")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page, "System A containers")).toBeVisible();
  await expect(tree.getByRole("button").first()).toHaveText(/System context/);
  await row(page, "Person A").press("Enter");
  await expect(heading(page, "System A containers")).toBeVisible();
  await row(page, "Person A").press("Shift+Enter");
  await expect(heading(page, "System context")).toBeVisible();
  await expect(row(page, "Person A")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-element="person-a"]')).toHaveAttribute("aria-pressed", "true");
  await expect(
    dock(page).locator(".properties").getByRole("heading", { name: "Person A" }),
  ).toBeVisible();
});

test("branch state survives closing, reopening and resizing the navigator", async ({ page }) => {
  await page.setViewportSize({ width: 850, height: 760 });
  const toggle = page.getByRole("button", { name: "Navigator", exact: true });
  await toggle.click();
  const modal = page.getByRole("dialog", { name: "Drawings" });
  await expect(modal.getByRole("list", { name: "Model drawings" })).toBeVisible();
  const system = modal.getByRole("button", { name: "Collapse System A", exact: true });
  const application = modal.getByRole("button", { name: "Collapse Application A", exact: true });
  await modal.getByRole("button", { name: "Expand System A", exact: true }).click();
  await modal.getByRole("button", { name: "Expand Application A", exact: true }).click();
  await modal.getByRole("button", { name: "Application A components", exact: true }).click();
  await expect(heading(page, "Application A components")).toBeVisible();
  await toggle.click();
  await expect(system).toHaveAttribute("aria-expanded", "true");
  await expect(application).toHaveAttribute("aria-expanded", "true");
  await application.click();
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await expect(heading(page, "Application A components")).toBeVisible();
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Model navigator", exact: true }).click();
  await expect(
    modal.getByRole("button", { name: "Expand Application A", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(modal).toHaveCount(0);
  await expect(disclosure(page, "System A", true)).toHaveAttribute("aria-expanded", "true");
  await expect(disclosure(page, "Application A")).toHaveAttribute("aria-expanded", "false");
});

test("cyclic legacy deployments stay reachable as flat rows", async ({ page }) => {
  const tree = dock(page).getByRole("list", { name: "Model drawings" });
  for (const name of ["Cycle host A deployment", "Cycle host B deployment"]) {
    const entry = row(page, name);
    await expect(tree.getByRole("button", { name, exact: true })).toHaveCount(1);
    await entry.click();
    await expect(heading(page, name)).toBeVisible();
  }
});

test("nested deployment rows visibly retain custom diagram names", async ({ page }) => {
  await disclosure(page, "Primary host").click();
  const cluster = row(page, "East cluster");
  await expect(cluster.locator(".nav-row-label")).toHaveText("East cluster");
  await cluster.click();
  await expect(heading(page, "East cluster")).toBeVisible();
});

test("leaf selection reveals the card and saves an active Properties draft before switching", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const canvas = page.getByLabel("Drawing canvas", { exact: true });
  await canvas.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  const person = page.locator('[data-element="person-a"]');
  await expect(person).not.toBeInViewport();
  await row(page, "Person A").click();
  await expect(person).toBeInViewport({ ratio: 0.85 });
  const edit = dock(page).getByLabel("Name", { exact: true });
  await expect(edit).toHaveValue("Person A");
  await edit.fill("Draft person");
  await row(page, "System B").click();
  await expect(person).toContainText("Draft person");
  await expect(row(page, "System B")).toHaveAttribute("aria-pressed", "true");
  await expect(edit).toHaveValue("System B");
});

test("clicking a canvas shape reveals its branch without navigating or opening a hidden dock", async ({
  page,
}) => {
  const shape = (id: string) => page.locator(`[data-element="${id}"]`);
  await row(page, "System A").click();
  await expect(disclosure(page, "System A")).toHaveAttribute("aria-expanded", "false");

  await shape("system-a").click({ position: { x: 22, y: 22 } });
  await expect(disclosure(page, "System A", true)).toHaveAttribute("aria-expanded", "true");
  await expect(row(page, "System A")).toHaveAttribute("aria-pressed", "true");
  await expect(heading(page, "System context")).toBeVisible();

  await row(page, "System A containers").click();
  await disclosure(page, "System A", true).click();
  await expect(row(page, "Application A")).toHaveCount(0);
  await shape("application-a").click({ position: { x: 22, y: 22 } });
  await expect(disclosure(page, "System A", true)).toHaveAttribute("aria-expanded", "true");
  await expect(disclosure(page, "Application A", true)).toHaveAttribute("aria-expanded", "true");
  await expect(row(page, "Application A")).toHaveAttribute("aria-pressed", "true");
  await expect(heading(page, "System A containers")).toBeVisible();

  await disclosure(page, "Application A", true).click();
  await dock(page).getByRole("button", { name: "Hide model navigator" }).click();
  await shape("application-a").click({ position: { x: 22, y: 22 } });
  await expect(dock(page)).toHaveCount(0);
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Model navigator", exact: true }).click();
  await expect(disclosure(page, "Application A", true)).toHaveAttribute("aria-expanded", "true");
});
