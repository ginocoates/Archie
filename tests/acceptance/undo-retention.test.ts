import assert from "node:assert/strict";
import test from "node:test";
import { applyIntent } from "@archie/model/context";
import { EditHistory } from "@archie/model/history";
import { releaseModel } from "./support/large-release-model";

test("undoing 100 moves shares unchanged data on the 1,407-element release fixture", () => {
  const { model: original } = releaseModel(12);
  assert.equal(original.elements.length, 1407);
  const history = new EditHistory();
  let model = original;
  for (let i = 1; i <= 100; i++) {
    // Treat every pair as independently parsed, as happens across hosted receipts.
    const before = structuredClone(model);
    model = applyIntent(model, {
      type: "moveElement",
      diagramId: "context",
      elementId: "operator",
      position: { x: 150 + i, y: 145 },
    });
    history.record("Move Operator", before, model);
  }
  const final = model;
  let stationary: typeof original.elements | undefined;
  let relations: typeof original.relationships | undefined;
  let otherDrawing: (typeof original.diagrams)[number] | undefined;
  for (let i = 100; i >= 1; i--) {
    const change = history.undo()!;
    stationary ??= change.before.elements;
    relations ??= change.before.relationships;
    otherDrawing ??= change.before.diagrams[1];
    assert.ok(change.before.elements === stationary, "all revisions share the element catalog");
    assert.ok(change.after.elements === stationary, "moving a card does not copy element facts");
    assert.ok(change.after.relationships === relations, "all revisions share unchanged arrows");
    assert.ok(change.after.diagrams[1] === otherDrawing, "all revisions share untouched diagrams");
    assert.equal(change.after.diagrams[0].placements[0].x, 150 + i);
    assert.equal(change.before.diagrams[0].placements[0].x, 149 + i);
    model = change.before;
  }
  assert.deepEqual(model, original);
  for (let i = 1; i <= 100; i++) model = history.redo()!.after;
  assert.deepEqual(model, final);
  assert.equal(history.redo(), undefined);
});

test("a new branch after Undo shares only values equal to its actual base", () => {
  const { model } = releaseModel(4);
  const history = new EditHistory();
  const placed = (x: number) =>
    applyIntent(model, {
      type: "moveElement",
      diagramId: "context",
      elementId: "operator",
      position: { x, y: 145 },
    });
  const first = placed(260);
  const second = placed(320);
  history.record("First move", model, first);
  history.record("Second move", first, second);
  assert.deepEqual(history.undo()?.before, first);

  const refreshed = { ...structuredClone(first), name: "Changed while disconnected" };
  const alternative = applyIntent(refreshed, {
    type: "setModelTheme",
    theme: "archie-slate-blue-1",
  });
  history.record("Changed direction", refreshed, alternative);
  assert.equal(history.redoLabel, undefined);
  const entry = history.undo()!;
  assert.deepEqual(entry.before, refreshed);
  assert.deepEqual(entry.after, alternative);
  assert.equal(entry.after.elements, entry.before.elements);
});
