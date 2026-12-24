import { expect, test } from "@playwright/test";
import { card, drawing, heading, navigator } from "./support/shared-facts";
import { editSettled, installWire, wireBaseline } from "./support/model-wire";
import { instance, removeApplication, removeFirstInstance, step } from "./support/remove-depiction";

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
});

test("navigator removal is local to the current diagram and returns focus to its row", async ({
  page,
}) => {
  await drawing(page, "View A");
  const dock = navigator(page);
  await dock.getByRole("button", { name: "Expand System B", exact: true }).click();
  const app = dock.getByRole("button", { name: "Application B", exact: true });
  await app.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Element Application B", exact: true });
  const remove = menu.getByRole("menuitem", { name: "Remove from diagram", exact: true });
  const before = await wireBaseline(page);
  await remove.click();
  const written = await editSettled(page, before, (intent) => intent.type === "removeDepiction");
  expect(written.intent).toMatchObject({ diagramId: "view-a", elementId: "app-b" });
  expect(written.reply.view.model?.elements.some((element) => element.id === "app-b")).toBe(true);
  await expect(menu).toHaveCount(0);
  await expect(app).toBeFocused();
  await expect(card(page, "app-b")).toHaveCount(0);
  await expect(step(page, "start")).toHaveCount(0);
  await expect(step(page, "notify")).toBeVisible();

  await app.press("Shift+F10");
  await expect(menu.getByRole("menuitem", { name: "Add to this drawing" })).toBeVisible();
  await expect(remove).toHaveCount(0);
  await page.keyboard.press("Escape");
  await drawing(page, "View B");
  await expect(card(page, "app-b")).toBeVisible();
  await expect(step(page, "report")).toBeVisible();

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Undo Remove Application B from drawing" }).click();
  await drawing(page, "View A");
  await expect(card(page, "app-b")).toBeVisible();
  await expect(step(page, "start")).toBeVisible();
});

test("narrow navigator removal keeps the Drawings dialog open with focus on the model row", async ({
  page,
}) => {
  await drawing(page, "View A");
  await page.setViewportSize({ width: 680, height: 760 });
  await page.getByRole("button", { name: "Navigator", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Drawings", exact: true });
  await dialog.getByRole("button", { name: "Expand System B", exact: true }).click();
  const row = dialog.getByRole("button", { name: "Application B", exact: true });
  await row.press("Shift+F10");
  await dialog.getByRole("menuitem", { name: "Remove from diagram", exact: true }).click();
  await expect(card(page, "app-b")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(row).toBeFocused();
});

test("remove a local dynamic participant and its incident steps; undo restores the exact drawing", async ({
  page,
}) => {
  await drawing(page, "View A");
  await expect(step(page, "start")).toContainText("Start");
  await expect(step(page, "notify")).toContainText("Notify");
  await step(page, "start").press("Enter");
  await expect(navigator(page).getByRole("heading", { name: "Step 1", exact: true })).toBeVisible();
  const before = await wireBaseline(page);
  await removeApplication(page, "keyboard");
  const written = await editSettled(page, before, (intent) => intent.type === "removeDepiction");
  expect(written.intent).toMatchObject({ diagramId: "view-a", elementId: "app-b" });
  await expect(step(page, "start")).toHaveCount(0);
  await expect(navigator(page).getByText("Nothing selected", { exact: true })).toBeVisible();
  await expect(step(page, "notify")).toContainText("Notify");
  await expect(page.getByLabel("Drawing canvas")).toBeFocused();
  await expect(
    page.getByRole("status").filter({ hasText: "Removed Application B from View A." }),
  ).toBeVisible();
  await drawing(page, "View B");
  await expect(card(page, "app-b")).toBeVisible();
  await expect(step(page, "report")).toContainText("Report");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "Undo Remove Application B from drawing", exact: true })
    .click();
  await drawing(page, "View A");
  await expect(card(page, "app-b")).toBeVisible();
  await expect(page.locator("svg [data-step] .arrow-label")).toHaveText(["Start", "Notify"]);
});

test("local landscape removal preserves the same architecture arrow on the structural view", async ({
  page,
}) => {
  await drawing(page, "Operations");
  await page.locator('svg [data-arrow="app-link"]').press("Enter");
  await expect(navigator(page).getByLabel("Label", { exact: true })).toBeVisible();
  const before = await wireBaseline(page);
  await removeApplication(page);
  const written = await editSettled(page, before, (intent) => intent.type === "removeDepiction");
  await expect(page.locator('svg [data-arrow="app-link"]')).toHaveCount(0);
  await expect(navigator(page).getByText("Nothing selected", { exact: true })).toBeVisible();
  await expect(page.locator('svg [data-arrow="notify-link"]')).toBeVisible();
  expect(
    written.reply.view.model?.relationships.find((arrow) => arrow.id === "app-link")?.parent,
  ).toEqual({ arrow: "overview" });
  await expect(
    navigator(page).getByRole("button", { name: "System B", exact: true }),
  ).toBeVisible();
  await drawing(page, "System context");
  await card(page, "system-b").dblclick();
  await expect(heading(page, "System B containers")).toBeFocused();
  await expect(card(page, "app-b")).toBeVisible();
  await expect(page.locator('svg [data-arrow="app-link"]')).toBeVisible();
  await card(page, "app-b").press("Shift+F10");
  await expect(page.getByRole("menu", { name: "Shape Application B" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Remove from drawing" })).toHaveCount(0);
});

test("remove the replica on Host A without affecting Host B or the shared container", async ({
  page,
}) => {
  await drawing(page, "Environment B");
  await card(page, "host-a").dblclick();
  await expect(heading(page, "Host A deployment")).toBeVisible();
  const before = await wireBaseline(page);
  await removeFirstInstance(page);
  const written = await editSettled(page, before, (intent) => intent.type === "deleteInstance");
  expect(
    written.reply.view.model?.diagrams.find((view) => view.id === "host-a-deployment")
      ?.relationships,
  ).toEqual(["notify-link"]);
  await expect(page.getByLabel("Drawing canvas")).toBeFocused();
  await drawing(page, "Environment B");
  await card(page, "host-b").dblclick();
  await expect(heading(page, "Host B deployment")).toBeVisible();
  await expect(instance(page, "second-copy")).toContainText("×3");
  await drawing(page, "System context");
  await card(page, "system-b").dblclick();
  await expect(card(page, "app-b")).toBeVisible();
});

test("drafting a Properties edit closes an open shape-removal menu without changing the model", async ({
  page,
}) => {
  await drawing(page, "View A");
  const person = card(page, "person-a");
  await person.press("Enter");
  await card(page, "app-b").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Remove from drawing" })).toBeVisible();
  const before = await wireBaseline(page);
  const name = navigator(page).getByLabel("Name", { exact: true });
  await name.fill("Draft person");
  await expect(name).toHaveValue("Draft person");
  await name.press("Escape");
  await expect(page.getByRole("menuitem", { name: "Remove from drawing" })).toHaveCount(0);
  await expect(navigator(page).getByLabel("Name", { exact: true })).toHaveValue("Person A");
  expect(await wireBaseline(page)).toEqual(before);
  await expect(card(page, "app-b")).toBeVisible();
});
