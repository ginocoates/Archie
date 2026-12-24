import { depictionMetrics, depictionTopInset, drawingFontScale } from "./depiction-geometry";
import { coordinateLimit } from "./schema";
import type { Diagram, Model, Point, SelectionLayout } from "./types";

export function applySelectionLayout(
  model: Model,
  drawing: Diagram,
  elements: string[],
  layout: SelectionLayout,
) {
  if (drawing.kind === "dynamic") throw Error("Selection layout is not available on interactions.");
  const ids = new Set(elements);
  if (ids.size !== elements.length) throw Error("The selection repeats a depiction.");
  const minimum = layout.type === "distribute-x" ? 3 : 2;
  if (ids.size < minimum) throw Error("Select at least " + minimum + " placed cards.");

  const fontScale = drawingFontScale(model);
  const elementsById = new Map(model.elements.map((item) => [item.id, item]));
  const selected = drawing.placements
    .filter((placement) => ids.has(placement.element))
    .map((placement) => {
      const item = elementsById.get(placement.element);
      if (!item) throw Error("A selected element is missing.");
      const { width, height } = depictionMetrics(item, drawing.kind, placement.size, fontScale);
      const topOffset = depictionTopInset(item.shape) - height / 2;
      return {
        placement,
        width,
        left: placement.x - width / 2,
        topOffset,
        top: placement.y + topOffset,
      };
    });
  if (selected.length !== ids.size)
    throw Error("The selection changed. Select the placed cards again.");

  const results = new Map<string, Point>();
  if (layout.type === "move") {
    for (const { placement } of selected) {
      results.set(placement.element, {
        x: placement.x + layout.delta.x,
        y: placement.y + layout.delta.y,
      });
    }
  } else if (layout.type === "align-left") {
    const left = Math.min(...selected.map((card) => card.left));
    for (const { width, placement } of selected)
      results.set(placement.element, { x: left + width / 2, y: placement.y });
  } else if (layout.type === "align-top") {
    const top = Math.min(...selected.map((card) => card.top));
    for (const { topOffset, placement } of selected)
      results.set(placement.element, { x: placement.x, y: top - topOffset });
  } else {
    // Stable sort: a tie uses the persistent order in the drawing.
    selected.sort((a, b) => a.left - b.left);
    let cursor = selected[0].left;
    const last = selected[selected.length - 1];
    const widthSum = selected.reduce((sum, { width }) => sum + width, 0);
    const gap = Math.max(0, (last.left + last.width - cursor - widthSum) / (selected.length - 1));
    for (const { width, placement } of selected) {
      results.set(placement.element, { x: cursor + width / 2, y: placement.y });
      cursor += width + gap;
    }
  }

  // Validate every result before writing any of them.
  for (const { x, y } of results.values())
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      Math.abs(x) > coordinateLimit ||
      Math.abs(y) > coordinateLimit
    )
      throw Error("The selection would move outside the drawing's coordinate range.");
  if (
    !selected.some(({ placement }) => {
      const next = results.get(placement.element)!;
      return Math.abs(next.x - placement.x) > 0.000001 || Math.abs(next.y - placement.y) > 0.000001;
    })
  )
    throw Error("The selection is already arranged at those positions.");
  for (const { placement } of selected) Object.assign(placement, results.get(placement.element));
}
