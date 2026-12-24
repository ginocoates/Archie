import test from "node:test";
import assert from "node:assert/strict";
import {
  applyIntent,
  canRelocateComponent,
  canRemoveDepiction,
  newModel,
  parentDiagramId,
  placementHomeId,
  previewComponentRelocation,
} from "../src/context";
import { describeIntent, EditHistory } from "../src/history";
import { decodeModel, encodeModel } from "../src/portable";
import type { Intent, Model } from "../src/types";

const move: Extract<Intent, { type: "relocateComponent" }> = {
  type: "relocateComponent",
  diagramId: "components-application-c",
  componentId: "component-c",
  targetContainerId: "application-d",
};
const find = (model: Model, id: string) => model.diagrams.find((view) => view.id === id)!;

function fixture() {
  let model = newModel("Relocation");
  function add(
    diagramId: string,
    id: string,
    name: string,
    kind: "system" | "container" | "component" | "class",
    x: number,
  ) {
    model = applyIntent(model, {
      type: "addElement",
      diagramId,
      element: { id, name, kind, responsibility: "" },
      position: { x, y: 120 },
      focal: false,
    });
  }
  add("context", "system-a", "System A", "system", 200);
  add("containers-system-a", "application-c", "Application C", "container", 100);
  add("containers-system-a", "application-d", "Application D", "container", 420);
  add("containers-system-a", "data-store-b", "Data Store B", "container", 740);
  add("components-application-c", "component-c", "Component C", "component", 130);
  add("components-application-c", "component-old", "Source peer", "component", 480);
  add("components-application-d", "component-d", "Component D", "component", 180);
  add("code-component-c", "class-c", "Class C", "class", 110);
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: move.diagramId,
    elementId: "component-d",
    position: { x: 760, y: 120 },
  });
  model = applyIntent(model, { type: "addDynamic", title: "View A", style: "numbered" });
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: "view-a",
    elementId: move.componentId,
    position: { x: 150, y: 120 },
  });
  for (const [diagramId, arrow] of [
    [
      "containers-system-a",
      { id: "summary", source: "application-c", target: "data-store-b", label: "Writes data" },
    ],
    [
      move.diagramId,
      {
        id: "collaborates",
        source: "component-c",
        target: "component-d",
        label: "Calls collaborator",
      },
    ],
    [
      move.diagramId,
      {
        id: "detail",
        source: "component-c",
        target: "data-store-b",
        label: "Writes to Data Store B",
        parent: { arrow: "summary" },
      },
    ],
    [
      "code-component-c",
      { id: "code-peer", source: "class-c", target: "component-old", label: "Uses source peer" },
    ],
  ] satisfies [string, Extract<Intent, { type: "addArrow" }>["arrow"]][]) {
    model = applyIntent(model, { type: "addArrow", diagramId, arrow });
  }
  return model;
}

test("relocation preserves the component identity, code scope, shared use and architectural links", () => {
  const before = fixture();
  const preview = previewComponentRelocation(before, move);
  const after = applyIntent(before, move);
  assert.deepEqual(preview.model, after);
  assert.equal(preview.targetId, "components-application-d");
  assert.equal(parentDiagramId(after, "code-component-c"), preview.targetId);
  assert.ok(
    !find(after, move.diagramId).placements.some(({ element }) => element === move.componentId),
  );
  assert.ok(
    find(after, preview.targetId).placements.some(({ element }) => element === move.componentId),
  );
  assert.deepEqual(after.elements, before.elements);
  assert.deepEqual(after.relationships, before.relationships);
  assert.deepEqual(find(after, "view-a"), find(before, "view-a"));
  assert.deepEqual(
    find(after, "code-component-c").placements,
    find(before, "code-component-c").placements,
  );
  assert.deepEqual(find(after, preview.targetId).relationships, ["collaborates", "detail"]);
  assert.equal(
    parentDiagramId(decodeModel(encodeModel(after)), "code-component-c"),
    preview.targetId,
  );
});

test("relocation identifies affected grouping and code depictions; one undo restores the original snapshot", () => {
  const before = fixture();
  const preview = previewComponentRelocation(before, move);
  assert.ok(
    preview.impacts.some(
      (item) => item.kind === "parent-group" && item.relationshipId === "detail",
    ),
  );
  assert.ok(
    preview.impacts.some(
      (item) =>
        item.kind === "not-drawn" &&
        item.diagramId === "code-component-c" &&
        item.relationshipId === "code-peer",
    ),
  );
  const history = new EditHistory();
  history.record(describeIntent(before, move), before, preview.model);
  assert.equal(history.undoLabel, "Move Component C");
  assert.deepEqual(history.undo()?.before, before);
  assert.deepEqual(history.redo()?.after, preview.model);
});

test("deleting another view does not sweep an undrawn relocated relationship", () => {
  const moved = applyIntent(fixture(), move);
  const before = applyIntent(moved, { type: "addLandscape", title: "Spare landscape" });
  const after = applyIntent(before, { type: "deleteDiagram", diagramId: "spare-landscape" });
  assert.deepEqual(after.relationships, moved.relationships);
});

test("relocation adopts an existing depiction, avoids duplicates, and rejects a non-owner source", () => {
  let before = applyIntent(fixture(), {
    type: "placeExisting",
    diagramId: "components-application-d",
    elementId: "component-c",
    position: { x: 600, y: 80 },
  });
  find(before, "components-application-d").relationships.push("collaborates");
  before = decodeModel(encodeModel(before));
  const result = previewComponentRelocation(before, move);
  assert.deepEqual(
    find(result.model, result.targetId).placements.find((p) => p.element === "component-c"),
    {
      element: "component-c",
      x: 600,
      y: 80,
    },
  );
  assert.equal(
    find(result.model, result.targetId).relationships.filter((id) => id === "collaborates").length,
    1,
  );
  assert.throws(
    () =>
      applyIntent(before, {
        ...move,
        diagramId: "components-application-d",
        targetContainerId: "application-c",
      }),
    /owning/i,
  );
});

test("relocation finds a clear position inside the valid coordinate range", () => {
  const before = fixture();
  const source = find(before, move.diagramId).placements.find((p) => p.element === "component-c")!;
  source.x = 1_000_000;
  const occupying = find(before, "components-application-d").placements[0];
  occupying.x = 1_000_000;
  const after = applyIntent(before, move);
  const moved = find(after, "components-application-d").placements.find(
    (p) => p.element === "component-c",
  )!;
  assert.equal(moved.x, 999_720);
});

test("relocation creates a missing destination view, but not for ambiguous ownership", () => {
  const before = fixture();
  // Simulate a legacy destination without its component drawing.
  before.diagrams = before.diagrams.filter(
    (view) => view.id !== "components-application-d" && view.id !== "code-component-d",
  );
  const result = previewComponentRelocation(before, move);
  assert.equal(find(result.model, result.targetId).scope?.element, "application-d");
  const other = structuredClone(find(before, "containers-system-a"));
  other.id = "alternate-containers";
  other.scope = { element: "system-b" };
  other.placements = [{ element: "application-d", x: 100, y: 120 }];
  other.relationships = [];
  before.elements.push({ id: "system-b", kind: "system", name: "System B", responsibility: "" });
  find(before, "context").placements.push({ element: "system-b", x: 800, y: 120 });
  before.diagrams.push(other);
  assert.throws(() => applyIntent(before, move), /multiple|ambiguous/i);
});

test("only the component's owning diagram offers Move after an earlier reference", () => {
  let before = fixture();
  // Move the other diagram ahead in portable order, then place the component there as a reference.
  const destination = find(before, "components-application-d");
  before.diagrams = [destination, ...before.diagrams.filter((view) => view !== destination)];
  before = applyIntent(before, {
    type: "placeExisting",
    diagramId: destination.id,
    elementId: move.componentId,
    position: { x: 700, y: 110 },
  });
  before = decodeModel(encodeModel(before));
  assert.equal(canRelocateComponent(before, move.diagramId, move.componentId), true);
  assert.equal(canRelocateComponent(before, destination.id, move.componentId), false);
  assert.equal(
    placementHomeId(applyIntent(before, move), move.componentId, "component"),
    destination.id,
  );
});

test("a mismatched model-only depiction is removable, even when imported untagged", () => {
  const before = fixture();
  before.elements.push({ id: "external", kind: "container", name: "External", responsibility: "" });
  const added = applyIntent(before, {
    type: "placeExisting",
    diagramId: move.diagramId,
    elementId: "external",
    position: { x: 700, y: 120 },
  });
  const stored = decodeModel(encodeModel(added));
  assert.equal(placementHomeId(stored, "external", "container"), undefined);
  assert.deepEqual(
    find(stored, move.diagramId).placements.find(({ element }) => element === "external"),
    { element: "external", x: 700, y: 120, reference: true },
  );
  const legacy = structuredClone(stored);
  delete find(legacy, move.diagramId).placements.find(({ element }) => element === "external")!
    .reference;
  for (const model of [stored, legacy]) {
    const view = find(model, move.diagramId);
    assert.equal(canRemoveDepiction(view, "external", model), true);
    assert.equal(canRemoveDepiction(view, "component-c", model), false);
    const removed = applyIntent(model, {
      type: "removeDepiction",
      diagramId: view.id,
      elementId: "external",
    });
    assert.deepEqual(removed.elements, stored.elements);
    assert.deepEqual(find(removed, view.id).placements, find(before, view.id).placements);
  }
  // First placement in the correct kind becomes its home instead of an unowned reference.
  const adopted = applyIntent(before, {
    type: "placeExisting",
    diagramId: "containers-system-a",
    elementId: "external",
    position: { x: 900, y: 120 },
  });
  assert.equal(placementHomeId(adopted, "external", "container"), "containers-system-a");
  assert.equal(
    canRemoveDepiction(find(adopted, "containers-system-a"), "external", adopted),
    false,
  );
});
