import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyIntent, newModel, ownedChildDiagramId, type Model } from "../src/context";
import { encodeModel, decodeModel } from "../src/portable";

const fresh = () => decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
const view = (m: Model, id: string) => m.diagrams.find((d) => d.id === id)!;

test("diagram scope wording does not replace the owner, and a custom title survives owner rename", () => {
  const before = fresh();
  const context = applyIntent(before, {
    type: "setDiagramDetails",
    diagramId: "context",
    title: "Context A",
    scopeText: "Scope A",
  });
  assert.equal(view(context, "context").scopeText, "Scope A");
  assert.equal(view(context, "context").title, "Context A");
  assert.deepEqual(view(context, "context").scope, view(before, "context").scope);
  assert.deepEqual(view(context, "context").placements, view(before, "context").placements);
  const diagramId = "containers-system-b";
  const titled = applyIntent(context, {
    type: "setDiagramDetails",
    diagramId,
    title: "Custom containers",
    scopeText: "Order fulfilment",
  });
  const old = titled.elements.find((e) => e.id === "system-b")!;
  const renamed = applyIntent(titled, {
    type: "editElement",
    diagramId: "context",
    previousId: old.id,
    element: { ...old, name: "New architecture" },
    position: { x: 380, y: 130 },
    focal: true,
  });
  assert.equal(view(renamed, diagramId).title, "Custom containers");
  assert.deepEqual(view(renamed, diagramId).scope, { element: old.id });
  assert.deepEqual(decodeModel(encodeModel(renamed)), renamed);
});

test("relationship pattern is drawing-local and does not reset colour, geometry, or the shared definition", () => {
  const model = fresh();
  const diagramId = "containers-system-b";
  const arrow = model.relationships[0];
  const routes = applyIntent(model, {
    type: "editArrow",
    diagramId,
    arrow,
    layout: { route: "curved", label: { x: 310, y: 140 } },
  });
  const styled = applyIntent(routes, {
    type: "setArrowAppearance",
    diagramId,
    arrowId: arrow.id,
    colour: "#d16b32",
    lineStyle: "dashed",
  });
  assert.deepEqual(view(styled, diagramId).arrowLayouts?.[0], {
    arrow: arrow.id,
    colour: "#d16b32",
    lineStyle: "dashed",
    route: "curved",
    label: { x: 310, y: 140 },
  });
  assert.deepEqual(styled.relationships, routes.relationships);
  assert.deepEqual(
    view(styled, "components-application-a"),
    view(routes, "components-application-a"),
  );
  const reset = applyIntent(styled, {
    type: "setArrowAppearance",
    diagramId,
    arrowId: arrow.id,
    lineStyle: null,
  });
  assert.equal(view(reset, diagramId).arrowLayouts?.[0].lineStyle, undefined);
  assert.equal(view(reset, diagramId).arrowLayouts?.[0].colour, "#d16b32");
  assert.deepEqual(decodeModel(encodeModel(styled)), styled);
});

test("a diagram key stores separate, validated prose keyed by stable notation", () => {
  const before = fresh();
  const diagramId = "landscape-a";
  const key = {
    explanations: { "relationship-dashed": "External connection" },
    notes: ["EXT means external system"],
  } as const;
  const changed = applyIntent(before, {
    type: "setDiagramKey",
    diagramId,
    key: { explanations: key.explanations, notes: [...key.notes] },
  });
  assert.deepEqual(view(changed, diagramId).key, key);
  assert.deepEqual(view(changed, "landscape-b"), view(before, "landscape-b"));
  assert.deepEqual(decodeModel(encodeModel(changed)), changed);
  assert.deepEqual(applyIntent(changed, { type: "setDiagramKey", diagramId, key: null }), before);
  assert.throws(() =>
    applyIntent(before, {
      type: "setDiagramKey",
      diagramId,
      key: { explanations: { "svg:foo": "Not an entry" }, notes: [] },
    } as unknown as Parameters<typeof applyIntent>[1]),
  );
});

function legacyDeployment() {
  const env = applyIntent(fresh(), { type: "addDeployment", title: "Environment B" });
  const host = applyIntent(env, {
    type: "addElement",
    diagramId: "environment-b",
    position: { x: 120, y: 180 },
    focal: false,
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
  });
  delete view(host, "deployment-host-a").scope;
  return host;
}

test("both title commands pin a proven legacy deployment to its owner before renaming", () => {
  const host = legacyDeployment();
  const child = "deployment-host-a";
  assert.equal(ownedChildDiagramId(host, "host-a"), child);
  for (const intent of [
    {
      type: "setDiagramDetails",
      diagramId: child,
      title: "Web hosts",
      scopeText: "Environment detail",
    },
    { type: "renameDiagram", diagramId: child, title: "Web hosts" },
  ] as const) {
    const after = applyIntent(host, intent);
    assert.deepEqual(view(after, child).scope, { element: "host-a" });
    assert.equal(ownedChildDiagramId(after, "host-a"), child);
    assert.equal(view(after, child).customTitle, true);
    const item = after.elements.find((e) => e.id === "host-a")!;
    const newHost = applyIntent(after, {
      type: "editElement",
      diagramId: "environment-b",
      previousId: item.id,
      element: { ...item, name: "Host B" },
      position: { x: 120, y: 180 },
      focal: false,
    });
    assert.equal(view(newHost, child).title, "Web hosts");
  }
});

test("an authored title matching old deployment naming cannot turn a root into an owned child", () => {
  const model = legacyDeployment();
  const diagramId = "deployment-host-a";
  view(model, diagramId).title = "Independent environment";
  assert.equal(ownedChildDiagramId(model, "host-a"), null);
  for (const intent of [
    { type: "setDiagramDetails", diagramId, title: "Host A deployment", scopeText: "" },
    { type: "renameDiagram", diagramId, title: "Host A deployment" },
  ] as const) {
    const renamed = applyIntent(model, intent);
    assert.equal(ownedChildDiagramId(renamed, "host-a"), null);
    assert.equal(view(renamed, diagramId).scope, undefined);
    assert.equal(ownedChildDiagramId(decodeModel(encodeModel(renamed)), "host-a"), null);
  }
});

test("a custom root title matching a genuine legacy child's title cannot orphan the genuine child", () => {
  const model = applyIntent(legacyDeployment(), {
    type: "addDeployment",
    title: "Independent environment",
  });
  const id = "independent-environment";
  const changed = applyIntent(model, {
    type: "renameDiagram",
    diagramId: id,
    title: "Host A deployment",
  });
  assert.equal(ownedChildDiagramId(changed, "host-a"), "deployment-host-a");
  assert.equal(view(changed, id).scope, undefined);
});

test("diagram key visibility round-trips locally, including an explicit hidden choice", () => {
  const before = fresh();
  const diagramId = "context";
  assert.equal(view(before, diagramId).keyVisible, undefined);
  const shown = applyIntent(before, { type: "setDiagramKeyVisibility", diagramId, visible: true });
  const hidden = applyIntent(shown, { type: "setDiagramKeyVisibility", diagramId, visible: false });
  assert.equal(view(shown, diagramId).keyVisible, true);
  assert.equal(view(hidden, diagramId).keyVisible, false);
  assert.deepEqual(view(hidden, diagramId).key, view(before, diagramId).key);
  assert.deepEqual(view(hidden, "landscape-b"), view(before, "landscape-b"));
  assert.deepEqual(decodeModel(encodeModel(shown)), shown);
  assert.deepEqual(decodeModel(encodeModel(hidden)), hidden);
});

test("title block visibility and position round-trip independently of diagram metadata", () => {
  const before = newModel("Portable model");
  const diagramId = before.diagrams[0]!.id;
  const positioned = applyIntent(before, {
    type: "setDiagramTitleBlock",
    diagramId,
    position: { x: -50, y: 920 },
    visible: false,
  });
  const reopened = decodeModel(encodeModel(positioned));
  assert.deepEqual(reopened.diagrams[0]?.titleBlockPosition, { x: -50, y: 920 });
  assert.equal(reopened.diagrams[0]?.titleBlockVisible, false);
  assert.equal(reopened.diagrams[0]?.title, before.diagrams[0]?.title);
  const restored = applyIntent(reopened, {
    type: "setDiagramTitleBlock",
    diagramId,
    position: null,
    visible: true,
  });
  assert.equal(restored.diagrams[0]?.titleBlockPosition, undefined);
  assert.equal(restored.diagrams[0]?.titleBlockVisible, true);
});
