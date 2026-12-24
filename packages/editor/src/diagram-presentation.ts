import type { Diagram, Element } from "@archie/model/context";

export function elementCaption(element: Pick<Element, "name" | "id">) {
  return element.name.trim() || element.id;
}

export function drawingCaption(drawing: Pick<Diagram, "title" | "id">) {
  return drawing.title.trim() || "Untitled diagram (" + drawing.id + ")";
}

/** Preserve authored legends in older models; start generated legends hidden. */
export function diagramKeyVisible(drawing: Pick<Diagram, "key" | "keyVisible">): boolean {
  return (
    drawing.keyVisible ??
    Boolean(
      drawing.key && (drawing.key.notes.length || Object.keys(drawing.key.explanations).length),
    )
  );
}
