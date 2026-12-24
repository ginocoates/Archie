import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { applyIntent } from "../src/context";
import { EditHistory, describeIntent } from "../src/history";
import { decodeModel, encodeModel } from "../src/portable";
import type { Diagram, Intent, Model, Point } from "../src/types";

const sample = () => decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
const view = (model: Model, id: string) => model.diagrams.find((d) => d.id === id)!;
const points = (drawing: Diagram) => drawing.placements.map(({ element, x, y }) => [element, x, y]);
function action(
  diagramId: string,
  elements: string[],
  operation: "move" | "align-left" | "distribute-x",
  delta?: Point,
): Intent {
  const intent = {
    type: "layoutSelection" as const,
    diagramId,
    elements,
    layout: operation === "move" ? { type: operation, delta: delta! } : { type: operation },
  };
  return intent;
}

test("one move translates exactly the chosen depictions and takes one Undo", () => {
  const before = sample();
  const a = view(before, "landscape-a");
  a.placements[0].x = 10;
  a.placements[0].y = 20;
  a.placements[1].x = 50;
  a.placements[1].y = 40;
  a.placements[2].x = 180;
  a.placements[2].y = 80;
  const edit = action(a.id, ["person-a", "system-b"], "move", { x: 20, y: 10 });
  const revised = applyIntent(before, edit);
  assert.deepEqual(points(view(revised, a.id)), [
    ["person-a", 30, 30],
    ["system-b", 70, 50],
    ["system-c", 180, 80],
  ]);
  assert.deepEqual(view(revised, "landscape-b"), view(before, "landscape-b"));
  const history = new EditHistory();
  history.record(describeIntent(before, edit), before, revised);
  assert.equal(history.undoLabel, "Move selection");
  assert.deepEqual(history.undo()?.before, before);
  assert.equal(history.undoLabel, undefined);
});

test("left align uses the real mixed-width edges and restores them together", () => {
  const before = sample();
  const drawing = view(before, "containers-system-b");
  const sizes = [220, 100, 160];
  drawing.placements.forEach((placement, index) => {
    placement.size = { width: sizes[index], height: 80 };
    placement.x = (index + 1) * 10 + sizes[index] / 2;
  });
  const edit = action(
    drawing.id,
    drawing.placements.map(({ element }) => element),
    "align-left",
  );
  const after = applyIntent(before, edit);
  const aligned = view(after, drawing.id);
  assert.deepEqual(
    aligned.placements.map((p) => p.x - p.size!.width / 2),
    [10, 10, 10],
  );
  assert.deepEqual(
    aligned.placements.map((p) => p.y),
    drawing.placements.map((p) => p.y),
  );
  const history = new EditHistory();
  history.record(describeIntent(before, edit), before, after);
  assert.deepEqual(
    view(history.undo()!.before, drawing.id).placements.map((p) => p.x - p.size!.width / 2),
    [10, 20, 30],
  );
});

test("distribution keeps placement order on tied edges and prevents overlap", () => {
  const before = sample();
  const drawing = view(before, "containers-system-b");
  const sizes = [220, 100, 160];
  drawing.placements.forEach((placement, index) => {
    placement.size = { width: sizes[index], height: 80 };
    placement.x = [20, 20, 70][index] + sizes[index] / 2;
  });
  const result = applyIntent(
    before,
    action(drawing.id, drawing.placements.map(({ element }) => element).reverse(), "distribute-x"),
  );
  const boxes = view(result, drawing.id).placements.map((p) => ({
    left: p.x - p.size!.width / 2,
    right: p.x + p.size!.width / 2,
  }));
  assert.deepEqual(boxes, [
    { left: 20, right: 240 },
    { left: 240, right: 340 },
    { left: 340, right: 500 },
  ]);
});

test("missing, repeated, and out-of-bounds members reject the whole selection", () => {
  const before = sample();
  const saved = encodeModel(before);
  for (const elements of [
    ["person-a", "missing"],
    ["person-a", "person-a"],
  ])
    assert.throws(() => applyIntent(before, action("landscape-a", elements, "align-left")));
  assert.throws(() =>
    applyIntent(
      before,
      action("landscape-a", ["person-a", "system-c"], "move", { x: 1_000_000, y: 0 }),
    ),
  );
  assert.equal(encodeModel(before), saved);
});
