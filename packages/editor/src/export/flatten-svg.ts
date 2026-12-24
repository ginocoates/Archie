import type { bundledFonts } from "./font";
import { portableDrawingFont } from "../drawing-presentation";
import type { DrawingPresentation } from "@archie/model/context";
import { exportLimits } from "./contract";

export const svgNamespace = "http://www.w3.org/2000/svg";
const tags = new Set([
  "svg",
  "g",
  "defs",
  "marker",
  "clipPath",
  "rect",
  "path",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "line",
  "text",
  "tspan",
  "title",
  "desc",
  "metadata",
]);
const geometry = new Set([
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "d",
  "points",
  "cx",
  "cy",
  "rx",
  "ry",
  "r",
  "width",
  "height",
  "dx",
  "dy",
  "viewBox",
  "transform",
  "textLength",
  "lengthAdjust",
  "preserveAspectRatio",
  "clipPathUnits",
  "markerWidth",
  "markerHeight",
  "markerUnits",
  "refX",
  "refY",
  "orient",
  "data-element",
  "data-arrow",
  "data-diagram-note",
  "data-depiction-icon",
  "data-code-glyph",
  "data-group-header",
  "data-notation-key",
  "data-export-part",
  "data-ink-stroke",
]);
const refs = ["marker-start", "marker-mid", "marker-end", "clip-path"] as const;
const paint = [
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-opacity",
  "stroke-width",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "opacity",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "letter-spacing",
] as const;

function shade(value: string): string {
  const match = value.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*(\d+(?:\.\d+)?))?\)$/u,
  );
  if (!match) return value;
  const grey = Math.round(
    Number(match[1]) * 0.2126 + Number(match[2]) * 0.7152 + Number(match[3]) * 0.0722,
  );
  return match[4]
    ? `rgba(${grey}, ${grey}, ${grey}, ${match[4]})`
    : `rgb(${grey}, ${grey}, ${grey})`;
}

export function flattenSvg(
  root: SVGSVGElement,
  fonts: ReturnType<typeof bundledFonts>,
  grayscale: boolean,
  drawingFont: NonNullable<DrawingPresentation["font"]> = "sans",
): SVGSVGElement {
  const nodes = [root, ...root.querySelectorAll<SVGElement>("*")];
  if (nodes.length > exportLimits.svgNodes)
    throw Error("This drawing has too many export objects.");
  const localIds = new Map(
    nodes
      .filter((node) => node.id && tags.has(node.localName))
      .map((node, i) => [node.id, "arch-" + i]),
  );
  let count = 0;
  const clip = (reference: string) => {
    const match = reference.trim().match(/^url\(["']?#([^"')]+)["']?\)$/u);
    const id = match && localIds.get(match[1]);
    return id ? "url(#" + id + ")" : null;
  };
  function copy(source: SVGElement): SVGElement | null {
    if (!tags.has(source.localName)) return null;
    const style = getComputedStyle(source);
    if (style.display === "none" || style.visibility === "hidden") return null;
    if (++count > exportLimits.svgNodes) throw Error("This drawing has too many export objects.");
    const target = document.createElementNS(svgNamespace, source.localName);
    const key = localIds.get(source.id);
    if (key) target.setAttribute("id", key);
    for (const { name, value } of Array.from(source.attributes)) {
      if (geometry.has(name)) target.setAttribute(name, value);
    }
    for (const name of paint) {
      const value = style.getPropertyValue(name);
      if (value && !/url\(/iu.test(value))
        target.setAttribute(
          name,
          grayscale && (name === "stroke" || name === "fill") ? shade(value) : value,
        );
    }
    for (const name of refs) {
      const local = clip(source.getAttribute(name) ?? style.getPropertyValue(name));
      if (local) target.setAttribute(name, local);
    }
    if (source.localName === "text" || source.localName === "tspan") {
      target.setAttribute(
        "font-family",
        portableDrawingFont(drawingFont, source.textContent ?? ""),
      );
      // svg2pdf resolves the alignment baseline, not the dominant baseline.
      const baseline = style.getPropertyValue("alignment-baseline");
      if (baseline && baseline !== "auto") target.setAttribute("alignment-baseline", baseline);
    }
    if (source.localName === "svg") target.setAttribute("overflow", style.overflow || "hidden");
    for (const child of Array.from(source.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE)
        target.appendChild(document.createTextNode(child.textContent ?? ""));
      else if (child instanceof SVGElement) {
        const result = copy(child);
        if (result) target.appendChild(result);
      }
    }
    return target;
  }
  const output = copy(root) as SVGSVGElement | null;
  if (!output) throw Error("The accepted drawing could not be rendered.");
  for (const { family, licence, uri } of fonts) {
    const copyright = document.createElementNS(svgNamespace, "desc");
    copyright.textContent = licence;
    const font = document.createElementNS(svgNamespace, "style");
    font.textContent = `@font-face{font-family:${family};src:url("${uri}") format("truetype");font-weight:100 900;}`;
    output.prepend(font, copyright);
  }
  return output;
}
