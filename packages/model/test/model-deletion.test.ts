import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyIntent } from "../src/context";
import { prepareModelDeletion } from "../src/deletion";
import { decodeModel, encodeModel } from "../src/portable";
import { EditHistory } from "../src/history";

const fixture = () =>
  decodeModel(
    readFileSync(new URL("../../../tests/acceptance/model-deletion.yaml", import.meta.url)),
  );

test("previewing a system enumerates its actual descendants and affected drawings without writing", () => {
  const model = fixture();
  const unchanged = encodeModel(model);
  const { impact } = prepareModelDeletion(model, "context", "system-b");
  assert.equal(encodeModel(model), unchanged);
  assert.equal(impact.target.id, "system-b");
  assert.deepEqual(
    impact.elements.map((element) => element.id),
    ["system-b", "app-b", "component-c", "class-c"],
  );
  assert.deepEqual(
    impact.drawings.map((view) => view.id),
    ["containers-system-b", "app-b-components", "component-c-code"],
  );
  assert.deepEqual(
    impact.relationships.map((rel) => rel.id),
    ["overview", "app-link"],
  );
  assert.deepEqual(impact.views.find((view) => view.id === "view-a")?.steps, [
    { id: "start", label: "Start" },
  ]);
  assert.deepEqual(
    impact.views.find((view) => view.id === "host-a-deployment")?.instances.map((item) => item.id),
    ["first-copy"],
  );
});

test("container retirement keeps the parent, unrelated references, and shared external definitions", () => {
  const model = fixture();
  const { model: after } = prepareModelDeletion(model, "containers-system-b", "app-b");
  assert.deepEqual(
    after.elements.map((e) => e.id),
    model.elements
      .filter((e) => !["app-b", "component-c", "class-c"].includes(e.id))
      .map((e) => e.id),
  );
  assert.ok(after.diagrams.some((d) => d.id === "containers-system-b"));
  assert.equal(after.focalSystem, "system-b");
  assert.ok(after.relationships.some((rel) => rel.id === "overview"));
  assert.ok(!after.relationships.some((rel) => rel.id === "app-link"));
  assert.deepEqual(
    after.diagrams.find((d) => d.id === "view-a")?.steps?.map((s) => s.label),
    ["Respond"],
  );
  assert.deepEqual(
    after.diagrams.find((d) => d.id === "host-a-deployment")?.instances?.map((i) => i.id),
    ["independent-copy"],
  );
  assert.ok(after.elements.some((e) => e.id === "external-ref"));
  assert.deepEqual(decodeModel(encodeModel(after)), after);
});

test("deleting a reviewed system is one history entry and Undo restores every authored detail", () => {
  const before = fixture();
  const { model } = prepareModelDeletion(before, "context", "system-b");
  assert.equal(model.focalSystem, null);
  assert.ok(!model.diagrams.some((d) => d.id === "containers-system-b"));
  assert.ok(!model.relationships.some((rel) => rel.id === "overview" || rel.id === "app-link"));
  assert.deepEqual(
    model.diagrams.find((d) => d.id === "view-a")?.steps?.map((s) => s.label),
    ["Respond"],
  );
  assert.deepEqual(
    model.diagrams.find((d) => d.id === "host-a-deployment")?.instances?.map((i) => i.id),
    ["independent-copy"],
  );
  const history = new EditHistory();
  history.record("Delete System B from model", before, model);
  const restored = history.undo()?.before;
  assert.deepEqual(restored, before);
  assert.deepEqual(restored?.diagrams.find((d) => d.id === "containers-system-b")?.placements[0], {
    element: "app-b",
    x: 40,
    y: 60,
    fill: "#156ee6",
  });
  assert.deepEqual(restored?.relationships.find((rel) => rel.id === "app-link")?.parent, {
    arrow: "overview",
  });
  assert.equal(history.undo(), undefined);
  assert.deepEqual(history.redo()?.after, model);
});

test("a surviving linked relationship loses its removed parent grouping, not its identity", () => {
  const before = fixture();
  const original = before.relationships.find((rel) => rel.id === "notify-link")!;
  original.parent = { arrow: "overview" };
  const { model, impact } = prepareModelDeletion(before, "context", "system-b");
  assert.ok(
    model.relationships.some((rel) => rel.id === "notify-link" && rel.parent === undefined),
  );
  assert.deepEqual(
    impact.ungrouped.map((rel) => rel.id),
    ["notify-link"],
  );
});

test("requires an actual depiction in the requested drawing; ghost and replica IDs do not qualify", () => {
  const before = fixture();
  for (const [diagram, target] of [
    ["miss", "person-a"],
    ["containers-system-b", "person-a"],
    ["host-a-deployment", "app-b"],
    ["host-a-deployment", "first-copy"],
  ]) {
    assert.throws(() => prepareModelDeletion(before, diagram, target));
  }
});

test("equal reviewed names stay distinguishable without changing stored names", () => {
  const model = fixture();
  model.relationships.find((edge) => edge.id === "app-link")!.label = "Uses";
  model.diagrams.find((view) => view.id === "app-b-components")!.title = "System B containers";
  model.elements.find((element) => element.id === "external-ref")!.name = "System B";
  const { impact } = prepareModelDeletion(model, "context", "system-b");
  assert.equal(impact.target.label, "System B (system-b)");
  assert.deepEqual(
    impact.relationships.map((edge) => edge.label),
    ["Uses (overview)", "Uses (app-link)"],
  );
  assert.equal(impact.drawings[0]?.label, "System B containers (containers-system-b)");
  assert.equal(impact.drawings[1]?.label, "System B containers (app-b-components)");
  assert.equal(model.relationships.find((edge) => edge.id === "app-link")?.label, "Uses");
});

test("removing a scope does not retire a container borrowed from another system", () => {
  let before = applyIntent(fixture(), {
    type: "expandElement",
    diagramId: "context",
    elementId: "system-d",
  });
  before = applyIntent(before, {
    type: "addElement",
    diagramId: "containers-system-d",
    element: { id: "app-d", kind: "container", name: "Application D", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  before = applyIntent(before, {
    type: "placeExisting",
    diagramId: "containers-system-b",
    elementId: "app-d",
    position: { x: 500, y: 120 },
  });
  const { model, impact } = prepareModelDeletion(before, "context", "system-b");
  assert.ok(model.elements.some(({ id }) => id === "app-d"));
  assert.ok(model.diagrams.some(({ id }) => id === "components-app-d"));
  assert.ok(!impact.elements.some(({ id }) => id === "app-d"));
});
