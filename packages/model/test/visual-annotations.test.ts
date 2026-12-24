import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { applyIntent } from "../src/context";
import { prepareModelDeletion } from "../src/deletion";
import { decodeModel, encodeModel } from "../src/portable";
import type { Model } from "../src/types";

const diagramId = "containers-system-b";
const diagram = (model: Model, id = diagramId) => model.diagrams.find((view) => view.id === id)!;
const fresh = () => decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
const group = { id: "group-a", label: "Group A", members: ["application-b", "data-store-b"] };

function grouped(before: Model, view = diagramId) {
  const intent = { type: "addVisualGroup" as const, diagramId: view, group };
  return applyIntent(before, intent);
}

test("grouping and ungrouping preserve positions, shared facts and ownership", () => {
  const before = fresh();
  const after = grouped(before);
  assert.deepEqual(diagram(after).visualGroups, [group]);
  assert.deepEqual(diagram(after).scope, diagram(before).scope);
  assert.deepEqual(diagram(after).placements, diagram(before).placements);
  assert.deepEqual(after.relationships, before.relationships);
  const remove = { type: "removeVisualGroup" as const, diagramId, groupId: group.id };
  assert.deepEqual(applyIntent(after, remove), before);
});

test("one group move translates its two members and no other depiction", () => {
  const before = fresh();
  const current = diagram(before);
  Object.assign(
    current.placements.find((p) => p.element === "application-b")!,
    { x: 20, y: 30 },
  );
  Object.assign(
    current.placements.find((p) => p.element === "data-store-b")!,
    { x: 90, y: 30 },
  );
  const move = {
    type: "moveVisualGroup" as const,
    diagramId,
    groupId: group.id,
    delta: { x: 40, y: 20 },
  };
  const after = applyIntent(grouped(before), move);
  assert.deepEqual(
    diagram(after).placements.map(({ element, x, y }) => [element, x, y]),
    [
      ["application-a", 260, 310],
      ["application-b", 60, 50],
      ["data-store-b", 130, 50],
    ],
  );
  assert.deepEqual(
    diagram(after, "components-application-a"),
    diagram(before, "components-application-a"),
  );
  assert.deepEqual(diagram(after).scope, { element: "system-b" });
});

test("annotations round trip, rekey with the element and prune after model deletion", () => {
  const note = { id: "note-a", text: "External interface under review", x: 310, y: 170 };
  const add = { type: "addDiagramNote" as const, diagramId, note };
  const before = applyIntent(grouped(fresh()), add);
  assert.deepEqual(decodeModel(encodeModel(before)), before);
  const app = before.elements.find((item) => item.id === "application-b")!;
  const rekeyed = applyIntent(before, {
    type: "editElement",
    diagramId,
    previousId: app.id,
    element: { ...app, id: "renamed-app" },
    position: { x: 220, y: 170 },
    focal: false,
  });
  assert.deepEqual(diagram(rekeyed).visualGroups?.[0].members, ["renamed-app", "data-store-b"]);
  const after = prepareModelDeletion(rekeyed, diagramId, "renamed-app").model;
  assert.equal(diagram(after).visualGroups, undefined);
  assert.deepEqual(diagram(after).notes, [note]);
});

test("a second group cannot share members and an annotation cannot name an unplaced card", () => {
  const before = grouped(fresh());
  const overlap = { type: "addVisualGroup" as const, diagramId, group: { ...group, id: "other" } };
  assert.throws(() => applyIntent(before, overlap), /more than one visual group/);
  const missing = {
    ...overlap,
    group: { id: "other", label: "Other", members: ["system-c", "application-a"] },
  };
  assert.throws(() => applyIntent(before, missing), /placed cards/);
});

test("annotation identities cannot duplicate ids from another drawing or a model entity", () => {
  const before = grouped(fresh());
  const addNote = (id: string) => ({
    type: "addDiagramNote" as const,
    diagramId: "landscape-a",
    note: { id, text: "A note", x: 10, y: 10 },
  });
  assert.throws(() => applyIntent(before, addNote(group.id)), /duplicate identifier group-a/);
  assert.throws(
    () => applyIntent(before, addNote("application-b")),
    /duplicate identifier application-b/,
  );
});

test("sticky-note moves anywhere on its own drawing and text edits preserve position", () => {
  const note = { id: "note-local", text: "Before", x: 30, y: 10 };
  const before = applyIntent(fresh(), { type: "addDiagramNote", diagramId, note });
  const move = {
    type: "moveDiagramNote" as const,
    diagramId,
    noteId: note.id,
    position: { x: -20, y: 3000 },
  };
  const moved = applyIntent(before, move);
  const edited = applyIntent(moved, {
    type: "editDiagramNote",
    diagramId,
    noteId: note.id,
    text: "After",
  });
  assert.deepEqual(diagram(before).notes, [note]);
  assert.deepEqual(diagram(decodeModel(encodeModel(edited))).notes, [
    { ...note, ...move.position, text: "After" },
  ]);
  assert.throws(
    () => applyIntent(moved, { ...move, diagramId: "landscape-a" }),
    /Unknown sticky note/,
  );
  assert.throws(() =>
    applyIntent(moved, {
      type: "editDiagramNote",
      diagramId,
      noteId: note.id,
      text: "  ",
    }),
  );
});

test("note formatting is local, round-trips, and can be reset without changing text or position", () => {
  const note = { id: "paper", text: "Check the interface", x: 40, y: 60 };
  const before = applyIntent(fresh(), { type: "addDiagramNote", diagramId, note });
  const style = {
    type: "formatDiagramNote",
    diagramId,
    noteId: note.id,
    format: { alignment: "right", fill: "#212121", icon: "database" },
  } as const;
  const after = applyIntent(before, style);
  assert.deepEqual(diagram(decodeModel(encodeModel(after))).notes, [{ ...note, ...style.format }]);
  assert.deepEqual(diagram(before).notes, [note]);
  const reset = applyIntent(after, {
    ...style,
    format: { alignment: null, fill: null, icon: null },
  });
  assert.deepEqual(reset, before);
  assert.throws(
    () => applyIntent(before, { ...style, diagramId: "landscape-a" }),
    /Unknown sticky note/,
  );
  assert.throws(() => applyIntent(before, { ...style, format: { fill: "red" } }), /hex colour/);
});

test("deleting a sticky note is local to its drawing and rejects a missing target", () => {
  const note = { id: "note-delete", text: "Remove this note", x: 310, y: 170 };
  const sibling = { ...note, id: "note-keep", text: "Keep this note" };
  const original = applyIntent(grouped(fresh()), {
    type: "addDiagramNote",
    diagramId,
    note: sibling,
  });
  const before = applyIntent(original, { type: "addDiagramNote", diagramId, note });
  const remove = { type: "deleteDiagramNote" as const, diagramId, noteId: note.id };
  assert.deepEqual(applyIntent(before, remove), original);
  assert.throws(() => applyIntent(original, remove), /Unknown sticky note/);
  assert.throws(
    () => applyIntent(before, { ...remove, diagramId: "components-application-a" }),
    /Unknown sticky note/,
  );
});
