import type { Point } from "@archie/model/context";
import type { Stamp } from "./authority";
import type { CanvasSelection } from "./canvas-selection";

type Capture = { diagramId: string; stamp: Stamp };
export type ArrowArm = Capture & { source: string | null };
export type ArrowToolEvent =
  | { kind: "arm"; capture: Capture; source: string | null }
  | { kind: "pick"; capture: Capture; elementId: string }
  | { kind: "cancel" };

type ArrowToolDecision =
  | { kind: "idle" | "cancelled" | "stale"; arm: null }
  | { kind: "armed"; arm: ArrowArm }
  | { kind: "source"; arm: ArrowArm; elementId: string }
  | { kind: "unplaced"; arm: ArrowArm | null; elementId: string }
  | { kind: "same"; arm: ArrowArm; elementId: string }
  | { kind: "connect"; arm: ArrowArm; from: string; to: string };

/** An armed capture changes only on an intentional source pick, cancellation
 * or an obsolete target attempt. "connect" requests one write; the caller
 * owns that write and disarms on acceptance, not on a failed attempt. */
export function advanceArrowTool(
  arm: ArrowArm | null,
  event: ArrowToolEvent,
  scene: { arrowAnchors: ReadonlyMap<string, unknown> },
): ArrowToolDecision {
  if (event.kind === "cancel") return { kind: "cancelled", arm: null };
  if (event.kind === "arm" && event.source === null)
    return { kind: "armed", arm: { ...event.capture, source: null } };

  const elementId = event.kind === "arm" ? event.source! : event.elementId;
  if (event.kind === "arm" || (arm && !arm.source)) {
    if (!scene.arrowAnchors.has(elementId)) return { kind: "unplaced", arm, elementId };
    return { kind: "source", arm: { ...event.capture, source: elementId }, elementId };
  }
  if (!arm?.source) return { kind: "idle", arm: null };
  if (
    arm.diagramId !== event.capture.diagramId ||
    arm.stamp.session !== event.capture.stamp.session ||
    arm.stamp.revision !== event.capture.stamp.revision
  )
    return { kind: "stale", arm: null };
  if (elementId === arm.source) return { kind: "same", arm, elementId };
  if (!scene.arrowAnchors.has(elementId)) return { kind: "unplaced", arm, elementId };
  return { kind: "connect", arm, from: arm.source, to: elementId };
}

type TargetCard = Point & { item: { id: string }; width: number; height: number };
type TargetScene<Card extends TargetCard> = {
  cards: readonly Card[];
  ghosts: readonly Card[];
  instanceCards: readonly Card[];
  arrowAnchors: ReadonlyMap<string, Card>;
};

/** Walk backwards through the painter's layers. Exclude the source before
 * accepting a hit so another eligible shape can win in an overlap. */
export function arrowTargetAt<Card extends TargetCard>(
  scene: TargetScene<Card>,
  source: string,
  point: Point,
): { kind: "target"; id: string; anchor: Card } | { kind: "source" | "blank" } {
  let touchesSource = false;
  for (const layer of [scene.instanceCards, scene.cards, scene.ghosts]) {
    for (let index = layer.length - 1; index >= 0; index--) {
      const card = layer[index];
      if (
        Math.abs(point.x - card.x) > card.width / 2 ||
        Math.abs(point.y - card.y) > card.height / 2
      )
        continue;
      const id = card.item.id;
      if (id === source) {
        touchesSource = true;
        continue;
      }
      const anchor = scene.arrowAnchors.get(id);
      if (anchor) return { kind: "target", id, anchor };
    }
  }
  return { kind: touchesSource ? "source" : "blank" };
}

// The displayed replica and its model element are different identities. A
// portable instance ID may even be the same as an unrelated card or arrow ID.
export function arrowEndpointForSelection(
  selection: CanvasSelection | null,
  scene: {
    arrowAnchors: ReadonlyMap<string, unknown>;
    instanceCards: readonly { instance: { id: string }; item: { id: string } }[];
  },
): string | null {
  if (!selection || selection.kind === "step") return null;
  const elementId =
    selection.kind === "instance"
      ? scene.instanceCards.find(({ instance }) => instance.id === selection.id)?.item.id
      : selection.id;
  return elementId && scene.arrowAnchors.has(elementId) ? elementId : null;
}
