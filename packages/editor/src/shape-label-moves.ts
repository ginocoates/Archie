import {
  applyIntent,
  attachedLabelElements,
  type Diagram,
  type Intent,
  type Model,
  type Point,
} from "@archie/model/context";
import type { EditIntent } from "./authority";
import { buildScene } from "./scene";

type Scene = ReturnType<typeof buildScene>;

/** Measure from the route's automatic origin, not the prior absolute label.
 * Unrelated arrows and automatic labels don't need a compensating offset. */
export function attachedLabelOrigins(
  scene: Scene,
  elements: ReadonlySet<string>,
  instance?: string,
): ReadonlyMap<string, Point> {
  const origins = new Map<string, Point>();
  const moved = (card: Scene["edges"][number]["startCard"]) =>
    instance ? "instance" in card && card.instance.id === instance : elements.has(card.item.id);
  for (const edge of scene.edges) {
    if (edge.authoredLabel && (moved(edge.startCard) || moved(edge.endCard))) {
      origins.set(edge.arrow.id, edge.labelOrigin);
    }
  }
  return origins;
}

/** Resolve an authoring edit before handing it to a session or persisting it.
 * Durable actions carry explicit label coordinates so old journal entries can
 * still replay with their original meaning. */
export function prepareDrawingEdit(
  model: Model,
  intent: EditIntent,
): { intent: Intent; model: Model } {
  if (
    intent.type !== "moveElement" &&
    intent.type !== "editElement" &&
    intent.type !== "moveInstance" &&
    intent.type !== "layoutSelection" &&
    intent.type !== "moveVisualGroup"
  )
    return { intent, model: applyIntent(model, intent) };

  const activeDiagramId = intent.type === "moveElement" ? intent.activeDiagramId : undefined;
  if (intent.type === "moveElement" && activeDiagramId !== undefined) {
    const { activeDiagramId: _activeDiagramId, ...placementMove } = intent;
    intent = placementMove;
  }

  const affectedElements = attachedLabelElements(model, intent);
  const movedInstance = intent.type === "moveInstance" ? intent.instanceId : undefined;
  let next: Model | undefined;
  const inDiagram = (drawing: Diagram) =>
    projectedLabelMoves(
      drawing,
      model,
      affectedElements,
      movedInstance,
      () => (next ??= applyIntent(model, intent)),
    );
  const drawing = model.diagrams.find((item) => item.id === intent.diagramId);
  const labelMoves = intent.labelMoves ?? (drawing ? inDiagram(drawing) : []);
  const child =
    intent.type === "moveElement" && activeDiagramId && activeDiagramId !== intent.diagramId
      ? model.diagrams.find((item) => item.id === activeDiagramId)
      : undefined;
  const inherited = child ? inDiagram(child) : [];

  if (!labelMoves.length && !inherited.length)
    return { intent, model: next ?? applyIntent(model, intent) };
  const committed = {
    ...intent,
    ...(labelMoves.length ? { labelMoves } : {}),
    ...(child && inherited.length
      ? { inheritedLabelMoves: { diagramId: child.id, moves: inherited } }
      : {}),
  };
  return { intent: committed, model: applyIntent(model, committed) };
}

function projectedLabelMoves(
  drawing: Diagram,
  model: Model,
  elements: ReadonlySet<string>,
  instance: string | undefined,
  getNext: () => Model,
) {
  if (!drawing.arrowLayouts?.some((item) => item.label)) return [];
  const before = buildScene(model, drawing);
  const origins = attachedLabelOrigins(before, elements, instance);
  if (!origins.size) return [];

  // Use the exact reducer for placement and the resulting boundary clearance.
  const next = getNext();
  const destination = next.diagrams.find((item) => item.id === drawing.id)!;
  const scene = buildScene(next, destination, undefined, origins);
  const original = new Map(before.edges.map((edge) => [edge.arrow.id, edge.centre]));
  return scene.edges.flatMap(({ arrow, centre }) => {
    const previous = original.get(arrow.id);
    return origins.has(arrow.id) && previous && (centre.x !== previous.x || centre.y !== previous.y)
      ? [{ arrowId: arrow.id, position: centre }]
      : [];
  });
}
