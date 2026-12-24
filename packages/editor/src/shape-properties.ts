import {
  depictionSizeLimits,
  type DepictionSize,
  type Element,
  type Intent,
  type Point,
  type TextAlignment,
} from "@archie/model/context";
import type { View } from "./authority";

export type ElementDraft = {
  type: "element";
  old: string | null;
  item: Element;
  focal: boolean;
  idEdited: boolean;
  position: Point;
  size?: DepictionSize;
  alignment?: TextAlignment;
};

/** Build a whole-element intent only at the authority seam. Resetting or
 * leaving a field unchanged must not create an Undo entry. */
export function shapeEdit(
  view: View,
  diagramId: string,
  id: string,
  draft: ElementDraft,
): Extract<Intent, { type: "editElement" }> | null {
  const model = view.model;
  const drawing = model?.diagrams.find((item) => item.id === diagramId);
  const element = model?.elements.find((item) => item.id === id);
  const placement = drawing?.placements.find((item) => item.element === id);
  if (!model || !drawing || !element || !placement)
    throw Error("The selected shape is no longer on this drawing.");
  const { item, position, focal, size, alignment } = draft;
  if (!item.id || item.id.trim() !== item.id)
    throw Error("Enter a non-blank identifier without surrounding spaces.");
  if (
    item.id !== id &&
    [...model.elements, ...model.diagrams, ...model.relationships].some((v) => v.id === item.id)
  )
    throw Error("That identifier is already used.");
  if (
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    Math.abs(position.x) > 1000000 ||
    Math.abs(position.y) > 1000000
  )
    throw Error("Enter a position between −1,000,000 and 1,000,000.");
  const dimensions =
    size && item.kind === "container" && drawing.kind !== "dynamic" ? size : undefined;
  if (
    dimensions &&
    (["width", "height"] as const).some(
      (key) =>
        !Number.isFinite(dimensions[key]) ||
        dimensions[key] < depictionSizeLimits[key].min ||
        dimensions[key] > depictionSizeLimits[key].max,
    )
  )
    throw Error("Enter a width and height within the allowed range.");
  const sameElement = (Object.keys({ ...element, ...item }) as (keyof Element)[]).every(
    (key) => element[key] === item[key],
  );
  if (
    sameElement &&
    position.x === placement.x &&
    position.y === placement.y &&
    focal === (model.focalSystem === id) &&
    (alignment ?? "center") === (placement.alignment ?? "center") &&
    (!dimensions ||
      (dimensions.width === placement.size?.width && dimensions.height === placement.size?.height))
  )
    return null;
  return {
    type: "editElement",
    previousId: id,
    diagramId,
    element: item,
    position,
    focal,
    ...(dimensions ? { size: dimensions } : {}),
    ...(alignment ? { alignment } : {}),
  };
}
