import test from "node:test";
import assert from "node:assert/strict";
import { applyIntent, newModel } from "../src/context";
import { EditHistory } from "../src/history";
import { decodeModel, encodeModel } from "../src/portable";
import type { Element, Intent } from "../src/types";

const system: Element = { id: "system-b", kind: "system", name: "System B", responsibility: "" };
const app: Element = {
  id: "app-b",
  kind: "container",
  name: "Application B",
  technology: "Node.js",
  responsibility: "",
};
function sample() {
  let model = applyIntent(newModel("Canvas layout"), {
    type: "addElement",
    diagramId: "context",
    element: system,
    position: { x: 80, y: 80 },
    focal: true,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "containers-system-b",
    element: app,
    position: { x: 30, y: 60 },
    focal: false,
  });
  model = applyIntent(model, { type: "addLandscape", title: "Landscape A" });
  return applyIntent(model, {
    type: "placeExisting",
    diagramId: "landscape-a",
    elementId: app.id,
    position: { x: 200, y: 100 },
  });
}

function editSize(width: number, height: number): Intent {
  const intent = {
    type: "editElement" as const,
    diagramId: "containers-system-b",
    previousId: app.id,
    element: app,
    position: { x: 30, y: 60 },
    focal: false,
    size: { width, height },
  };
  return intent;
}

test("an authored size is diagram-local, portable and undoable in one edit", () => {
  const before = sample();
  const history = new EditHistory();
  const size = { width: 180, height: 90 };
  const after = applyIntent(before, editSize(size.width, size.height));
  history.record("Resize Application B", before, after);
  const views = after.diagrams;
  assert.deepEqual(views.find((d) => d.id === "containers-system-b")?.placements[0], {
    element: "app-b",
    x: 30,
    y: 60,
    size,
  });
  assert.deepEqual(
    views.find((d) => d.id === "landscape-a"),
    before.diagrams.find((d) => d.id === "landscape-a"),
  );
  assert.deepEqual(after.elements, before.elements);
  assert.deepEqual(decodeModel(encodeModel(after)), after);
  assert.deepEqual(history.undo()?.before, before);
});

test("size bounds reject corrupt geometry and a move keeps the exact dimensions", () => {
  const before = sample();
  for (const invalid of [
    editSize(63, 90),
    editSize(180, 47),
    editSize(2049, 90),
    editSize(180, NaN),
  ])
    assert.throws(() => applyIntent(before, invalid));
  const sized = applyIntent(before, editSize(100, 60));
  const moved = applyIntent(sized, {
    type: "moveElement",
    diagramId: "containers-system-b",
    elementId: app.id,
    position: { x: 120, y: 160 },
  });
  assert.deepEqual(moved.diagrams.find((d) => d.id === "containers-system-b")?.placements[0], {
    element: "app-b",
    x: 120,
    y: 160,
    size: { width: 100, height: 60 },
  });
});
