import { clearPlacement } from "./clear-placement";
import { relationshipParentPlacements } from "./hierarchy";
import type { Model, Point, Relationship } from "./types";

export function isSharedLandscapeArrow(model: Model, diagramId: string, relationshipId: string) {
  const landscapes = model.diagrams.filter(
    (diagram) => diagram.kind === "landscape" && diagram.relationships.includes(relationshipId),
  );
  return landscapes.length > 1 && landscapes.some((diagram) => diagram.id === diagramId);
}

/** The preview shows the exact additions the atomic edit will author. */
export function previewSharedArrowRetarget(
  model: Model,
  diagramId: string,
  arrow: Pick<Relationship, "id" | "source" | "target">,
): { diagramId: string; elementId: string; position: Point }[] {
  const old = model.relationships.find((relation) => relation.id === arrow.id);
  if (
    !old ||
    !isSharedLandscapeArrow(model, diagramId, arrow.id) ||
    (old.source === arrow.source && old.target === arrow.target)
  )
    return [];
  const elements = new Map(model.elements.map((element) => [element.id, element]));
  return model.diagrams
    .filter((view) => view.relationships.includes(arrow.id))
    .flatMap((view) => {
      const occupied = [...view.placements];
      const endpoints = new Set([
        ...occupied.map((placement) => placement.element),
        ...(view.instances ?? []).map((placement) => placement.element),
        ...relationshipParentPlacements(model, view).map((placement) => placement.element),
      ]);
      return [...new Set([arrow.source, arrow.target])].flatMap((elementId) => {
        if (endpoints.has(elementId)) return [];
        const candidate = elements.get(elementId);
        if (!candidate) throw Error("Choose an element from the model.");
        if (
          view.kind !== "landscape" ||
          (candidate.kind !== "person" && candidate.kind !== "system")
        ) {
          throw Error(
            `“${candidate.name}” is not on “${view.title}”. Place it there before changing this relationship.`,
          );
        }
        const previous = elementId === arrow.target ? old.target : old.source;
        const preferred = occupied.find((placement) => placement.element === previous) ?? {
          x: 220,
          y: 140,
        };
        const position = clearPlacement(occupied, preferred);
        occupied.push({ element: elementId, ...position });
        endpoints.add(elementId);
        return [{ diagramId: view.id, elementId, position }];
      });
    });
}
