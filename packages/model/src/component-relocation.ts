import { pruneVisualGroups } from "./visual-annotations";
import { pruneArrowLayouts } from "./arrow-layout";
import { placementHomeCandidates, relationshipParentPlacements } from "./hierarchy";
import { validateModel } from "./schema";
import { clearPlacement } from "./clear-placement";
import type { Diagram, Intent, Model } from "./types";

export type RelocateComponent = Extract<Intent, { type: "relocateComponent" }>;
export type RelocationImpact =
  | { kind: "parent-group"; relationshipId: string }
  | { kind: "moved" | "not-drawn"; relationshipId: string; diagramId: string };

function relocationSource(model: Model, componentId: string) {
  const component = model.elements.find((item) => item.id === componentId);
  const placements =
    component?.kind === "component"
      ? placementHomeCandidates(model, componentId, component.kind)
      : [];
  const code = model.diagrams.find(
    (view) => view.kind === "code" && view.scope?.element === componentId,
  );
  return { placements, code };
}

export function canRelocateComponent(
  model: Model,
  diagramId: string,
  componentId: string,
): boolean {
  const { placements, code } = relocationSource(model, componentId);
  return (
    placements[0]?.id === diagramId && !!placements[0]?.scope && (placements.length === 1 || !!code)
  );
}

export function prepareComponentRelocation(
  before: Model,
  { diagramId, componentId, targetContainerId }: RelocateComponent,
  newDiagramId: string,
): { model: Model; targetId: string; impacts: RelocationImpact[] } {
  const targetContainer = before.elements.find((item) => item.id === targetContainerId);
  const origin = before.diagrams.find((view) => view.id === diagramId);
  const { placements, code } = relocationSource(before, componentId);
  if (!origin?.scope || placements[0] !== origin) {
    throw Error("Move the component from its owning diagram.");
  }
  if (!code && placements.length !== 1) throw Error("The component has ambiguous ownership.");
  if (targetContainer?.kind !== "container" || targetContainerId === origin.scope.element) {
    throw Error("Choose a different container.");
  }
  const targetHosts = placementHomeCandidates(before, targetContainerId, targetContainer.kind);
  if (!targetHosts.length)
    throw Error("Place the destination on its system’s container diagram first.");
  if (targetHosts.length > 1) throw Error("The destination is placed on multiple system diagrams.");
  if (placements.some((view) => view !== origin && view.scope?.element !== targetContainerId)) {
    throw Error("The component has placements in multiple other component diagrams.");
  }

  const model = structuredClone(before);
  const source = model.diagrams.find((view) => view.id === diagramId)!;
  let destination = model.diagrams.find(
    (view) => view.kind === "component" && view.scope?.element === targetContainerId,
  );
  if (!destination) {
    destination = {
      id: newDiagramId,
      kind: "component",
      title: targetContainer.name + " components",
      scope: { element: targetContainerId },
      placements: [],
      relationships: [],
    };
    model.diagrams.push(destination);
  }
  const moved = source.placements.find((placement) => placement.element === componentId)!;
  source.placements = source.placements.filter((placement) => placement !== moved);
  const existing = destination.placements.find((item) => item.element === componentId);
  if (existing) {
    delete existing.reference;
  } else {
    destination.placements.push({
      ...moved,
      ...clearPlacement(destination.placements, moved, moved.size),
    });
  }

  const relationships = new Map(model.relationships.map((relation) => [relation.id, relation]));
  const endpointsFor = (view: Diagram) =>
    new Set([
      ...view.placements.map(({ element }) => element),
      ...(view.instances ?? []).map(({ element }) => element),
      ...relationshipParentPlacements(model, view).map(({ element }) => element),
    ]);
  function drawable(relationshipId: string, endpoints: Set<string>) {
    const relation = relationships.get(relationshipId)!;
    return endpoints.has(relation.source) && endpoints.has(relation.target);
  }
  const impacts: RelocationImpact[] = [];
  const destinationEndpoints = endpointsFor(destination);
  const transferred = new Set<string>();
  for (const drawing of model.diagrams) {
    const endpoints = endpointsFor(drawing);
    drawing.relationships = drawing.relationships.filter((relationshipId) => {
      if (drawable(relationshipId, endpoints)) return true;
      const canMove = drawing === source && drawable(relationshipId, destinationEndpoints);
      impacts.push({
        kind: canMove ? "moved" : "not-drawn",
        relationshipId,
        diagramId: drawing.id,
      });
      if (canMove) transferred.add(relationshipId);
      return false;
    });
  }
  destination.relationships = [...new Set([...destination.relationships, ...transferred])];

  const movedDesign = new Set([
    componentId,
    ...(code?.placements ?? []).map(({ element }) => element),
  ]);
  for (const relation of model.relationships) {
    if (
      !relation.parent ||
      (!movedDesign.has(relation.source) && !movedDesign.has(relation.target))
    )
      continue;
    const parent = relationships.get(relation.parent.arrow)!;
    if (parent.source === origin.scope.element || parent.target === origin.scope.element) {
      impacts.push({ kind: "parent-group", relationshipId: relation.id });
    }
  }
  pruneArrowLayouts(model.diagrams);
  pruneVisualGroups(model.diagrams);
  return { model: validateModel(model), targetId: destination.id, impacts };
}
