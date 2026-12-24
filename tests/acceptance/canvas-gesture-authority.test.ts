import assert from "node:assert/strict";
import test from "node:test";
import { emptyView, type View } from "../../packages/editor/src/authority";
import {
  canvasMoveIntent,
  createCanvasGestureAuthority,
  requireGestureDestination,
} from "../../packages/editor/src/canvas-gesture-authority";
import { newModel } from "@archie/model/context";

test("a stale callback cannot consume or cancel another kind's capture", () => {
  const gesture = createCanvasGestureAuthority();
  const stamp = { session: "first", revision: 3 };
  assert.ok(gesture.begin(stamp, "context", { kind: "anchor", id: "arrow" }));
  assert.equal(gesture.begin(stamp, "context", { kind: "shape", id: "box" }), false);
  gesture.cancel("bend");
  assert.equal(gesture.take({ kind: "anchor", id: "different-arrow" }), null);
  assert.equal(gesture.take({ kind: "label", id: "arrow" }), null);
  assert.ok(gesture.has("anchor"));
  assert.deepEqual(gesture.take({ kind: "anchor", id: "arrow" }), {
    diagramId: "context",
    stamp,
  });
  assert.equal(gesture.take({ kind: "anchor", id: "arrow" }), null);
  assert.ok(gesture.begin(stamp, "context", { kind: "shape", id: "box" }));
  gesture.cancel("shape");
  assert.equal(gesture.has(), false);
});

test("the capture is tied to the original drawing, model session and revision", () => {
  const gesture = createCanvasGestureAuthority();
  const view: View = { ...emptyView(), model: newModel("Gesture"), session: "first", revision: 3 };
  assert.ok(gesture.begin(view, "context", { kind: "shape", id: "box" }));
  const capture = gesture.take({ kind: "shape", id: "box" });
  assert.ok(capture);
  requireGestureDestination(view, "context", capture);
  assert.throws(() => requireGestureDestination(view, "other", capture), /drawing changed/);
  assert.throws(
    () => requireGestureDestination({ ...view, revision: 4 }, "context", capture),
    /drawing changed/,
  );
  assert.throws(
    () => requireGestureDestination({ ...view, session: "second" }, "context", capture),
    /drawing changed/,
  );
});

test("shape movement resolves to the right drawing-local command", () => {
  const position = { x: 12, y: 16 };
  assert.deepEqual(
    canvasMoveIntent("child", { kind: "element", id: "box", position, parentDiagramId: "parent" }),
    {
      type: "moveElement",
      elementId: "box",
      position,
      diagramId: "parent",
      activeDiagramId: "child",
    },
  );
  assert.deepEqual(canvasMoveIntent("child", { kind: "instance", id: "replica", position }), {
    type: "moveInstance",
    instanceId: "replica",
    position,
    diagramId: "child",
  });
  assert.deepEqual(canvasMoveIntent("child", { kind: "sequence", id: "box", before: null }), {
    type: "moveSequenceParticipant",
    elementId: "box",
    before: null,
    diagramId: "child",
  });
  assert.deepEqual(
    canvasMoveIntent("child", {
      kind: "selection",
      id: "group",
      selection: { visualGroupId: "group", elements: ["a", "b"], delta: position },
    }),
    {
      type: "moveVisualGroup",
      groupId: "group",
      delta: position,
      diagramId: "child",
    },
  );
  assert.equal(
    canvasMoveIntent("child", {
      kind: "selection",
      id: "box",
      selection: { elements: ["a", "b"], delta: { x: 0, y: 0 } },
    }),
    null,
  );
});
