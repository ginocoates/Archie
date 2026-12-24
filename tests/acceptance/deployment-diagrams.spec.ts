import { navigatorElement, placeFromNavigator } from "./support/place-existing";
import { openNavigatorCreateForm } from "./support/canvas-menu";
import { expect, test } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

// Archie #16 (deployment diagrams) — rendered web acceptance suite. Features
// pinned: features/deployment-diagrams.feature
//   :3  Start the first environment for the authored design
//   :8  Draw the host for the application
//   :13 Nest an application runtime inside a host
//   :18 Place an infrastructure node in an environment
//   :47 Connect infrastructure to a deployment node
//   :71 Rename a deployment diagram
//   :77 Delete an environment's drawing
// The replica-count scenarios (:52–:69) belong to later tickets and are not
// driven here.
//
// The fixture (tests/acceptance/deployment-environments.yaml) carries the bare
// context — "Model A defines Application A and has no deployment diagrams".

const card = (page: Page, id: string): Locator => page.locator(`[data-element="${id}"]`);
const arrow = (page: Page, id: string): Locator => page.locator(`[data-arrow="${id}"]`);
const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });
const dock = (page: Page): Locator =>
  page.locator('aside.panel-right[aria-label="Model navigator"]');
const live = (page: Page): Locator => page.locator('span[role="status"].sr-only').last();
const palette = (page: Page): Locator => page.locator('aside[aria-label="Shape palette"]');
const dialog = (page: Page): Locator => page.locator("dialog");
const properties = (page: Page): Locator => page.locator("aside.properties");
const menu = (page: Page): Locator => page.locator('[role="menu"]');
const menuItem = (page: Page, name: string): Locator =>
  menu(page).getByRole("menuitem", { name, exact: true });

/** Create a deployment diagram through the canvas menu. The created view
 * activates immediately (archie #76): the heading check is the pin. */
async function createDeployment(page: Page, title: string) {
  await openNavigatorCreateForm(page, "New deployment diagram…");
  await expect(dialog(page).getByLabel("Environment name")).toBeVisible();
  await dialog(page).getByLabel("Environment name").fill(title);
  await dialog(page).getByRole("button", { name: "Create", exact: true }).click();
  await expect(live(page).filter({ hasText: `Created deployment diagram ${title}` })).toBeVisible();
  // Navigate-on-create (bug #76): the app shows the new diagram straight away.
  await expect(heading(page, title)).toBeVisible();
}

/** Draw a node (or infrastructure node) through the palette, rename it and
 * place it at an explicit position. The palette derives the element id from the
 * KIND (suggestedId(model, kind)), so ids are shared across diagrams: the first
 * node is "node", the second "node-2" while the first still exists. Every card
 * lands at the viewport centre by default, so each add also sets X/Y — two cards
 * at one centre overlap and the arrow tool's target click never reaches them. */
async function addNode(
  page: Page,
  kind: "node" | "infrastructure",
  name: string,
  at: { x: number; y: number },
) {
  await palette(page)
    .getByRole("button", {
      name: kind === "node" ? "Deployment node" : "Infrastructure node",
      exact: true,
    })
    .click();
  // The new card lands selected, with its fields in Properties.
  const form = properties(page).locator("form");
  const nameField = form.getByLabel("Name", { exact: true });
  await expect(nameField).toBeEditable();
  const x = form.getByLabel("X", { exact: true });
  const y = form.getByLabel("Y", { exact: true });
  await nameField.fill(name);
  await x.fill(String(at.x));
  await y.fill(String(at.y));
  await expect(nameField).toHaveValue(name);
  await expect(x).toHaveValue(String(at.x));
  await expect(y).toHaveValue(String(at.y));
  await form.getByLabel("Y", { exact: true }).press("Tab");
  // Creation is deliberately unavailable while Properties is still committing.
  await expect(form).toHaveAttribute("aria-busy", "false");
  await expect(form.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
}

/** Use the selected source and then click the target. */
async function commitArrow(page: Page, source: string, target: string) {
  await card(page, source).press("Enter");
  await palette(page).getByRole("button", { name: "Arrow", exact: true }).click();
  await expect(live(page).filter({ hasText: /is the source/ })).toBeVisible();
  await card(page, target).click();
  await expect(live(page).filter({ hasText: /Arrow added from/ })).toBeVisible();
}

test.describe("deployment diagrams", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(heading(page, "System context")).toBeVisible();
    await expect(card(page, "system-a")).toBeVisible();
  });

  test("creating a deployment environment adds a named drawing to the navigator", async ({
    page,
  }) => {
    // The fixture's model has no deployment diagrams: the navigator lists none.
    await expect(
      dock(page).getByRole("button", { name: "Environment A", exact: true }),
    ).toHaveCount(0);
    await createDeployment(page, "Environment A");
    // Environment A opens as an editable deployment diagram…
    await expect(heading(page, "Environment A")).toBeVisible();
    await expect(
      palette(page).getByRole("button", { name: "Deployment node", exact: true }),
    ).toBeVisible();
    // …and the navigator lists a single deployment diagram for that environment.
    await expect(
      dock(page).getByRole("button", { name: "Environment A", exact: true }),
    ).toHaveCount(1);
  });

  test("placing a deployment host renders its name in the active environment", async ({ page }) => {
    await createDeployment(page, "Environment A");
    // An empty deployment diagram offers its kind-aware hint.
    await expect(page.locator("p.empty-hint")).toHaveText("Add a deployment node");
    await addNode(page, "node", "Test Host", { x: 300, y: 200 });
    // Environment A shows Test Host as a deployment node.
    await expect(card(page, "node")).toContainText("Test Host");
    await expect(card(page, "node").locator(".card-kind")).toHaveText("<<Deployment node>>");
  });

  test("nests an application runtime inside a host", async ({ page }) => {
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    // Double-clicking the host drills into its child deployment view.
    await card(page, "node").dblclick({ position: { x: 24, y: 28 } });
    await expect(heading(page, "Host A deployment")).toBeVisible();
    const trail = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(
      trail.getByRole("button", { name: "Deployment (Environment B)", exact: true }),
    ).toBeVisible();
    await expect(trail.locator("[aria-current=page]")).toHaveText("Nodes");
    // The empty drawing already belongs to Host A.
    await addNode(page, "node", "Runtime A", { x: 300, y: 200 });
    await expect(card(page, "node-2")).toContainText("Runtime A");
    // The diagram shows Runtime A nested in the boundary of Host A.
    await expect(page.locator(".scope-boundary-label")).toHaveText("Host A");
    await trail.getByRole("button", { name: "Deployment (Environment B)", exact: true }).click();
    await expect(heading(page, "Environment B")).toBeVisible();
    await expect(trail.locator("[aria-current=page]")).toHaveText("Environment B");
  });

  test("drilling into a host opens its own deployment when another deployment has a colliding title", async ({
    page,
  }) => {
    await createDeployment(page, "Deployment Node");
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    const root = dock(page).getByRole("button", { name: "Deployment Node", exact: true });
    await expect(root).toBeVisible();
    await card(page, "node").dblclick({ position: { x: 24, y: 28 } });
    await expect(
      heading(page, "Host A deployment"),
      "drilling into Host A opens its scoped deployment instead of the similarly named root drawing",
    ).toBeVisible();
    await expect(page.locator(".scope-boundary-label")).toHaveText("Host A");
    await expect(navigatorElement(page, "node")).toHaveAttribute("draggable", "false");
    await navigatorElement(page, "node").press("Shift+F10");
    await expect(page.getByRole("menu", { name: "Element Host A" })).toHaveCount(0);
    await root.click();
    await expect(heading(page, "Deployment Node")).toBeVisible();
    await expect(page.locator(".scope-boundary-label")).toHaveCount(0);
    await placeFromNavigator(page, "node", "Add instance to this drawing");
    await expect(page.locator('g[data-instance="instance"]')).toBeVisible();
    await expect(page.locator(".scope-boundary-label")).toHaveCount(0);
  });

  test("places an infrastructure node in an environment", async ({ page }) => {
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    await addNode(page, "infrastructure", "Node A", { x: 640, y: 200 });
    // The drawing distinguishes the infrastructure node from the Host A
    // deployment node: each card carries its own kind label.
    await expect(card(page, "node").locator(".card-kind")).toHaveText("<<Deployment node>>");
    await expect(card(page, "infrastructure").locator(".card-kind")).toHaveText(
      "<<Infrastructure node>>",
    );
  });

  test("connects infrastructure to a deployment node", async ({ page }) => {
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    await addNode(page, "infrastructure", "Node A", { x: 640, y: 200 });
    await commitArrow(page, "infrastructure", "node");
    // The committed arrow is blank until edited through Properties.
    await expect(arrow(page, "arrow")).toBeVisible();
    const form = properties(page).locator("form");
    const label = form.getByLabel("Label", { exact: true });
    await label.fill("Forwards Protocol B traffic");
    await label.press("Tab");
    // The labelled connection points to Host A. The group's aria-label is
    // React-owned, but Chromium can report a computed name over sibling SVG
    // text while the commit's re-render is still settling (the observed
    // "Node A to Host A200" bleed), so the readback waits for the attribute to
    // hold — same settle guard as archie-8's desktop suite.
    await expect
      .poll(() => arrow(page, "arrow").getAttribute("aria-label"), { timeout: 10000 })
      .toBe("Node A to Host A, Forwards Protocol B traffic");
  });

  test("renames a deployment diagram in place", async ({ page }) => {
    await createDeployment(page, "Environment A");
    await addNode(page, "node", "Test Host", { x: 300, y: 200 });
    await dock(page)
      .getByRole("button", { name: "Environment A", exact: true })
      .click({ button: "right" });
    await expect(menuItem(page, "Rename…")).toBeVisible();
    await menuItem(page, "Rename…").click();
    const title = page
      .getByRole("form", { name: "Diagram properties", exact: true })
      .getByRole("textbox", { name: "Title", exact: true });
    await expect(title).toBeFocused();
    await expect(title).toHaveValue("Environment A");
    await expect(
      page.getByRole("dialog", { name: "Rename deployment diagram", exact: true }),
    ).toHaveCount(0);
    await title.fill("Renamed Environment A");
    await title.press("Tab");
    await expect(heading(page, "Renamed Environment A")).toBeVisible();
    // The navigator lists the new title in place of the old.
    await expect(
      dock(page).getByRole("button", { name: "Environment A", exact: true }),
    ).toHaveCount(0);
    await expect(
      dock(page).getByRole("button", { name: "Renamed Environment A", exact: true }),
    ).toBeVisible();
    // Its node remains on the drawing.
    await dock(page).getByRole("button", { name: "Renamed Environment A", exact: true }).click();
    await expect(heading(page, "Renamed Environment A")).toBeVisible();
    await expect(card(page, "node")).toContainText("Test Host");
  });

  test("deletes an environment's drawing and keeps the other views intact", async ({ page }) => {
    await createDeployment(page, "Environment A");
    await addNode(page, "node", "Test Host", { x: 300, y: 200 });
    await createDeployment(page, "Environment B");
    await addNode(page, "node", "Host A", { x: 300, y: 200 });
    // Deleting the current view races the guard effect's announcement into the
    // same live region (the #13 readback note), so the deletion is proved by
    // the navigator entry itself.
    await dock(page)
      .getByRole("button", { name: "Environment A", exact: true })
      .click({ button: "right" });
    await expect(menuItem(page, "Delete")).toBeVisible();
    await menuItem(page, "Delete").click();
    await expect(
      dock(page).getByRole("button", { name: "Environment A", exact: true }),
    ).toHaveCount(0);
    // Environment B's drawing and its placements are intact. deleteDiagram
    // retires views, not elements, so Host A keeps the model-wide id "node-2"
    // (Environment A's Test Host still owns "node").
    await dock(page).getByRole("button", { name: "Environment B", exact: true }).click();
    await expect(heading(page, "Environment B")).toBeVisible();
    await expect(card(page, "node-2")).toContainText("Host A");
  });
});
