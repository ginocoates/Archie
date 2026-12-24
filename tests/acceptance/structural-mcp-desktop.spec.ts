import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { applyIntent, newModel, type Element } from "@archie/model/context";
import { encodeModel } from "@archie/model/portable";
import { card, heading } from "./support/shared-facts";
import { connect, consent, desktop, inspectModel, tool, type Client } from "./support/local-agent";

const containers = "containers-system-a";
const components = "components-application-c";
const code = "code-component-a";

function fixture() {
  let model = newModel("Structural diagram");
  model.presentation = { ...model.presentation, style: "clean" };
  const place = (
    diagramId: string,
    id: string,
    name: string,
    kind: Element["kind"],
    x: number,
    y: number,
  ) => {
    model = applyIntent(model, {
      type: "addElement",
      diagramId,
      element: { id, name, kind, responsibility: "" },
      position: { x, y },
      focal: false,
    });
  };
  place("context", "system-a", "System A", "system", 220, 150);
  place(containers, "application-c", "Application C", "container", 30, 40);
  place(components, "component-a", "Component A", "component", 130, 160);
  place(code, "interface-c", "Interface C", "interface", 520, 155);
  place("context", "external-system", "External system", "system", 550, 450);
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: components,
    elementId: "external-system",
    position: { x: 320, y: 380 },
  });
  return encodeModel(model);
}
async function stamp(agent: Client) {
  const inspected = await inspectModel(agent);
  return {
    modelId: inspected.modelId,
    diagramId: inspected.activeDrawing!.id,
    inspectionId: inspected.inspectionId,
    revision: inspected.revision,
    navigationGeneration: inspected.navigationGeneration,
  };
}
const head = (page: Page, id: string) =>
  page.locator('svg [data-arrow="' + id + '"] path[marker-end]');
const attrs = (page: Page, id: string) => card(page, id).locator("rect.card").first();
async function seeded(steps: string[][] = []) {
  const run = await desktop(true, fixture());
  try {
    await expect(heading(run.page, "System context")).toBeVisible();
    await drill(run.page, steps);
    await consent(run.app, 1);
    const agent = run.attach();
    await connect(agent);
    return { ...run, agent };
  } catch (error) {
    await run.cleanup();
    throw error;
  }
}
const system = ["system-a", "System A containers"];
const application = ["application-c", "Application C components"];
async function drill(page: Page, steps: string[][]) {
  for (const [id, label] of steps) {
    await card(page, id)
      .locator("rect.card")
      .first()
      .dblclick({ position: { x: 10, y: 12 } });
    await expect(heading(page, label)).toBeVisible();
  }
}
async function inspectDrawing(agent: Client, diagramId: string) {
  const scope = await inspectModel(agent);
  const result = await tool(agent, "archie_inspect_diagram", { modelId: scope.modelId, diagramId });
  return result.result!.structuredContent!;
}
async function undo(page: Page, action: RegExp) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menu", { name: "Edit" }).getByRole("menuitem", { name: action }).click();
}

test("a container is placed at 160 by 80 in one live edit without moving Application C", async () => {
  const refusedRun = await seeded();
  try {
    const wrong = await tool(refusedRun.agent, "archie_add_container", {
      ...(await stamp(refusedRun.agent)),
      name: "Not in context",
      x: 250,
      y: 40,
      width: 160,
      height: 80,
    });
    expect(wrong.result?.isError).toBe(true);
  } finally {
    await refusedRun.cleanup();
  }
  const run = await seeded([system]);
  try {
    const current = await stamp(run.agent);
    expect(current.revision).toBe(0);
    for (const wrongSize of [{ width: 160 }, { width: 20, height: 80 }]) {
      const refused = await tool(run.agent, "archie_add_container", {
        ...current,
        name: "Bad size",
        x: 250,
        y: 40,
        ...wrongSize,
      });
      expect(refused.result?.isError).toBe(true);
      expect((await stamp(run.agent)).revision).toBe(0);
    }
    const placed = await tool(run.agent, "archie_add_container", {
      ...current,
      requestId: "sized-app",
      name: "Application A",
      x: 250,
      y: 40,
      width: 160,
      height: 80,
    });
    expect(placed.result?.structuredContent, JSON.stringify(placed)).toMatchObject({
      elementId: "application-a",
      revision: 1,
      presented: true,
    });
    await expect(attrs(run.page, "application-a")).toHaveAttribute("width", "160");
    await expect(attrs(run.page, "application-a")).toHaveAttribute("height", "80");
    const drawing = await inspectDrawing(run.agent, containers);
    expect(drawing.diagram?.placements).toEqual([
      { element: "application-c", x: 30, y: 40 },
      { element: "application-a", x: 250, y: 40, size: { width: 160, height: 80 } },
    ]);
    await undo(run.page, /Undo Add Application A/);
    await expect(card(run.page, "application-a")).toHaveCount(0);
    await expect(card(run.page, "application-c")).toBeVisible();
  } finally {
    await run.cleanup();
  }
});

test("component placement and a labelled arrow end at Component D", async () => {
  const run = await seeded([system, application]);
  try {
    const placed = await tool(run.agent, "archie_add_component", {
      ...(await stamp(run.agent)),
      name: "Component D",
      x: 535,
      y: 160,
    });
    expect(placed.result?.structuredContent, JSON.stringify(placed)).toMatchObject({
      presented: true,
    });
    const current = await stamp(run.agent);
    const rejected = await tool(run.agent, "archie_add_arrow", {
      ...current,
      source: "component-a",
      target: "interface-c",
      label: "Not on this drawing",
    });
    expect(rejected.result?.isError).toBe(true);
    expect(await inspectDrawing(run.agent, components)).toMatchObject({
      diagram: {
        placements: expect.arrayContaining([
          { element: "external-system", x: 320, y: 380, reference: true },
        ]),
      },
    });
    const rejectedKind = await tool(run.agent, "archie_add_arrow", {
      ...current,
      source: "component-a",
      target: "external-system",
      label: "Wrong endpoint kind",
    });
    expect(rejectedKind.result?.isError).toBe(true);
    expect((await stamp(run.agent)).revision).toBe(current.revision);
    const linked = await tool(run.agent, "archie_add_arrow", {
      ...current,
      source: "component-a",
      target: "component-d",
      label: "Validates input",
    });
    expect(linked.result?.structuredContent, JSON.stringify(linked)).toMatchObject({
      arrowId: "validates-input",
      presented: true,
    });
    await expect(head(run.page, "validates-input")).toHaveAttribute("marker-end", /url/);
    const drawing = await inspectDrawing(run.agent, components);
    expect(drawing).toMatchObject({
      relationships: [{ source: "component-a", target: "component-d", label: "Validates input" }],
    });
    const source = await card(run.page, "component-a").boundingBox();
    const target = await card(run.page, "component-d").boundingBox();
    expect(source!.x).toBeLessThan(target!.x);
    const endpoint = await head(run.page, "validates-input").evaluate((node) => {
      const path = node as SVGPathElement;
      const shape = path.ownerSVGElement!.querySelector<SVGGraphicsElement>(
        '[data-element="component-d"] rect.card',
      )!;
      const end = path.getPointAtLength(path.getTotalLength());
      const point = end
        .matrixTransform(path.getScreenCTM()!)
        .matrixTransform(shape.getScreenCTM()!.inverse());
      const { x, y, height } = shape.getBBox();
      const markerId = path.getAttribute("marker-end")!.slice(5, -1);
      const marker = path.ownerSVGElement!.querySelector<SVGMarkerElement>("#" + markerId)!;
      const tip = marker.querySelector("path")!.getBBox();
      return {
        gapAtTargetLeft: Math.abs(point.x - x),
        withinTargetSide: point.y >= y && point.y <= y + height,
        markerTipOffset: tip.x + tip.width - marker.refX.baseVal.value,
      };
    });
    expect(endpoint.gapAtTargetLeft).toBeLessThan(1);
    expect(endpoint.withinTargetSide).toBe(true);
    // The fixture uses Clean. Its painted marker tip is aligned to the path endpoint.
    expect(endpoint.markerTipOffset).toBe(0);
    await undo(run.page, /Undo Connect Component A to Component D/);
    await expect(head(run.page, "validates-input")).toHaveCount(0);
    await undo(run.page, /Undo Add Component D/);
    await expect(card(run.page, "component-d")).toHaveCount(0);
  } finally {
    await run.cleanup();
  }
});

test("an agent draws Class D implementing Interface C with no repository and two Undo entries", async () => {
  const run = await seeded([system, application, ["component-a", "Component A code"]]);
  try {
    await expect(card(run.page, "interface-c")).toBeVisible();
    const listed = await run.agent.request("tools/list");
    // Pin the current public contract for the first 28 tools.
    // The shared desktop connection fixture separately checks all new names.
    const originalTools = listed.result?.tools?.slice(0, 28);
    expect(createHash("sha256").update(JSON.stringify(originalTools)).digest("hex")).toBe(
      "f1ed56895c2ebf48b024e5c5c8c8d467d4c026f0d14e8e78ffb57d9c6c213a66",
    );
    const placed = await tool(run.agent, "archie_add_class", {
      ...(await stamp(run.agent)),
      name: "Class D",
      x: 130,
      y: 155,
    });
    expect(placed.result?.structuredContent, JSON.stringify(placed)).toMatchObject({
      elementId: "class-d",
      presented: true,
    });
    const current = await stamp(run.agent);
    const inverted = await tool(run.agent, "archie_add_arrow", {
      ...current,
      source: "interface-c",
      target: "class-d",
      label: "Implements",
    });
    expect(inverted.result?.isError).toBe(true);
    const link = await tool(run.agent, "archie_add_arrow", {
      ...current,
      source: "class-d",
      target: "interface-c",
      label: "Implements",
    });
    expect(link.result?.structuredContent, JSON.stringify(link)).toMatchObject({
      arrowId: "implements",
      presented: true,
    });
    await expect(head(run.page, "implements")).toHaveAttribute("marker-end", /url/);
    expect(await inspectDrawing(run.agent, code)).toMatchObject({
      relationships: [{ source: "class-d", target: "interface-c", label: "Implements" }],
    });
    if (process.env.ARCHIE_STRUCTURAL_SCREENSHOT)
      await run.page.screenshot({ path: process.env.ARCHIE_STRUCTURAL_SCREENSHOT });
    await undo(run.page, /Undo Connect Class D to Interface C/);
    await expect(head(run.page, "implements")).toHaveCount(0);
    await expect(card(run.page, "class-d")).toBeVisible();
    await undo(run.page, /Undo Add Class D/);
    await expect(card(run.page, "class-d")).toHaveCount(0);
    await expect(card(run.page, "interface-c")).toBeVisible();
  } finally {
    await run.cleanup();
  }
});
