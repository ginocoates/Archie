import type { Diagram, Instance, Model, Relationship, Step } from "@archie/model/context";
import type { CanvasSelection } from "./canvas-selection";
import type { buildScene, Card } from "./scene";

export type InspectorScene = Pick<
  ReturnType<typeof buildScene>,
  "cards" | "ghosts" | "edges" | "subduedEdges"
>;
type InspectorArrow = InspectorScene["edges"][number] | InspectorScene["subduedEdges"][number];

export type InspectorSelection =
  | { kind: "none" }
  | { kind: "step"; step: Step; index: number; count: number }
  | {
      kind: "item";
      id: string;
      card?: Card;
      parent?: Card;
      arrow?: InspectorArrow;
      arrowParent?: Relationship;
      instance?: Instance;
    };

export function inspectSelection(
  model: Model,
  drawing: Diagram,
  scene: InspectorScene,
  selection: CanvasSelection | null,
): InspectorSelection {
  if (selection?.kind === "step") {
    const steps = drawing.steps ?? [];
    const index = steps.findIndex((step) => step.id === selection.id);
    const step = steps[index];
    return step ? { kind: "step", step, index, count: steps.length } : { kind: "none" };
  }
  if (!selection) return { kind: "none" };

  const { id } = selection;
  if (selection.kind === "instance") {
    const instance = drawing.instances?.find((item) => item.id === id);
    return instance ? { kind: "item", id, instance } : { kind: "none" };
  }
  const arrow =
    scene.edges.find((edge) => edge.arrow.id === id) ??
    scene.subduedEdges.find((edge) => edge.arrow.id === id);
  const parentArrowId = arrow?.arrow.parent?.arrow;
  return {
    kind: "item",
    id,
    card: scene.cards.find(({ item }) => item.id === id),
    parent: scene.ghosts.find(({ item }) => item.id === id),
    arrow,
    arrowParent: parentArrowId
      ? model.relationships.find((relationship) => relationship.id === parentArrowId)
      : undefined,
  };
}
