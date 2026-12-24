import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { decodeModel } from "@archie/model/portable";
import { buildScene } from "@archie/editor/scene";
import { inspectSelection } from "../../packages/editor/src/inspector-selection";

test("the inspector resolves the same identifier by its canvas selection kind", () => {
  const model = decodeModel(readFileSync("tests/acceptance/dynamic-alignment.yaml"));
  const drawing = model.diagrams.find(({ id }) => id === "view-collision")!;
  const scene = buildScene(model, drawing);
  const step = inspectSelection(model, drawing, scene, { kind: "step", id: "system-a" });
  assert.equal(step.kind, "step");
  assert.equal(step.step.label, "Request");
  assert.equal(step.index, 0);
  assert.equal(step.count, 1);

  const card = inspectSelection(model, drawing, scene, { kind: "diagram-item", id: "system-a" });
  assert.equal(card.kind, "item");
  assert.equal(card.card?.item.name, "System A");
  assert.deepEqual(inspectSelection(model, drawing, scene, { kind: "step", id: "system-b" }), {
    kind: "none",
  });
});
