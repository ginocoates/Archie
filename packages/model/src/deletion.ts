import { pruneVisualGroups } from "./visual-annotations";
import { pruneArrowLayouts } from "./arrow-layout";
import { ownedChildDiagramId, placementHomeId, relationshipParentPlacements } from "./hierarchy";
import { validateModel } from "./schema";
import type { Diagram, Element, Model, Relationship } from "./types";

type ImpactItem = { id: string; label: string };
type DrawingImpact = ImpactItem & {
  placements: ImpactItem[];
  relationships: ImpactItem[];
  steps: ImpactItem[];
  instances: ImpactItem[];
};
export type DeletionImpact = {
  target: ImpactItem;
  elements: ImpactItem[];
  drawings: ImpactItem[];
  relationships: ImpactItem[];
  ungrouped: ImpactItem[];
  views: DrawingImpact[];
};

function distinguishLabels<T extends { id: string }>(records: T[], labelOf: (item: T) => string) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const item of records) {
    const key = labelOf(item).trim().toLowerCase();
    if (seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  return (item: T): ImpactItem => {
    const label = labelOf(item);
    return {
      id: item.id,
      label: repeated.has(label.trim().toLowerCase()) ? `${label} (${item.id})` : label,
    };
  };
}

/** Model-wide planning is pure. Only the review authority may commit the result. */
export function prepareModelDeletion(before: Model, diagramId: string, targetId: string) {
  const views = new Map(before.diagrams.map((view) => [view.id, view]));
  const elements = new Map(before.elements.map((element) => [element.id, element]));
  const relationships = new Map(before.relationships.map((edge) => [edge.id, edge]));
  const target = elements.get(targetId);
  if (
    !target ||
    !views.get(diagramId)?.placements.some((placement) => placement.element === targetId)
  )
    throw Error("Choose a shape placed on the active drawing.");
  const namedElement = distinguishLabels(before.elements, (element) => element.name);
  const elementItem = (id: string) => namedElement(elements.get(id)!);
  const drawingItem = distinguishLabels(before.diagrams, (view) => view.title);
  const relationshipItem = distinguishLabels<Relationship>(
    before.relationships,
    (edge) => edge.label || edge.id,
  );

  const removedElements = new Set<string>();
  const removedDrawings = new Set<string>();
  const visiting = new Set<string>();
  function own(elementId: string) {
    if (visiting.has(elementId)) throw Error("The model contains a circular ownership path.");
    if (removedElements.has(elementId)) return;
    visiting.add(elementId);
    removedElements.add(elementId);
    const childId = ownedChildDiagramId(before, elementId);
    const child = childId ? views.get(childId) : undefined;
    if (child) {
      removedDrawings.add(child.id);
      for (const placement of child.placements) {
        const item = elements.get(placement.element);
        if (item && placementHomeId(before, item.id, item.kind) === child.id) own(item.id);
      }
    }
    visiting.delete(elementId);
  }
  own(targetId);

  const removedRelationships = new Set(
    before.relationships
      .filter((edge) => removedElements.has(edge.source) || removedElements.has(edge.target))
      .map((edge) => edge.id),
  );
  const result = structuredClone(before);
  result.elements = result.elements.filter((element) => !removedElements.has(element.id));
  result.relationships = result.relationships.filter((edge) => !removedRelationships.has(edge.id));
  const ungrouped: ImpactItem[] = [];
  for (const relation of result.relationships) {
    if (!relation.parent || !removedRelationships.has(relation.parent.arrow)) continue;
    ungrouped.push(relationshipItem(relation));
    delete relation.parent;
  }
  if (result.focalSystem && removedElements.has(result.focalSystem)) result.focalSystem = null;
  result.diagrams = result.diagrams.filter((view) => !removedDrawings.has(view.id));
  for (const view of result.diagrams) {
    view.placements = view.placements.filter((p) => !removedElements.has(p.element));
    if (view.steps)
      view.steps = view.steps.filter(
        (step) => !removedElements.has(step.from) && !removedElements.has(step.to),
      );
    if (view.instances)
      view.instances = view.instances.filter((item) => !removedElements.has(item.element));
  }
  // Filter after every placement change so parent context and local replicas
  // use the same endpoint rules as portable-file validation.
  for (const view of result.diagrams) {
    const endpoints = new Set([
      ...view.placements.map((placement) => placement.element),
      ...(view.instances ?? []).map((instance) => instance.element),
      ...relationshipParentPlacements(result, view).map((placement) => placement.element),
    ]);
    view.relationships = view.relationships.filter((id) => {
      const edge = relationships.get(id);
      return (
        edge &&
        !removedRelationships.has(id) &&
        endpoints.has(edge.source) &&
        endpoints.has(edge.target)
      );
    });
  }

  pruneArrowLayouts(result.diagrams);
  pruneVisualGroups(result.diagrams);
  const model = validateModel(result);
  const remaining = new Map(model.diagrams.map((view) => [view.id, view]));
  const visuals: DrawingImpact[] = [];
  for (const view of before.diagrams) {
    const after = remaining.get(view.id);
    const placementIds = new Set(after?.placements.map((item) => item.element));
    const relationIds = new Set(after?.relationships);
    const stepIds = new Set(after?.steps?.map((item) => item.id));
    const instanceIds = new Set(after?.instances?.map((item) => item.id));
    const placements = view.placements
      .filter((item) => !placementIds.has(item.element))
      .map((item) => elementItem(item.element));
    const edges = view.relationships
      .filter((id) => !relationIds.has(id))
      .map((id) => relationshipItem(relationships.get(id)!));
    const steps = (view.steps ?? [])
      .filter((item) => !stepIds.has(item.id))
      .map((item) => ({ id: item.id, label: item.label || item.id }));
    const instances = (view.instances ?? [])
      .filter((item) => !instanceIds.has(item.id))
      .map((item) => ({ id: item.id, label: elementItem(item.element).label + " ×" + item.count }));
    if (placements.length || edges.length || steps.length || instances.length)
      visuals.push({ ...drawingItem(view), placements, relationships: edges, steps, instances });
  }
  const impact: DeletionImpact = {
    target: elementItem(target.id),
    elements: [...removedElements].map(elementItem),
    drawings: [...removedDrawings].map((id) => drawingItem(views.get(id)!)),
    relationships: [...removedRelationships].map((id) => relationshipItem(relationships.get(id)!)),
    ungrouped,
    views: visuals,
  };
  return { model, impact };
}
