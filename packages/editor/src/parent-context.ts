import {
  resolveDrawingScope,
  type Diagram,
  type Model,
  type Relationship,
} from "@archie/model/context";

/** Resolve the immediate parent context once for ghost cards and scope geometry. */
export function parentContext(
  model: Model,
  drawing: Diagram,
  arrows: ReadonlyMap<string, Relationship>,
) {
  const scope = resolveDrawingScope(model, drawing);
  if (!scope)
    return { parent: undefined, scopeElement: null, scopePlacement: null, ghostPlacements: [] };
  const { owner: scopeElement, parent, placement: scopePlacement } = scope;
  const owner = scopeElement.id;

  const related = new Set<string>();
  for (const id of parent.relationships) {
    const arrow = arrows.get(id);
    if (arrow?.source === owner) related.add(arrow.target);
    else if (arrow?.target === owner) related.add(arrow.source);
  }
  // A separately authored child arrow may need a parent endpoint even when
  // no parent summary exists for that connection.
  for (const id of drawing.relationships) {
    const arrow = arrows.get(id);
    if (arrow) {
      related.add(arrow.source);
      related.add(arrow.target);
    }
  }

  // A local depiction takes precedence over inherited context. This matches
  // the arrow anchor order: local card, local instance, then parent ghost.
  const local = new Set(drawing.placements.map((placement) => placement.element));
  for (const instance of drawing.instances ?? []) local.add(instance.element);

  return {
    parent,
    scopeElement,
    scopePlacement,
    ghostPlacements: parent.placements.filter(
      ({ element }) => element !== owner && related.has(element) && !local.has(element),
    ),
  };
}
