import type { Point } from "@archie/model/context";
import { requireCurrent, type EditIntent, type Stamp, type View } from "./authority";

type GestureTarget = {
  kind: "shape" | "label" | "bend" | "curve" | "anchor" | "key" | "title";
  id: string;
};
type GestureCapture = { stamp: Stamp; diagramId: string };

/** Pointer previews live in Drawing. The editor owns one write capture:
 * cancellation from a different gesture kind or release from a different
 * target cannot consume it. */
export function createCanvasGestureAuthority() {
  let active: (GestureCapture & GestureTarget) | null = null;
  return {
    has(kind?: GestureTarget["kind"]) {
      return active !== null && (kind === undefined || active.kind === kind);
    },
    begin(view: Stamp, diagramId: string, target: GestureTarget) {
      if (active) return false;
      active = {
        ...target,
        diagramId,
        stamp: { session: view.session, revision: view.revision },
      };
      return true;
    },
    cancel(kind: GestureTarget["kind"]) {
      if (active?.kind === kind) active = null;
    },
    take(target: GestureTarget): GestureCapture | null {
      if (active?.kind !== target.kind || active.id !== target.id) return null;
      const { diagramId, stamp } = active;
      active = null;
      return { diagramId, stamp };
    },
  };
}

export function requireGestureDestination(view: View, diagramId: string, capture: GestureCapture) {
  if (capture.diagramId !== diagramId)
    throw Error("The drawing changed. Review the current drawing and try again.");
  requireCurrent(view, capture.stamp);
}

export type SelectionMove = {
  elements: readonly string[];
  delta: Point;
  visualGroupId?: string;
};

export type CanvasMove = { id: string } & (
  | { kind: "selection"; selection: SelectionMove }
  | { kind: "sequence"; before: string | null }
  | { kind: "instance"; position: Point }
  | { kind: "note"; position: Point }
  | { kind: "element"; position: Point; parentDiagramId: string | null }
);

export function canvasMoveIntent(diagramId: string, move: CanvasMove): EditIntent | null {
  switch (move.kind) {
    case "selection": {
      const { elements, delta, visualGroupId } = move.selection;
      if (delta.x === 0 && delta.y === 0) return null;
      return visualGroupId
        ? { type: "moveVisualGroup", diagramId, groupId: visualGroupId, delta }
        : {
            type: "layoutSelection",
            diagramId,
            elements: [...elements],
            layout: { type: "move", delta },
          };
    }
    case "sequence":
      return {
        type: "moveSequenceParticipant",
        diagramId,
        elementId: move.id,
        before: move.before,
      };
    case "instance":
      return {
        type: "moveInstance",
        diagramId,
        instanceId: move.id,
        position: move.position,
      };
    case "note":
      return { type: "moveDiagramNote", diagramId, noteId: move.id, position: move.position };
    case "element":
      // A ghost commits to its parent's depiction, but is authorized against
      // the active drawing captured at press, just like every other move.
      return {
        type: "moveElement",
        diagramId: move.parentDiagramId ?? diagramId,
        ...(move.parentDiagramId ? { activeDiagramId: diagramId } : {}),
        elementId: move.id,
        position: move.position,
      };
  }
}
