import test from "node:test";
import assert from "node:assert/strict";
import { newModel, applyIntent } from "../src/context";
test("rejects a placement of an unknown definition without altering the editable context", () => {
  const model = newModel("Model A");
  const before = structuredClone(model);
  assert.throws(() =>
    applyIntent(model, {
      type: "placeExisting",
      diagramId: "context",
      elementId: "unknown",
      position: { x: 3, y: 4 },
    }),
  );
  assert.deepEqual(model, before);
});
