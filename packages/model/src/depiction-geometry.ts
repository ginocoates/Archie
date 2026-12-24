import {
  legacyDrawingFontSize,
  type DepictionSize,
  type Diagram,
  type Element,
  type Model,
} from "./types";

export function drawingFontScale(model: Model) {
  return (model.presentation?.fontSize ?? legacyDrawingFontSize) / legacyDrawingFontSize;
}

export const defaultDepictionWidth = 216;
export const cardCornerRadius = 6;
export const personHeadHeight = 20;
export const componentBodyTop = 12;
export const cylinderCapDepth = 18;
export const bucketCapCentre = 8;
export const bucketCapRadius = 7;

export function depictsAtCustomWidth(kind: string, drawingKind: Diagram["kind"]) {
  return kind === "container" && drawingKind !== "dynamic";
}

export function depictionTopInset(shape: Element["shape"]) {
  return shape === "bucket" ? bucketCapCentre - bucketCapRadius : 0;
}

function units(char: string) {
  if (char.codePointAt(0)! > 255 || /[MW@%]/.test(char)) return 2;
  return 1;
}
export function wrap(value: string, columns: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.split("\n")) {
    let line = "",
      width = 0;
    for (const word of paragraph.split(/\s+/u)) {
      const size = Array.from(word).reduce((n, c) => n + units(c), 0);
      if (line && width + 1 + size > columns) {
        lines.push(line);
        line = "";
        width = 0;
      }
      if (line) {
        line += " ";
        width++;
      }
      for (const c of word) {
        if (line && width + units(c) > columns) {
          lines.push(line);
          line = "";
          width = 0;
        }
        line += c;
        width += units(c);
      }
    }
    lines.push(line);
  }
  return lines;
}
export type DepictionBaselines = {
  name: number[];
  technology: number[];
  kind: number;
  description: number[];
};

const verticalTextPadding = 14;
export const depictionDescriptionFontSize = 14;

function textHeader({ kind, shape }: Element) {
  if (kind === "person") return personHeadHeight;
  if (kind === "component") return componentBodyTop;
  if (kind === "node" || kind === "infrastructure") return 26;
  if (shape === "browser") return 18;
  if (shape === "shell") return 22;
  if (shape === "cylinder") return cylinderCapDepth * 2;
  if (shape === "folder") return 8;
  if (shape === "bucket") return bucketCapCentre + bucketCapRadius;
  return 0;
}

/** These body-local baselines drive both measurement and SVG drawing. */
function textBaselines(
  header: number,
  nameCount: number,
  technologyCount: number,
  descriptionCount: number,
  scale: number,
): DepictionBaselines {
  let baseline = header + verticalTextPadding + 18 * scale;
  const rows = (count: number, firstGap: number, step: number) =>
    Array.from({ length: count }, (_, i) => (baseline += (i ? step : firstGap) * scale));
  const name = rows(nameCount, 0, 22);
  const technology = rows(technologyCount, 28, 20);
  const kind = (baseline += (technologyCount ? 26 : 23) * scale);
  // Keep short, simple cards compact. A populated card separates its metadata
  // from the description with more space, without enlarging the body font.
  const description = rows(descriptionCount, technologyCount ? 30 : 26, 22);
  return { name, technology, kind, description };
}

export function depictionMetrics(
  item: Element,
  kind: Diagram["kind"],
  size?: DepictionSize,
  fontScale = 1,
) {
  const fixed = depictsAtCustomWidth(item.kind, kind) ? size : undefined;
  const width = fixed?.width ?? defaultDepictionWidth;
  const inset = item.kind === "component" ? 24 : 0;
  const columns = (base: number, surfaceInset = fontScale === 1 ? 0 : inset) =>
    Math.max(
      4,
      Math.floor((base * (width - 28 - surfaceInset)) / ((defaultDepictionWidth - 28) * fontScale)),
    );
  const name = wrap(item.name.trim() || item.id, columns(19));
  const description = item.responsibility
    ? wrap(
        item.responsibility,
        columns(Math.floor((21 * legacyDrawingFontSize) / depictionDescriptionFontSize), inset),
      )
    : [];
  const technology = item.technology ? wrap(item.technology, columns(19, inset)) : [];
  // Retain the existing automatic floor for sparse cards and presentation
  // sizes. Authored dimensions set a minimum surface, never a clipping limit.
  const extraTech =
    technology.length && (fontScale > 1 || technology.length > 1)
      ? (technology.length * 18 - 7) * fontScale
      : 0;
  const minimum =
    (58 + 21 * (name.length + description.length)) * Math.max(1, fontScale) +
    extraTech +
    (item.kind === "person" ? personHeadHeight : 0);
  const baselines = textBaselines(
    textHeader(item),
    name.length,
    technology.length,
    description.length,
    fontScale,
  );
  const lastLine = baselines.description.at(-1) ?? baselines.kind;
  const paddedHeight = Math.ceil(
    lastLine + 5 * fontScale + verticalTextPadding + (item.shape === "bucket" ? 4 : 0),
  );
  const height = Math.max(fixed?.height ?? 0, minimum, paddedHeight);
  return { width, height, name, description, technology, baselines, fixed };
}
