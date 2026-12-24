import {
  placementHomeId,
  resolveDrawingScope,
  type Diagram,
  type Model,
  type Relationship,
} from "@archie/model/context";

/** A new lineage link names the summary on the immediate parent drawing.
 * Lower-level owned endpoints project to the scope owner; contextual
 * endpoints keep their identity. Do not infer links or draw the summary. */
export function parentArrow(
  model: Model,
  diagram: Diagram,
  child: Pick<Relationship, "id" | "source" | "target">,
  parentId: unknown,
): NonNullable<Relationship["parent"]> {
  const scope = resolveDrawingScope(model, diagram);
  if (
    !scope ||
    !["container", "component", "code"].includes(diagram.kind) ||
    typeof parentId !== "string" ||
    parentId === child.id ||
    !scope.parent.relationships.includes(parentId)
  )
    throw Error("Choose a summary arrow on the immediate parent drawing.");
  const parent = model.relationships.find(({ id }) => id === parentId);
  const project = (id: string) => {
    const item = model.elements.find((element) => element.id === id);
    return item && placementHomeId(model, id, item.kind) === diagram.id ? scope.owner.id : id;
  };
  if (!parent || parent.source !== project(child.source) || parent.target !== project(child.target))
    throw Error(
      "The summary arrow must match the child’s endpoints and direction at the parent level.",
    );
  return { arrow: parent.id };
}
