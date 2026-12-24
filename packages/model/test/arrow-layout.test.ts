import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { applyIntent } from "../src/context";
import { EditHistory } from "../src/history";
import { decodeModel, encodeModel } from "../src/portable";
import type { Intent, Model } from "../src/types";

const fixture = () => decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
const layout = (model: Model, diagram: string) =>
  model.diagrams.find((d) => d.id === diagram)?.arrowLayouts;
function edit(
  before: Model,
  diagramId = "containers-system-b",
): Extract<Intent, { type: "editArrow" }> {
  const intent = {
    type: "editArrow" as const,
    diagramId,
    arrow: before.relationships.find((a) => a.id === "records")!,
    layout: { route: "curved" as const, label: { x: 350, y: 0 } },
  };
  return intent;
}

test("route and label position are local, portable, and independently resettable", () => {
  const before = fixture();
  const command = edit(before);
  const revised = applyIntent(before, command);
  assert.deepEqual(revised.relationships, before.relationships);
  assert.equal(layout(revised, "components-application-a"), undefined);
  assert.deepEqual(layout(revised, command.diagramId), [
    { arrow: "records", route: "curved", label: { x: 350, y: 0 } },
  ]);
  assert.deepEqual(decodeModel(encodeModel(revised)), revised);
  const defaultLabel = applyIntent(revised, { ...command, layout: { label: null } });
  assert.deepEqual(layout(defaultLabel, command.diagramId), [
    { arrow: "records", route: "curved" },
  ]);
  const automatic = applyIntent(defaultLabel, { ...command, layout: { route: null } });
  assert.deepEqual(automatic, before);
});

test("shared rename preserves both layouts; deleting the relationship prunes both", () => {
  const before = fixture();
  const container = edit(before);
  const component = edit(before, "components-application-a");
  const layouts = applyIntent(applyIntent(before, container), {
    ...component,
    layout: { route: "straight" },
  });
  const renamed = applyIntent(layouts, {
    type: "editArrow",
    diagramId: container.diagramId,
    arrow: { ...container.arrow, label: "Writes" },
  });
  assert.deepEqual(layout(renamed, container.diagramId), layout(layouts, container.diagramId));
  assert.deepEqual(layout(renamed, component.diagramId), layout(layouts, component.diagramId));
  const deleted = applyIntent(renamed, {
    type: "deleteArrow",
    diagramId: container.diagramId,
    arrowId: "records",
  });
  assert.equal(layout(deleted, container.diagramId), undefined);
  assert.equal(layout(deleted, component.diagramId), undefined);
});

test("invalid coordinates, duplicate layout rows and missing relationship references are rejected", () => {
  const before = fixture();
  const command = edit(before);
  assert.throws(() =>
    applyIntent(before, { ...command, layout: { label: { x: Infinity, y: 0 } } }),
  );
  assert.throws(
    () => applyIntent(before, { ...command, diagramId: "landscape-a" }),
    /Unknown arrow/,
  );
  const revised = applyIntent(before, command);
  const drawing = revised.diagrams.find((d) => d.id === command.diagramId)!;
  drawing.arrowLayouts!.push({ ...drawing.arrowLayouts![0] });
  assert.throws(() => encodeModel(revised), /duplicate identifier/);
});

test("connector endpoint anchors are independently editable, portable, and local to a drawing", () => {
  const original = fixture();
  const history = new EditHistory();
  const command = edit(original);
  const start = { side: "left", offset: 0.25 } as const;
  const end = { side: "bottom", offset: 0.75 } as const;
  const withStart = applyIntent(original, { ...command, layout: { anchors: { start } } });
  const withBoth = applyIntent(withStart, { ...command, layout: { anchors: { end } } });
  history.record("Move connector end", withStart, withBoth);
  assert.deepEqual(layout(withBoth, command.diagramId), [
    { arrow: "records", anchors: { start, end } },
  ]);
  assert.deepEqual(layout(withBoth, "components-application-a"), undefined);
  assert.deepEqual(withBoth.relationships, original.relationships);
  assert.deepEqual(decodeModel(encodeModel(withBoth)), withBoth);
  assert.deepEqual(history.undo()?.before, withStart);
  assert.deepEqual(history.redo()?.after, withBoth);
  assert.deepEqual(
    layout(
      applyIntent(withBoth, { ...command, layout: { anchors: { start: null } } }),
      command.diagramId,
    ),
    [{ arrow: "records", anchors: { end } }],
  );
  assert.deepEqual(applyIntent(withBoth, { ...command, layout: { anchors: null } }), original);
});

test("anchor records reject non-finite and out-of-range fractions or an empty layout", () => {
  const original = fixture();
  const command = edit(original);
  for (const offset of [-0.05, 1.00001, Infinity, NaN])
    assert.throws(() =>
      applyIntent(original, {
        ...command,
        layout: { anchors: { start: { side: "left", offset } } },
      }),
    );
  const legacy = fixture();
  legacy.diagrams.find((d) => d.id === command.diagramId)!.arrowLayouts = [
    { arrow: "records", anchors: {} },
  ];
  assert.throws(() => encodeModel(legacy), /anchor/);
});

test("curve body position is portable and resetting it retains route and pinned ends", () => {
  const before = fixture();
  const command = edit(before);
  const end = { side: "left", offset: 0.75 } as const;
  const curved = applyIntent(before, { ...command, layout: { route: "curved", anchors: { end } } });
  const next = applyIntent(curved, { ...command, layout: { curve: { x: 74, y: -860 } } });
  assert.deepEqual(layout(next, command.diagramId), [
    { arrow: "records", route: "curved", curve: { x: 74, y: -860 }, anchors: { end } },
  ]);
  assert.equal(layout(next, "components-application-a"), undefined);
  assert.deepEqual(decodeModel(encodeModel(next)), next);
  assert.deepEqual(applyIntent(next, { ...command, layout: { curve: null } }), curved);
  assert.throws(() => applyIntent(next, { ...command, layout: { curve: { x: Infinity, y: 0 } } }));
});

test("a parent move can carry just its manually placed labels from the active child", () => {
  const before = decodeModel(readFileSync("tests/acceptance/relationships-tracing.yaml"));
  const child = "containers-system-a";
  const delta = { x: 1040, y: 160 };
  const inheritedLabelMoves = {
    diagramId: child,
    moves: [{ arrowId: "arrow-4", position: delta }],
  };
  const command = {
    type: "moveElement",
    diagramId: "context",
    elementId: "system-b",
    position: { x: 800, y: 180 },
    inheritedLabelMoves,
  } satisfies Intent;
  const revised = applyIntent(before, command);
  assert.deepEqual(layout(revised, child), [{ arrow: "arrow-4", route: "straight", label: delta }]);
  assert.deepEqual(layout(revised, "context"), layout(before, "context"));
  assert.deepEqual(revised.relationships, before.relationships);
  assert.deepEqual(decodeModel(encodeModel(revised)), revised);
  assert.throws(
    () =>
      applyIntent(before, {
        ...command,
        inheritedLabelMoves: { ...inheritedLabelMoves, diagramId: "context" },
      }),
    /active child drawing/,
  );
  assert.throws(
    () =>
      applyIntent(before, {
        ...command,
        inheritedLabelMoves: { diagramId: child, moves: [{ arrowId: "arrow-3", position: delta }] },
      }),
    /manually placed arrow labels/,
  );
  // Person A has a local depiction on the child, so moving its parent placement
  // must never move a label on an arrow connected to the child's own card.
  const arrow = before.relationships.find(({ id }) => id === "arrow-2")!;
  const withLabel = applyIntent(before, {
    type: "editArrow",
    diagramId: child,
    arrow,
    layout: { label: delta },
  });
  assert.throws(
    () =>
      applyIntent(withLabel, {
        ...command,
        elementId: "person-a",
        inheritedLabelMoves: { diagramId: child, moves: [{ arrowId: arrow.id, position: delta }] },
      }),
    /active child drawing/,
  );
});

test("straight-to-angled seed round-trips without retaining bends from earlier routes", () => {
  const original = fixture();
  const command = edit(original);
  const straight = applyIntent(original, {
    ...command,
    layout: { route: "straight", bends: { first: { x: 220, y: -40, free: true } } },
  });
  const converted = applyIntent(straight, { ...command, layout: { route: "angled" } });
  assert.deepEqual(layout(converted, command.diagramId), [
    { arrow: command.arrow.id, route: "angled", elbowBase: "straight" },
  ]);
  assert.deepEqual(decodeModel(encodeModel(converted)), converted);
  const curved = applyIntent(converted, { ...command, layout: { route: "curved" } });
  assert.deepEqual(layout(curved, command.diagramId), [
    { arrow: command.arrow.id, route: "curved" },
  ]);
});

test("curved-to-angled keeps the curve as the guide in saved files", () => {
  const original = fixture();
  const command = edit(original);
  const curve = { x: 285, y: -50 };
  const curved = applyIntent(original, { ...command, layout: { route: "curved", curve } });
  const converted = applyIntent(curved, { ...command, layout: { route: "angled" } });
  assert.deepEqual(layout(converted, command.diagramId), [
    { arrow: command.arrow.id, route: "angled", elbowBase: "curved", curve },
  ]);
  assert.deepEqual(decodeModel(encodeModel(converted)), converted);
});
