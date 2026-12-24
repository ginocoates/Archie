import test from "node:test";
import assert from "node:assert/strict";
import { applyIntent, newModel, type Intent } from "../src/context";

const system: Intent = {
  type: "addElement",
  diagramId: "context",
  element: { id: "system-a", kind: "system", name: "System A", responsibility: "Example system" },
  position: { x: 250, y: 100 },
  focal: false,
};
const app: Intent = {
  type: "addElement",
  diagramId: "containers-system-a",
  element: {
    id: "application-a",
    kind: "container",
    name: "Application A",
    responsibility: "Example app",
  },
  position: { x: 250, y: 40 },
  size: { width: 160, height: 80 },
  focal: false,
};

test("initial explicit size belongs to one container placement and does not move its sibling", () => {
  let model = applyIntent(newModel("Example"), system);
  if (app.type !== "addElement") throw Error("Expected an add-element fixture.");
  model = applyIntent(model, {
    ...app,
    element: { ...app.element, id: "application-c", name: "Application C" },
    position: { x: 30, y: 40 },
    size: undefined,
  });
  const after = applyIntent(model, app);
  assert.deepEqual(after.diagrams.find((d) => d.id === app.diagramId)?.placements, [
    { element: "application-c", x: 30, y: 40 },
    { element: "application-a", x: 250, y: 40, size: { width: 160, height: 80 } },
  ]);
  assert.equal(model.diagrams.find((d) => d.id === app.diagramId)?.placements.length, 1);
});

test("the authoritative intent denies bounds and dimensions on the wrong drawing or card", () => {
  const model = applyIntent(newModel("Example"), system);
  if (app.type !== "addElement" || system.type !== "addElement")
    throw Error("Expected an add-element fixture.");
  assert.throws(() => applyIntent(model, { ...app, size: { width: 20, height: 80 } }));
  assert.throws(
    () =>
      applyIntent(model, {
        ...system,
        element: { ...system.element, id: "other", name: "Other" },
        size: { width: 160, height: 80 },
        focal: false,
      }),
    /container/i,
  );
  assert.throws(() => applyIntent(model, { ...app, diagramId: "context" }));
});
