import type { ArrowLayout, ArrowLayoutPatch, Diagram } from "./types";

export function projectArrowLayout(drawing: Diagram, arrow: string, patch: ArrowLayoutPatch) {
  const previous = drawing.arrowLayouts?.find((layout) => layout.arrow === arrow);
  const next: ArrowLayout = { arrow };
  const route = patch.route === undefined ? previous?.route : patch.route;
  const label = patch.label === undefined ? previous?.label : patch.label;
  const curve = patch.curve === undefined ? previous?.curve : patch.curve;
  const colour = patch.colour === undefined ? previous?.colour : patch.colour;
  const lineStyle = patch.lineStyle === undefined ? previous?.lineStyle : patch.lineStyle;
  if (colour) next.colour = colour;
  if (lineStyle) next.lineStyle = lineStyle;
  if (route) next.route = route;
  const fromRoute = previous?.route;
  const converting = route === "angled" && (fromRoute === "straight" || fromRoute === "curved");
  if (converting) next.elbowBase = fromRoute;
  else if (route === "angled" && previous?.elbowBase) next.elbowBase = previous.elbowBase;
  if (label) next.label = label;
  if (curve) next.curve = curve;
  if (patch.bends !== null) {
    // A conversion starts from the line the user sees, not stale bends
    // from a previous routing mode. An explicit bend edit still takes priority.
    const retained = converting ? undefined : previous?.bends;
    const first = patch.bends?.first === undefined ? retained?.first : patch.bends.first;
    const second = patch.bends?.second === undefined ? retained?.second : patch.bends.second;
    if (first || second)
      next.bends = { ...(first ? { first } : {}), ...(second ? { second } : {}) };
  }
  if (patch.anchors !== null) {
    const start =
      patch.anchors?.start === undefined ? previous?.anchors?.start : patch.anchors.start;
    const end = patch.anchors?.end === undefined ? previous?.anchors?.end : patch.anchors.end;
    if (start || end) next.anchors = { ...(start ? { start } : {}), ...(end ? { end } : {}) };
  }
  if (
    !next.route &&
    !next.label &&
    !next.curve &&
    !next.bends &&
    !next.anchors &&
    !next.colour &&
    !next.lineStyle
  ) {
    const retained = drawing.arrowLayouts?.filter((layout) => layout.arrow !== arrow);
    return retained?.length ? retained : undefined;
  }
  return previous
    ? drawing.arrowLayouts!.map((layout) => (layout.arrow === arrow ? next : layout))
    : [...(drawing.arrowLayouts ?? []), next];
}

export function updateArrowLayout(drawing: Diagram, arrow: string, patch: ArrowLayoutPatch) {
  const projected = projectArrowLayout(drawing, arrow, patch);
  if (projected) drawing.arrowLayouts = projected;
  else delete drawing.arrowLayouts;
}

/** Depiction removal never leaves local geometry attached to an undrawn arrow. */
export function pruneArrowLayouts(drawings: Diagram[]) {
  for (const drawing of drawings) {
    if (!drawing.arrowLayouts) continue;
    const retained = new Set(drawing.relationships);
    drawing.arrowLayouts = drawing.arrowLayouts.filter((layout) => retained.has(layout.arrow));
    if (!drawing.arrowLayouts.length) delete drawing.arrowLayouts;
  }
}
