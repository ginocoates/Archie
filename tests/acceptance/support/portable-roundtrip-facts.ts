import { expect, type Page } from "@playwright/test";
import type { Model } from "@archie/model/context";
import { card, drawing, heading, properties } from "./shared-facts";

export function assertPortableFacts(model: Model) {
  expect([...new Set(model.diagrams.map(({ kind }) => kind))].sort()).toEqual([
    "code",
    "component",
    "container",
    "context",
    "deployment",
    "dynamic",
    "landscape",
  ]);
  const diagram = (id: string) => model.diagrams.find((d) => d.id === id);
  const rel = (id: string) => model.relationships.find((r) => r.id === id);
  expect(model.theme).toBe("archie-charcoal-amber-1");
  expect(diagram("context")?.relationships).toEqual(["context-summary", "delivery-status"]);
  expect(rel("sends-input")).toMatchObject({
    source: "person-a",
    target: "application-c",
    label: "Sends input",
    parent: { arrow: "context-summary" },
  });
  expect(rel("writes-data")).toMatchObject({
    source: "application-a",
    target: "store-a",
    label: "Writes data",
    protocol: "SQL/TLS",
  });
  expect(diagram("containers-system-a")?.placements).toContainEqual({
    element: "application-c",
    x: 40,
    y: 60,
    size: { width: 180, height: 80 },
  });
  expect(diagram("containers-system-a")?.arrowLayouts).toEqual([
    { arrow: "sends-input", route: "curved", label: { x: -92, y: 30 } },
  ]);
  expect(diagram("components-application-a")?.scope?.element).toBe("application-a");
  expect(rel("named-interface")?.label).toBe("Calls Interface B");
  expect(diagram("code-component-b")?.scope?.element).toBe("component-b");
  expect(rel("implements")).toMatchObject({
    source: "class-d",
    target: "interface-b",
    label: "Implements",
  });
  expect(model.elements.find(({ id }) => id === "class-d")?.responsibility).toBe(
    "apply(value): Result",
  );
  expect(diagram("landscape-a")?.notes?.[0].text).toBe("Review in June");
  expect(diagram("landscape-a")?.visualGroups?.[0].label).toBe("Group B");
  expect(diagram("landscape-a")?.key?.explanations["fill-ec861e"]).toBe("Orange = reviewed");
  expect(rel("unlabelled")?.label).toBe("");
  expect(diagram("view-a")?.style).toBe("numbered");
  expect(diagram("view-a")?.steps?.map(({ label }) => label)).toEqual(["Start", "Finish"]);
  expect(diagram("view-a")?.placements[0].fill).toBe("#ec861e");
  expect(diagram("view-b")?.style).toBe("sequence");
  expect(diagram("view-b")?.steps?.map(({ label }) => label)).toEqual(["Check input", "Accept"]);
  expect(diagram("view-b")?.placements[0].fill).toBeUndefined();
  expect(diagram("test-host-deployment")?.instances?.[0]).toMatchObject({
    element: "application-a",
    count: 1,
  });
  expect(diagram("host-a-deployment")?.instances?.[0]).toMatchObject({
    element: "application-a",
    count: 4,
  });
  const ids = new Set(model.elements.map(({ id }) => id));
  for (const r of model.relationships) {
    expect(ids.has(r.source) && ids.has(r.target)).toBe(true);
    if (r.parent) expect(rel(r.parent.arrow)).toBeDefined();
  }
  for (const d of model.diagrams) {
    for (const p of [...d.placements, ...(d.instances ?? [])])
      expect(ids.has(p.element)).toBe(true);
    for (const s of d.steps ?? []) expect(ids.has(s.from) && ids.has(s.to)).toBe(true);
  }
}

export async function inspectRenderedModel(page: Page) {
  await expect(heading(page, "System context")).toBeVisible();
  await expect(page.locator('[data-arrow="context-summary"]')).toContainText("Uses the system");
  await expect(page.locator('[data-arrow="delivery-status"]')).toContainText("Requests status");
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
  await expect(card(page, "application-c").locator(".card")).toHaveAttribute("width", "180");
  const cardFace = card(page, "application-c").locator(".card");
  // The portable height is the authored minimum (checked separately).
  // The painted box must also accommodate every populated text line.
  await expect(cardFace).toHaveAttribute("height", "100");
  await expect(page.locator('[data-arrow="sends-input"]')).toContainText("Sends input");
  await expect(page.locator('[data-arrow="writes-data"]')).toContainText("Writes data");
  await card(page, "application-a").dblclick();
  await expect(heading(page, "Application A components")).toBeVisible();
  await expect(page.locator('[data-arrow="named-interface"]')).toContainText("Calls Interface B");
  await card(page, "component-b").dblclick();
  await expect(heading(page, "Component B code")).toBeVisible();
  await expect(card(page, "class-d")).toContainText("apply(value): Result");
  await expect(page.locator('[data-arrow="implements"]')).toContainText("Implements");

  await drawing(page, "Landscape A");
  await expect(page.locator('[data-group-header="group-b"]')).toContainText("Group B");
  await expect(page.locator("svg.drawing").getByText("Review in June")).toBeVisible();
  await viewPanel(page, "Diagram key");
  await expect(page.getByRole("region", { name: "Diagram key" })).toContainText(
    "Orange = reviewed",
  );
  await viewPanel(page, "Diagram lint");
  await expect(
    page.locator('[data-lint-rule="relationship-label"][data-lint-target="unlabelled"]'),
  ).toContainText("System A to System B");

  await drawing(page, "View A");
  await expect(page.locator("[data-step] .arrow-label")).toHaveText(["Start", "Finish"]);
  await expect(card(page, "application-a").locator(".card")).toHaveCSS("fill", "rgb(236, 134, 30)");
  await drawing(page, "View B");
  await expect(page.locator("svg .lifeline")).toHaveCount(2);
  await expect(page.locator("[data-step] .arrow-label")).toHaveText(["Check input", "Accept"]);
  await expect(card(page, "application-a").locator(".card")).not.toHaveCSS(
    "fill",
    "rgb(236, 134, 30)",
  );

  await drawing(page, "Environment A");
  await card(page, "test-host").dblclick();
  await expect(heading(page, "Test Host")).toBeVisible();
  await expect(page.locator('[data-instance="replica-test"]')).toHaveAttribute(
    "data-element",
    "application-a",
  );
  await drawing(page, "Environment B");
  await card(page, "host-a").dblclick();
  await expect(heading(page, "Host A")).toBeVisible();
  await expect(page.locator('[data-instance="replica-host-a"]')).toHaveAttribute(
    "data-element",
    "application-a",
  );
  await expect(page.locator('[data-instance="replica-host-a"]')).toContainText("×4");
}

async function viewPanel(page: Page, name: string) {
  if (await page.getByRole("region", { name, exact: true }).isVisible()) return;
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name, exact: true }).press("Enter");
  await page.keyboard.press("Escape");
}

export async function renameApplicationB(page: Page) {
  await drawing(page, "System context");
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
  await card(page, "container-b").press("Enter");
  await properties(page)
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Renamed Application B");
  await properties(page).getByLabel("Name", { exact: true }).press("Tab");
  await expect(card(page, "container-b")).toContainText("Renamed Application B");
}
