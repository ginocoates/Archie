import test from "node:test";
import assert from "node:assert/strict";
import { newModel, applyIntent, type Model, type Intent } from "../src/context";
import { EditHistory, describeIntent } from "../src/history";

// A model with one placed system so move/add/arrow intents have something to act on.
function fixture(): Model {
  let model = newModel("Model A");
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: { id: "app-b", name: "Application B", kind: "system", responsibility: "Works" },
    position: { x: 20, y: 40 },
    focal: true,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: { id: "app-c", name: "Application C", kind: "system", responsibility: "Works" },
    position: { x: 200, y: 40 },
    focal: false,
  });
  return model;
}

test("record pushes an entry and clears the previous redo branch", () => {
  const history = new EditHistory();
  const before = fixture();
  const after = applyIntent(before, {
    type: "moveElement",
    diagramId: "context",
    elementId: "app-b",
    position: { x: 100, y: 80 },
  });
  history.record("Move Application B", before, after);
  // A redo branch from an earlier undo must be discarded by a fresh record.
  history.undo();
  assert.notEqual(history.redoLabel, undefined);
  const other = applyIntent(after, {
    type: "moveElement",
    diagramId: "context",
    elementId: "app-c",
    position: { x: 300, y: 80 },
  });
  history.record("Move Application C", after, other);
  assert.equal(history.redoLabel, undefined, "a new edit clears the redo branch");
  assert.equal(history.undoLabel, "Move Application C");
});

test("undo and redo move the top entry between stacks in order", () => {
  const history = new EditHistory();
  const m0 = fixture();
  const m1 = applyIntent(m0, {
    type: "moveElement",
    diagramId: "context",
    elementId: "app-b",
    position: { x: 100, y: 80 },
  });
  const m2 = applyIntent(m1, {
    type: "moveElement",
    diagramId: "context",
    elementId: "app-b",
    position: { x: 300, y: 120 },
  });
  history.record("Move Application B", m0, m1);
  history.record("Move Application B", m1, m2);
  assert.equal(history.undoLabel, "Move Application B");

  const back1 = history.undo();
  assert.deepEqual(back1?.after, m2);
  assert.equal(history.redoLabel, "Move Application B");
  const back2 = history.undo();
  assert.deepEqual(back2?.after, m1);
  assert.equal(history.undoLabel, undefined, "both entries stepped back");

  const fwd1 = history.redo();
  assert.deepEqual(fwd1?.before, m0);
  assert.deepEqual(fwd1?.after, m1);
  const fwd2 = history.redo();
  assert.deepEqual(fwd2?.before, m1);
  assert.deepEqual(fwd2?.after, m2);
  assert.equal(fwd2?.before, fwd1?.after, "successive revisions share their common checkpoint");
  assert.equal(history.redoLabel, undefined, "both entries stepped forward");
});

test("undo past the oldest entry and redo past the newest are no-ops", () => {
  const history = new EditHistory();
  assert.equal(history.undo(), undefined);
  assert.equal(history.redo(), undefined);
  const m0 = fixture();
  const m1 = applyIntent(m0, {
    type: "moveElement",
    diagramId: "context",
    elementId: "app-b",
    position: { x: 100, y: 80 },
  });
  history.record("Move Application B", m0, m1);
  assert.notEqual(history.undo(), undefined);
  assert.equal(history.undo(), undefined, "undoing past the oldest entry is a no-op");
});

test("describeIntent names each of the six intent types", () => {
  const model = fixture();
  const moved: Intent = {
    type: "moveElement",
    diagramId: "context",
    elementId: "app-b",
    position: { x: 100, y: 80 },
  };
  assert.equal(describeIntent(model, moved), "Move Application B");

  const placed: Intent = {
    type: "placeExisting",
    diagramId: "context",
    elementId: "app-c",
    position: { x: 5, y: 5 },
  };
  assert.equal(describeIntent(model, placed), "Place Application C");

  const added: Intent = {
    type: "addElement",
    diagramId: "context",
    element: { id: "ds-b", name: "Data Store B", kind: "container", responsibility: "Stores" },
    position: { x: 1, y: 1 },
    focal: false,
  };
  // The added element is not yet in the model; the label comes from the intent.
  assert.equal(describeIntent(model, added), "Add Data Store B");

  const renamed: Intent = {
    type: "editElement",
    diagramId: "context",
    previousId: "app-b",
    element: { id: "app-b", name: "Renamed B", kind: "system", responsibility: "Works" },
    position: { x: 20, y: 40 },
    focal: true,
  };
  assert.equal(describeIntent(model, renamed), "Edit Renamed B");

  const arrow = { id: "a1", source: "app-b", target: "app-c", label: "uses" };
  const connected: Intent = { type: "addArrow", diagramId: "context", arrow };
  assert.equal(describeIntent(model, connected), "Connect Application B to Application C");

  const editedArrow: Intent = {
    type: "editArrow",
    diagramId: "context",
    arrow: { ...arrow, label: "calls" },
  };
  assert.equal(describeIntent(model, editedArrow), "Edit calls");
});

test("describeIntent falls back to the id when an element is absent", () => {
  const model = newModel("Empty");
  const intent: Intent = {
    type: "moveElement",
    diagramId: "context",
    elementId: "ghost",
    position: { x: 1, y: 1 },
  };
  assert.equal(describeIntent(model, intent), "Move ghost");
});
