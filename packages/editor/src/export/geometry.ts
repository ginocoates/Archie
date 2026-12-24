import { exportLimits } from "./contract";

export type ExportSize = { width: number; height: number };
export type Tile = { x: number; y: number; width: number; height: number };
export const printMargin = 12;
export const pageOverlap = 6;
const pixelsPerMm = 96 / 25.4;

function valid(size: ExportSize) {
  return (
    Number.isFinite(size.width) && Number.isFinite(size.height) && size.width > 0 && size.height > 0
  );
}

export function rasterSize(world: ExportSize, scale: number): ExportSize {
  if (!valid(world) || !Number.isInteger(scale) || scale < 1 || scale > 3)
    throw Error("Choose an export scale between 1× and 3×.");
  const width = Math.ceil(world.width * scale);
  const height = Math.ceil(world.height * scale);
  if (
    width > exportLimits.dimension ||
    height > exportLimits.dimension ||
    width * height > exportLimits.pixels
  )
    throw Error("This PNG is too large. Choose a lower scale or export SVG instead.");
  return { width, height };
}

export function* rasterTiles(size: ExportSize): Iterable<Tile> {
  for (let y = 0; y < size.height; y += exportLimits.tilePixels)
    for (let x = 0; x < size.width; x += exportLimits.tilePixels)
      yield {
        x,
        y,
        width: Math.min(exportLimits.tilePixels, size.width - x),
        height: Math.min(exportLimits.tilePixels, size.height - y),
      };
}

function pageStarts(extent: number, span: number, protectedBands: [number, number][]) {
  const starts = [0];
  const overlap = pageOverlap * pixelsPerMm;
  while (starts.at(-1)! + span < extent) {
    const start = starts.at(-1)!;
    const end = start + span;
    let next = end - overlap;
    // Expand overlap when the boundary cuts a label, so its next copy can
    // be read whole at the chosen physical scale. Refuse degenerate strides.
    for (const [lo, hi] of protectedBands)
      if (lo < next && hi > end && hi - lo < span - 8 && lo - 4 > start + span / 4)
        next = Math.min(next, Math.floor(lo - 4));
    starts.push(next);
    if (starts.length > exportLimits.pages) break;
  }
  return starts;
}

export function pdfPages(
  world: ExportSize,
  paper: "portrait" | "landscape",
  paging: "fit" | "tile",
  protectedText: readonly Tile[] = [],
) {
  if (!valid(world)) throw Error("There is no drawable area to export.");
  const sheet = paper === "portrait" ? { width: 210, height: 297 } : { width: 297, height: 210 };
  const area = { width: sheet.width - 2 * printMargin, height: sheet.height - 2 * printMargin };
  if (paging === "fit") {
    const scale = Math.min(area.width / world.width, area.height / world.height, 1 / pixelsPerMm);
    return { sheet, scale, tiles: [{ x: 0, y: 0, ...world }] };
  }
  const width = area.width * pixelsPerMm;
  const height = area.height * pixelsPerMm;
  const xStarts = pageStarts(
    world.width,
    width,
    protectedText.map(({ x, width }) => [x, x + width]),
  );
  const yStarts = pageStarts(
    world.height,
    height,
    protectedText.map(({ y, height }) => [y, y + height]),
  );
  if (xStarts.length * yStarts.length > exportLimits.pages)
    throw Error("This drawing would exceed 24 pages. Choose Fit on one page or export SVG.");
  const tiles: Tile[] = [];
  for (const y of yStarts)
    for (const x of xStarts)
      tiles.push({
        x,
        y,
        width: Math.min(width, world.width - x),
        height: Math.min(height, world.height - y),
      });
  return { sheet, scale: 1 / pixelsPerMm, tiles };
}

/** Use the full printable A4 area for vector diagrams without blowing up tiny sketches. */
export function modelPdfPage(world: ExportSize, choice: "portrait" | "landscape" | "auto") {
  if (!valid(world)) throw Error("There is no drawable area to export.");
  const paper =
    choice === "auto" ? (world.width >= world.height ? "landscape" : "portrait") : choice;
  const sheet = paper === "portrait" ? { width: 210, height: 297 } : { width: 297, height: 210 };
  const scale = Math.min(
    (sheet.width - 2 * printMargin) / world.width,
    (sheet.height - 2 * printMargin) / world.height,
    0.4,
  );
  const width = world.width * scale;
  const height = world.height * scale;
  return { paper, width, height, x: (sheet.width - width) / 2, y: (sheet.height - height) / 2 };
}
