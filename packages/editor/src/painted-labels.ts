import { maximumMeasuredLabels, type LocalAgentLabelBounds } from "./authority";

/** Capture actual SVG text, not its nominal background paper. These text nodes
 * use untransformed canvas coordinates; getBBox excludes viewBox, zoom and scroll. */
export function measurePaintedLabels(viewport: HTMLElement | null): LocalAgentLabelBounds[] | null {
  const svg = viewport?.querySelector("svg.drawing[data-agent-geometry-resting=true]");
  if (!svg) return null;
  const text = svg.querySelectorAll<SVGTextElement>(
    "[data-arrow-label] > text.arrow-label, [data-step] > text.arrow-label",
  );
  if (text.length > maximumMeasuredLabels) return null;
  try {
    return Array.from(text, (node) => {
      const arrow = node.parentElement?.getAttribute("data-arrow-label");
      const step = node.parentElement?.getAttribute("data-step");
      const { x, y, width, height } = node.getBBox();
      return {
        kind: arrow ? "arrow" : "step",
        id: arrow ?? step ?? "",
        left: x,
        top: y,
        width,
        height,
      };
    });
  } catch {
    return null;
  }
}
