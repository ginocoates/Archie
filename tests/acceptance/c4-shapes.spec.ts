import { addDiagramKey } from "./support/diagram-annotation";
// Ticket #54 (C4 container silhouettes) — web surface. The desktop surface is
// covered by c4-shapes-desktop.spec.ts; both drive the same
// @archie/editor, so the assertions below pin the shared rendering contract.
import { expect, test, type Page } from "@playwright/test";
import { expectPaddedShapeText } from "./support/shape-text-padding";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
});

// Same deterministic tree walk as the Docked Studio suite: expand closed
// branches, then click the titled entry.
async function openDiagram(page: Page, title: string) {
  const tree = page.getByRole("complementary", { name: "Model navigator" });
  await expect(tree.getByRole("button").first()).toBeVisible();
  const entry = tree.getByRole("button", { name: title, exact: true }).first();
  for (let i = 0; i < 10 && !(await entry.isVisible()); i++) {
    const closed = tree.locator('button[aria-expanded="false"]');
    if ((await closed.count()) === 0) break;
    await closed.first().click();
  }
  await entry.click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
}

test("context diagram renders person and system cards", async ({ page }) => {
  await expect(page.locator('[data-element="shopper"]')).toBeVisible();
  // Person silhouette: a circular head seated on a rounded body (C4),
  // not a plain box or a corner glyph.
  await expect(page.locator('[data-element="shopper"] circle')).toHaveCount(1);
  await expect(page.locator('[data-element="shopper"] rect.card')).toHaveCount(1);
  await expect(page.locator('[data-element="shopper"] .card-kind')).toHaveText("<<Person>>");
  await expect(page.locator('[data-element="shop"] .card-kind')).toHaveText("<<System>>");
  await expect(page.locator('[data-element="payments"] .card-kind')).toHaveText(
    "<<External System>>",
  );
});

test("container diagram renders every C4 silhouette with its role", async ({ page }) => {
  await openDiagram(page, "Shop platform containers");
  const shapes: [string, string][] = [
    ["web-ui", "browser"],
    ["api", "shell"],
    ["assets", "folder"],
    ["orders-db", "cylinder"],
    ["media-store", "bucket"],
    ["legacy-job", "box"],
  ];
  for (const [id, shape] of shapes) {
    await expect(page.locator('[data-element="' + id + '"]')).toHaveAttribute("data-shape", shape);
  }
  await expect(page.locator('[data-element="web-ui"] .card-kind')).toHaveText(
    "<<Single-page application>>",
  );
  await expect(page.locator('[data-element="api"] .card-kind')).toHaveText(
    "<<Server application>>",
  );
  await expect(page.locator('[data-element="assets"] .card-kind')).toHaveText("<<Static files>>");
  await expect(page.locator('[data-element="orders-db"] .card-kind')).toHaveText("<<Database>>");
  await expect(page.locator('[data-element="media-store"] .card-kind')).toHaveText(
    "<<Object store>>",
  );
  await expect(page.locator('[data-element="legacy-job"] .card-kind')).toHaveText("<<Container>>");
});

test("the longest type annotation stays on its card at the largest font size", async ({ page }) => {
  await openDiagram(page, "Shop platform containers");
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font Size", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "20 px", exact: true }).click();
  const shape = page.locator('[data-element="web-ui"]');
  const kind = shape.locator(".card-kind");
  await expect(kind).toHaveCSS("font-size", "17.5px");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const fits = await shape.evaluate((group) => {
    const body = group.querySelector(".card")!.getBoundingClientRect();
    const type = group.querySelector(".card-kind")!.getBoundingClientRect();
    return type.left >= body.left && type.right <= body.right;
  });
  expect(fits).toBe(true);
});

test("shape text has vertical clearance around chrome and wrapped lines", async ({ page }) => {
  await expectPaddedShapeText(page, "shop");
  await expectPaddedShapeText(page, "shopper", "circle.card");
  await openDiagram(page, "Shop platform containers");
  for (const [id, chrome] of [
    ["web-ui", "path.shape-chrome"],
    ["api", "path.shape-chrome"],
    ["assets", undefined],
    ["orders-db", ".cylinder-seam"],
    ["media-store", ".cylinder-seam"],
    ["analytics", undefined],
  ] as const)
    await expectPaddedShapeText(page, id, chrome);

  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font", exact: true }).click();
  await page.getByRole("menuitem", { name: "Font Size", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "20 px", exact: true }).click();
  await expect(page.locator('[data-element="web-ui"] .card-name').first()).toHaveCSS(
    "font-size",
    "20px",
  );
  for (const [id, chrome] of [
    ["web-ui", "path.shape-chrome"],
    ["orders-db", ".cylinder-seam"],
    ["analytics", undefined],
  ] as const)
    await expectPaddedShapeText(page, id, chrome);
});

test("all shape text lines share the silhouette's horizontal centre", async ({ page }) => {
  await openDiagram(page, "Shop platform containers");
  for (const id of ["web-ui", "orders-db", "media-store", "legacy-job", "analytics"]) {
    const card = page.locator('[data-element="' + id + '"]');
    const text = card.locator("text").first();
    await expect(text).toHaveAttribute("text-anchor", "middle");
    const geometry = await card.evaluate((group: SVGGraphicsElement) => {
      const body = group.querySelector<SVGGraphicsElement>(".card")!.getBBox();
      return {
        centre: body.x + body.width / 2,
        anchors: Array.from(group.querySelectorAll("text tspan"), (line) =>
          Number(line.getAttribute("x")),
        ),
      };
    });
    expect(geometry.anchors.length).toBeGreaterThan(1);
    for (const anchor of geometry.anchors) expect(anchor).toBeCloseTo(geometry.centre);
  }
  await expect(page.locator('[data-ghost="shopper"] .card-kind')).toHaveText("<<Person>>");
  await expect(page.locator('[data-ghost="shopper"] text')).toHaveAttribute(
    "text-anchor",
    "middle",
  );
});

test("browser and shell silhouettes carry their window chrome", async ({ page }) => {
  await openDiagram(page, "Shop platform containers");
  // Browser: a title bar plus three window dots above it. The bar is a
  // path.shape-chrome; the dots sit inside a g.shape-chrome.
  await expect(page.locator('[data-element="web-ui"] path.shape-chrome')).toHaveCount(1); // bar
  await expect(page.locator('[data-element="web-ui"] .shape-chrome circle')).toHaveCount(3);
  // Shell: the ">_" prompt glyph, no bar and no dots.
  await expect(page.locator('[data-element="api"] path.shape-chrome')).toHaveCount(1);
  await expect(page.locator('[data-element="api"] .shape-chrome circle')).toHaveCount(0);
  // Folder: a body rect plus a tab path; bucket: a rim ellipse plus a tapered body.
  await expect(page.locator('[data-element="assets"] rect.card')).toHaveCount(1);
  await expect(page.locator('[data-element="assets"] path.card')).toHaveCount(1);
  await expect(page.locator('[data-element="media-store"] ellipse')).toHaveCount(1);
});

test("scope boundary groups containers and leaves the person outside", async ({ page }) => {
  await openDiagram(page, "Warehouse containers");
  await expect(page.locator(".scope-boundary-rect")).toBeVisible();
  // The person (warehouse-staff) sits outside the boundary; the owned
  // containers (scanner-ui, stock-db) sit inside it. Compare screen boxes:
  // both move together with viewport scroll, so edges are scroll-safe.
  const layout = await page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    return {
      boundary: box(".scope-boundary-rect"),
      staff: box('[data-element="warehouse-staff"]'),
      scanner: box('[data-element="scanner-ui"]'),
      stock: box('[data-element="stock-db"]'),
    };
  });
  expect(layout.boundary).not.toBeNull();
  expect(layout.staff).not.toBeNull();
  expect(layout.scanner).not.toBeNull();
  expect(layout.stock).not.toBeNull();
  // Person fully outside on the left.
  expect(layout.staff!.right).toBeLessThan(layout.boundary!.left);
  // Containers fully inside.
  expect(layout.scanner!.left).toBeGreaterThan(layout.boundary!.left);
  expect(layout.scanner!.right).toBeLessThan(layout.boundary!.right);
  expect(layout.stock!.left).toBeGreaterThan(layout.boundary!.left);
  expect(layout.stock!.right).toBeLessThan(layout.boundary!.right);
});

test("long container names wrap onto multiple lines", async ({ page }) => {
  await openDiagram(page, "Shop platform containers");
  // "Real-time analytics pipeline" exceeds the 19-column wrap width, so the
  // name renders as two tspans instead of one overflowing line.
  const name = page.locator('[data-element="analytics"] .card-name');
  await expect(name).toHaveCount(2);
  await expect(name.first()).toHaveText("Real-time analytics");
  await expect(name.nth(1)).toHaveText("pipeline");
});

test("names are visually prioritised over kind and technology", async ({ page }) => {
  await openDiagram(page, "Shop platform containers");
  const name = page.locator('[data-element="api"] .card-name').first();
  const kind = page.locator('[data-element="api"] .card-kind');
  const tech = page.locator('[data-element="api"] .card-tech');
  await expect(name).toHaveCSS("font-weight", "700");
  await expect(kind).toHaveCSS("font-weight", "400");
  await expect(tech).toHaveCSS("font-weight", "400");
});

test("diagram key shows the container silhouettes", async ({ page }) => {
  await openDiagram(page, "Shop platform containers");
  await addDiagramKey(page);
  const key = page.getByRole("region", { name: "Diagram key" });
  await expect(key).toBeVisible();
  for (const label of [
    "Browser",
    "Server application",
    "Static files",
    "Database",
    "Object store",
    "Software system",
    "Container",
    "Scope boundary",
  ]) {
    await expect(key.getByText(label, { exact: true })).toBeVisible();
  }
});

test("shape palette buttons carry their silhouette glyph", async ({ page }) => {
  // Palette shapes show the same silhouette vocabulary as the canvas and key.
  for (const name of ["Person", "Software system", "Arrow"]) {
    await expect(page.getByRole("button", { name, exact: true }).locator("svg")).toBeVisible();
  }
  await openDiagram(page, "Shop platform containers");
  for (const name of ["Container", "Database"]) {
    await expect(page.getByRole("button", { name, exact: true }).locator("svg")).toBeVisible();
  }
  // "Place existing…" is an action, not a shape: no glyph.
  await expect(page.getByRole("button", { name: "Place existing…" }).locator("svg")).toHaveCount(0);
});

test("Properties keeps entity kind fixed but still offers container silhouettes", async ({
  page,
}) => {
  await openDiagram(page, "Shop platform containers");
  await page.locator('[data-element="api"]').press("Enter");
  const inspector = page.locator(".properties");
  await expect(inspector.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
  await expect(inspector.getByRole("combobox", { name: "Kind", exact: true })).toHaveCount(0);
  await expect(inspector.getByRole("combobox", { name: "Shape", exact: true })).toHaveValue(
    "shell",
  );
});

test("inspector shape select changes the rendered silhouette", async ({ page }) => {
  await openDiagram(page, "Shop platform containers");
  await page.locator('[data-element="orders-db"]').click(); // select the cylinder
  // The properties form holds several selects; the shape one is the only
  // select offering the bucket option value.
  await page
    .locator("aside.properties select")
    .filter({ has: page.locator('option[value="bucket"]') })
    .selectOption("bucket");
  await expect(page.locator('[data-element="orders-db"]')).toHaveAttribute("data-shape", "bucket");
});

test("Properties can align the selected depiction left or right and undo the change", async ({
  page,
}) => {
  await openDiagram(page, "Shop platform containers");
  const shape = page.locator('[data-element="api"]');
  const text = shape.locator("text").first();
  const inspector = page.getByRole("complementary", { name: "Model navigator" });
  await shape.press("Enter");
  const alignment = inspector.getByRole("combobox", { name: "Text alignment", exact: true });
  await expect(alignment).toHaveValue("center");
  for (const [option, anchor] of [
    ["left", "start"],
    ["right", "end"],
  ]) {
    await alignment.selectOption(option);
    await expect(text).toHaveAttribute("text-anchor", anchor);
    await expect(alignment).toHaveValue(option);
  }
  // The change follows this depiction, not every shape on the drawing.
  await expect(page.locator('[data-element="web-ui"] text').first()).toHaveAttribute(
    "text-anchor",
    "middle",
  );
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo / }).click();
  await expect(text).toHaveAttribute("text-anchor", "start");
});

test("shape descriptions are smaller than names and visibly clear the annotation", async ({
  page,
}) => {
  await openDiagram(page, "Shop platform containers");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const shape = page.locator('[data-element="api"]');
  const name = shape.locator(".card-name").first();
  const description = shape.locator(".card-description").first();
  await expect(name).toHaveCSS("font-size", "16px");
  await expect(description).toHaveCSS("font-size", "14px");
  const annotation = await shape.locator(".card-kind").boundingBox();
  const descriptionBox = await description.boundingBox();
  expect(descriptionBox!.y - (annotation!.y + annotation!.height)).toBeGreaterThanOrEqual(8);
});
