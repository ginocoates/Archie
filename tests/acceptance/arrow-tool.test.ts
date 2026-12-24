import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceArrowTool,
  arrowEndpointForSelection,
  arrowTargetAt,
} from "../../packages/editor/src/arrow-tool";

const card = (id: string, x = 0) => ({ item: { id }, x, y: 0, width: 100, height: 100 });
const source = card("source");
const middle = card("middle");
const ghost = card("ghost");
const top = card("top");
const topReplica = card("top", 250);
const scene = {
  cards: [source, middle, top],
  ghosts: [ghost],
  instanceCards: [topReplica],
  arrowAnchors: new Map([source, middle, ghost, top].map((c) => [c.item.id, c])),
};

test("hit testing uses paint order, excludes the source, and routes to the representative", () => {
  assert.deepEqual(arrowTargetAt(scene, "source", { x: 0, y: 0 }), {
    kind: "target",
    id: "top",
    anchor: top,
  });
  assert.deepEqual(arrowTargetAt(scene, "top", { x: 0, y: 0 }), {
    kind: "target",
    id: "middle",
    anchor: middle,
  });
  assert.deepEqual(arrowTargetAt(scene, "source", { x: 250, y: 0 }), {
    kind: "target",
    id: "top",
    anchor: top,
  });
  assert.deepEqual(arrowTargetAt(scene, "top", { x: 250, y: 0 }), { kind: "source" });
  assert.deepEqual(arrowTargetAt(scene, "top", { x: 450, y: 0 }), { kind: "blank" });
});

test("the Arrow tool keeps an invalid attempt armed, but rejects an obsolete capture", () => {
  const capture = { diagramId: "context", stamp: { session: "one", revision: 5 } };
  const pending = advanceArrowTool(null, { kind: "arm", capture, source: null }, scene);
  assert.equal(pending.kind, "armed");
  const from = advanceArrowTool(pending.arm, { kind: "pick", capture, elementId: "ghost" }, scene);
  assert.equal(from.kind, "source");
  assert.deepEqual(from.arm, { ...capture, source: "ghost" });
  const pick = (elementId: string) => ({ kind: "pick", capture, elementId }) as const;
  assert.equal(advanceArrowTool(from.arm, pick("missing"), scene).arm, from.arm);
  assert.equal(advanceArrowTool(from.arm, pick("ghost"), scene).kind, "same");
  assert.deepEqual(advanceArrowTool(from.arm, pick("top"), scene), {
    kind: "connect",
    arm: from.arm,
    from: "ghost",
    to: "top",
  });
  assert.deepEqual(
    advanceArrowTool(
      from.arm,
      { ...pick("top"), capture: { ...capture, stamp: { session: "one", revision: 6 } } },
      scene,
    ),
    { kind: "stale", arm: null },
  );
  assert.deepEqual(advanceArrowTool(from.arm, { kind: "cancel" }, scene), {
    kind: "cancelled",
    arm: null,
  });
});

test("a local replica ID cannot impersonate a selected model card or relationship", () => {
  const collisions = {
    ...scene,
    instanceCards: [
      { ...topReplica, instance: { id: "source" } },
      { ...topReplica, instance: { id: "an-arrow" } },
    ],
  };
  assert.equal(
    arrowEndpointForSelection({ kind: "diagram-item", id: "source" }, collisions),
    "source",
  );
  assert.equal(arrowEndpointForSelection({ kind: "instance", id: "source" }, collisions), "top");
  assert.equal(
    arrowEndpointForSelection({ kind: "diagram-item", id: "an-arrow" }, collisions),
    null,
  );
  assert.equal(arrowEndpointForSelection({ kind: "instance", id: "an-arrow" }, collisions), "top");
});
