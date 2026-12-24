import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { applyIntent, newModel } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { card, drawing, heading } from "./support/shared-facts";
import { instance, step } from "./support/remove-depiction";
import { connect, consent, desktop, inspectModel, tool, type Client } from "./support/local-agent";

const names = {
  landscape: "archie_place_landscape_system",
  sequence: "archie_add_sequence_message",
  deployment: "archie_place_deployment_instance",
  preview: "archie_preview_model_deletion",
  confirm: "archie_confirm_model_deletion",
};
const fixture = () => readFile("tests/acceptance/model-deletion.yaml", "utf8");

async function supporting() {
  let model = decodeModel(await fixture());
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: { id: "system-a", kind: "system", name: "System A", responsibility: "" },
    position: { x: 780, y: 450 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "containers-system-a",
    element: { id: "app-a", kind: "container", name: "Application A", responsibility: "" },
    position: { x: 200, y: 200 },
    focal: false,
  });
  model = applyIntent(model, { type: "addLandscape", title: "Landscape A" });
  model = applyIntent(model, { type: "addDynamic", title: "Sequence A", style: "sequence" });
  for (const [elementId, x] of [
    ["system-a", 300],
    ["system-b", 610],
  ] as const) {
    model = applyIntent(model, {
      type: "placeExisting",
      diagramId: "sequence-a",
      elementId,
      position: { x, y: 80 },
    });
  }
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "sequence-a",
    step: { id: "hello", from: "system-b", to: "system-a", label: "Says hello" },
  });
  return encodeModel(model);
}
async function stamp(agent: Client) {
  const inspected = await inspectModel(agent);
  return {
    modelId: inspected.modelId,
    diagramId: inspected.activeDrawing?.id,
    inspectionId: inspected.inspectionId,
    revision: inspected.revision,
    navigationGeneration: inspected.navigationGeneration,
  };
}
async function inspectDrawing(agent: Client, diagramId: string) {
  const { modelId } = await inspectModel(agent);
  return resultOf(await tool(agent, "archie_inspect_diagram", { modelId, diagramId }));
}
function resultOf(reply: Awaited<ReturnType<typeof tool>>) {
  expect(reply.result?.isError, JSON.stringify(reply)).toBeUndefined();
  return reply.result!.structuredContent!;
}
async function connectOn(run: Awaited<ReturnType<typeof desktop>>) {
  await consent(run.app, 1);
  const agent = run.attach();
  await connect(agent);
  return agent;
}
async function undo(page: Page, action: string) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("menu", { name: "Edit" })
    .getByRole("menuitem", { name: action, exact: true })
    .click();
}
async function drill(page: Page, id: string, title: string) {
  await card(page, id).dblclick();
  await expect(heading(page, title)).toBeVisible();
}

test("refer to the same System A identifier at (200,80) on a landscape", async () => {
  const run = await desktop(true, await supporting());
  try {
    await drawing(run.page, "Landscape A");
    const agent = await connectOn(run);
    const scope = await stamp(agent);
    const initial = await inspectDrawing(agent, "context");
    const place = { ...scope, elementId: "system-a", x: 200, y: 80 };
    expect(resultOf(await tool(agent, names.landscape, place))).toMatchObject({
      elementId: "system-a",
      revision: 1,
      presented: true,
    });
    await expect(card(run.page, "system-a")).toContainText("System A");
    expect(await inspectDrawing(agent, "landscape-a")).toMatchObject({
      diagram: { placements: [{ element: "system-a", x: 200, y: 80 }] },
      elements: [{ id: "system-a", name: "System A" }],
    });
    expect((await inspectDrawing(agent, "context")).diagram).toEqual(initial.diagram);
    const duplicate = await tool(agent, names.landscape, {
      ...place,
      ...(await stamp(agent)),
      x: 620,
    });
    expect(duplicate.result?.isError).toBe(true);
    expect((await stamp(agent)).revision).toBe(1);
    await undo(run.page, "Undo Place System A");
    await expect(card(run.page, "system-a")).toHaveCount(0);
    expect((await inspectDrawing(agent, "context")).diagram).toEqual(initial.diagram);
  } finally {
    await run.cleanup();
  }
});

test("append a visible ordered message between existing lifelines only", async () => {
  const run = await desktop(true, await supporting());
  try {
    await drawing(run.page, "Sequence A");
    const agent = await connectOn(run);
    const scope = await stamp(agent);
    const wrong = await tool(agent, names.sequence, {
      ...scope,
      source: "system-a",
      target: "system-d",
      label: "Requests a service",
    });
    expect(wrong.result?.isError).toBe(true);
    const added = resultOf(
      await tool(agent, names.sequence, {
        ...scope,
        source: "system-a",
        target: "system-b",
        label: "Requests a service",
      }),
    );
    expect(added).toMatchObject({ stepId: "requests-a-service", revision: 1, presented: true });
    await expect(step(run.page, "requests-a-service")).toContainText("Requests a service");
    const original = await step(run.page, "hello").boundingBox();
    const message = await step(run.page, "requests-a-service").boundingBox();
    expect(message!.y).toBeGreaterThan(original!.y);
    expect(await inspectDrawing(agent, "sequence-a")).toMatchObject({
      diagram: {
        steps: [
          { id: "hello", from: "system-b", to: "system-a" },
          { id: added.stepId, from: "system-a", to: "system-b", label: "Requests a service" },
        ],
      },
      relationships: [],
    });
    if (process.env.ARCHIE_SEQUENCE_SCREENSHOT)
      await run.page.screenshot({ path: process.env.ARCHIE_SEQUENCE_SCREENSHOT });
    await undo(run.page, "Undo Add step Requests a service");
    await expect(step(run.page, "requests-a-service")).toHaveCount(0);
    await expect(step(run.page, "hello")).toBeVisible();
  } finally {
    await run.cleanup();
  }
});

test("place two replicas on Host A under Environment B, not on its root or Host B", async () => {
  const run = await desktop(true, await supporting());
  try {
    await drawing(run.page, "Environment B");
    const rootAgent = await connectOn(run);
    const place = { elementId: "app-a", hostElementId: "host-a", x: 440, y: 320, count: 2 };
    const parent = await tool(rootAgent, names.deployment, {
      ...(await stamp(rootAgent)),
      ...place,
    });
    expect(parent.result?.isError).toBe(true);
    await drill(run.page, "host-a", "Host A deployment");
    await expect(
      run.page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("button", { name: "Deployment (Environment B)", exact: true }),
    ).toBeVisible();
    const agent = await connectOn(run);
    const scope = await stamp(agent);
    const otherHost = await inspectDrawing(agent, "host-b-deployment");
    for (const patch of [{ hostElementId: "host-b" }, { count: 0 }, { count: 2.5 }]) {
      const wrong = await tool(agent, names.deployment, { ...scope, ...place, ...patch });
      expect(wrong.result?.isError).toBe(true);
      expect((await stamp(agent)).revision).toBe(0);
    }
    const added = resultOf(await tool(agent, names.deployment, { ...scope, ...place }));
    expect(added).toMatchObject({
      instanceId: "application-a-instance",
      revision: 1,
      presented: true,
    });
    await expect(instance(run.page, added.instanceId!)).toContainText("Application A");
    await expect(instance(run.page, added.instanceId!)).toContainText("×2");
    expect(await inspectDrawing(agent, "host-a-deployment")).toMatchObject({
      diagram: {
        instances: expect.arrayContaining([
          { id: added.instanceId, element: "app-a", count: 2, x: 440, y: 320 },
        ]),
      },
    });
    expect((await inspectDrawing(agent, "host-b-deployment")).diagram).toEqual(otherHost.diagram);
    await undo(run.page, "Undo Add instance of Application A");
    await expect(instance(run.page, added.instanceId!)).toHaveCount(0);
  } finally {
    await run.cleanup();
  }
});

test("confirm the exact reviewed model impact once and undo its whole closure", async () => {
  const run = await desktop(true, await fixture());
  try {
    await drill(run.page, "system-b", "System B containers");
    const first = await connectOn(run);
    const second = await connectOn(run);
    const reviewArgs = { ...(await stamp(first)), elementId: "app-b" };
    const scope = await stamp(first);
    expect(
      (await tool(first, names.confirm, { ...scope, token: "unreviewed" })).result?.isError,
    ).toBe(true);
    const preview = resultOf(await tool(first, names.preview, reviewArgs));
    expect(preview).toMatchObject({
      impact: {
        target: { id: "app-b" },
        elements: expect.arrayContaining([{ id: "component-c", label: "Component C" }]),
        views: expect.arrayContaining([
          expect.objectContaining({ id: "view-a", steps: [{ id: "start", label: "Start" }] }),
          expect.objectContaining({
            id: "host-a-deployment",
            instances: expect.arrayContaining([expect.objectContaining({ id: "first-copy" })]),
          }),
        ]),
      },
      deploymentPaths: expect.arrayContaining([
        {
          drawingId: "host-a-deployment",
          path: [
            { id: "environment-b", title: "Environment B" },
            { id: "host-a-deployment", title: "Host A deployment" },
          ],
        },
      ]),
    });
    expect(
      (await tool(second, names.confirm, { ...(await stamp(second)), token: preview.token })).result
        ?.isError,
    ).toBe(true);
    await expect(card(run.page, "app-b")).toBeVisible();
    // Leaving and returning at the same revision must require a new review.
    await drawing(run.page, "View A");
    await drawing(run.page, "System context");
    await drill(run.page, "system-b", "System B containers");
    const returned = await stamp(first);
    expect(returned.revision).toBe(scope.revision);
    expect(
      (await tool(first, names.confirm, { ...returned, token: preview.token })).result?.isError,
    ).toBe(true);
    const earlier = resultOf(await tool(first, names.preview, { ...returned, elementId: "app-b" }));
    const current = resultOf(await tool(first, names.preview, { ...returned, elementId: "app-b" }));
    expect(
      (await tool(first, names.confirm, { ...returned, token: earlier.token })).result?.isError,
    ).toBe(true);
    const args = { ...returned, token: current.token, requestId: "application-b-confirm" };
    const accepted = resultOf(await tool(first, names.confirm, args));
    expect(accepted).toMatchObject({ revision: 1, presented: true });
    expect(resultOf(await tool(first, names.confirm, args))).toEqual(accepted);
    await expect(card(run.page, "app-b")).toHaveCount(0);
    expect((await inspectModel(first)).revision).toBe(1);
    expect((await inspectDrawing(first, "view-a")).diagram).toMatchObject({
      steps: [{ id: "notify" }],
    });
    expect((await inspectDrawing(first, "host-a-deployment")).diagram).toMatchObject({
      instances: [{ id: "independent-copy" }],
    });
    const removed = await tool(first, "archie_inspect_diagram", {
      modelId: scope.modelId,
      diagramId: "component-c-code",
    });
    expect(removed.result?.isError).toBe(true);
    await undo(run.page, "Undo Delete Application B from model");
    await expect(card(run.page, "app-b")).toBeVisible();
    expect(await inspectDrawing(first, "component-c-code")).toMatchObject({
      owner: { id: "component-c" },
    });
    expect((await inspectDrawing(first, "view-a")).diagram).toMatchObject({
      steps: expect.arrayContaining([expect.objectContaining({ id: "start" })]),
    });
    expect((await inspectDrawing(first, "host-a-deployment")).diagram).toMatchObject({
      instances: expect.arrayContaining([expect.objectContaining({ id: "first-copy" })]),
    });
  } finally {
    await run.cleanup();
  }
});

test("a valid imported secondary placement cannot delete the active drawing through MCP", async () => {
  const model = decodeModel(await fixture());
  // This shape is valid on import, though normal editing refuses to
  // place an owner on its own child drawing.
  model.diagrams
    .find((diagram) => diagram.id === "component-c-code")!
    .placements.push({
      element: "component-c",
      x: 600,
      y: 380,
    });
  const run = await desktop(true, encodeModel(model));
  try {
    await drill(run.page, "system-b", "System B containers");
    await drill(run.page, "app-b", "Application B components");
    await drill(run.page, "component-c", "Component C code");
    const agent = await connectOn(run);
    const scope = await stamp(agent);
    const inspected = await inspectDrawing(agent, "component-c-code");
    expect(inspected.diagram?.placements).toEqual(
      expect.arrayContaining([{ element: "component-c", x: 600, y: 380 }]),
    );
    const refused = await tool(agent, names.preview, { ...scope, elementId: "component-c" });
    expect(refused.result?.isError).toBe(true);
    expect(JSON.stringify(refused)).toContain("Review this deletion from the parent drawing");
    expect((await stamp(agent)).revision).toBe(scope.revision);
    expect((await inspectDrawing(agent, "component-c-code")).diagram).toEqual(inspected.diagram);
    await expect(heading(run.page, "Component C code")).toBeVisible();
  } finally {
    await run.cleanup();
  }
});

test("author focal structure, landscape, sequence and deployment over the granted MCP session", async () => {
  test.setTimeout(60000);
  const run = await desktop(true, encodeModel(newModel("MCP authoring")));
  try {
    const { page } = run;
    await expect(heading(page, "System context")).toBeVisible();
    const agent = await connectOn(run);
    const call = async (name: string, args: object) =>
      resultOf(await tool(agent, name, { ...(await stamp(agent)), ...args }));
    const created = await call("archie_add_system", {
      name: "Architecture tool",
      x: 510,
      y: 210,
      focal: true,
    });
    expect(created).toMatchObject({ elementId: "architecture-tool", presented: true });
    await expect(card(page, "architecture-tool")).not.toContainText("External System");
    expect(
      (
        await tool(agent, "archie_add_system", {
          ...(await stamp(agent)),
          name: "Another primary",
          x: 900,
          y: 210,
          focal: true,
        })
      ).result?.isError,
    ).toBe(true);
    await call("archie_add_person", { name: "Author", x: 220, y: 210 });
    await call("archie_add_system", { name: "Identity service", x: 900, y: 210 });
    await call("archie_add_arrow", {
      source: "author",
      target: "architecture-tool",
      label: "Loads drawings",
      protocol: "HTTPS",
    });
    expect(await inspectDrawing(agent, "context")).toMatchObject({
      relationships: [{ label: "Loads drawings", protocol: "HTTPS" }],
    });
    await page.getByRole("button", { name: "Take over", exact: true }).click();
    expect(
      (
        await tool(agent, "archie_create_landscape", {
          ...(await stamp(agent)),
          title: "Not following",
        })
      ).result?.isError,
    ).toBe(true);
    await page.getByRole("button", { name: "Follow", exact: true }).click();
    await call("archie_activate_diagram", { targetDiagramId: "containers-architecture-tool" });
    await call("archie_add_container", {
      name: "Runtime",
      x: 530,
      y: 230,
      technology: "Next.js",
      shape: "browser",
    });
    await call("archie_add_container", {
      name: "Store",
      x: 900,
      y: 230,
      technology: "PostgreSQL",
      shape: "cylinder",
    });
    expect(await inspectDrawing(agent, "containers-architecture-tool")).toMatchObject({
      elements: expect.arrayContaining([
        expect.objectContaining({ id: "runtime", technology: "Next.js", shape: "browser" }),
        expect.objectContaining({ id: "store", technology: "PostgreSQL", shape: "cylinder" }),
      ]),
    });
    await call("archie_activate_diagram", { targetDiagramId: "components-runtime" });
    await call("archie_add_component", {
      name: "Handler",
      x: 520,
      y: 220,
      technology: "TypeScript",
    });
    expect(await inspectDrawing(agent, "components-runtime")).toMatchObject({
      elements: expect.arrayContaining([
        expect.objectContaining({ id: "handler", technology: "TypeScript" }),
      ]),
    });

    const landscape = await call("archie_create_landscape", { title: "Product landscape" });
    expect(landscape).toMatchObject({ createdDiagramId: "product-landscape", presented: true });
    await call("archie_place_landscape_system", { elementId: "architecture-tool", x: 380, y: 220 });
    await expect(card(page, "architecture-tool")).toBeVisible();
    await call("archie_place_landscape_system", { elementId: "identity-service", x: 770, y: 220 });
    await call("archie_add_arrow", {
      source: "architecture-tool",
      target: "identity-service",
      label: "Authenticates accounts",
      protocol: "OIDC",
    });
    expect(await inspectDrawing(agent, "product-landscape")).toMatchObject({
      relationships: [{ label: "Authenticates accounts", protocol: "OIDC" }],
    });

    const sequence = await call("archie_create_sequence", { title: "Save sequence" });
    expect(sequence).toMatchObject({ createdDiagramId: "save-sequence", presented: true });
    const place = { elementId: "author", x: 250, y: 120 };
    await call("archie_place_sequence_participant", place);
    expect(
      (
        await tool(agent, "archie_place_sequence_participant", {
          ...(await stamp(agent)),
          ...place,
        })
      ).result?.isError,
    ).toBe(true);
    await call("archie_place_sequence_participant", { elementId: "runtime", x: 650, y: 120 });
    const message = await call("archie_add_sequence_message", {
      source: "author",
      target: "runtime",
      label: "Saves model",
    });
    await expect(step(page, message.stepId!)).toBeVisible();

    const environment = await call("archie_create_deployment", { title: "Staging environment" });
    expect(environment).toMatchObject({ createdDiagramId: "staging-environment", presented: true });
    const host = await call("archie_add_deployment_node", { name: "Staging node", x: 530, y: 230 });
    expect(host).toMatchObject({ elementId: "staging-node", presented: true });
    await call("archie_add_deployment_node", { name: "Data node", x: 900, y: 230 });
    await call("archie_add_arrow", {
      source: "staging-node",
      target: "data-node",
      label: "Stores revisions",
      protocol: "SQL",
    });
    expect(await inspectDrawing(agent, "staging-environment")).toMatchObject({
      relationships: [{ label: "Stores revisions", protocol: "SQL" }],
    });
    await call("archie_activate_diagram", { targetDiagramId: "deployment-staging-node" });
    const deployed = await call("archie_place_deployment_instance", {
      hostElementId: "staging-node",
      elementId: "runtime",
      count: 2,
      x: 450,
      y: 220,
    });
    await expect(instance(page, deployed.instanceId!)).toContainText("×2");
  } finally {
    await run.cleanup();
  }
});
