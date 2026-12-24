import { arrowPathSvg } from "@archie/editor/arrow-path-svg";
import { maximumMeasuredLabels, type LocalAgentLabelBounds } from "@archie/editor/authority";
import { buildScene, cardGeometry } from "@archie/editor/scene";
import type { Diagram } from "@archie/model/context";

const maximumGeometryItems = 512;
type Scene = ReturnType<typeof buildScene>;
type Bounds = { left: number; top: number; width: number; height: number };

export function parsePaintedLabels(value: unknown): LocalAgentLabelBounds[] | null {
  if (!Array.isArray(value) || value.length > maximumMeasuredLabels) return null;
  const keys = new Set<string>();
  const labels: LocalAgentLabelBounds[] = [];
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object") return null;
    const { kind, id, left, top, width, height } = candidate as LocalAgentLabelBounds;
    if (
      (kind !== "arrow" && kind !== "step") ||
      typeof id !== "string" ||
      !id.length ||
      id.length > 128 ||
      ![left, top, width, height].every((n) => Number.isFinite(n) && Math.abs(n) <= 600000) ||
      width < 0 ||
      height < 0
    )
      return null;
    const key = kind + ":" + id;
    if (keys.has(key)) return null;
    keys.add(key);
    labels.push({ kind, id, left, top, width, height });
  }
  return labels;
}

type Depiction = {
  key: string;
  id: string;
  elementId: string;
  kind: "element" | "instance" | "ghost";
  name: string;
  bounds: Bounds;
  centre: { x: number; y: number };
  zOrder: number;
  opaqueBox: boolean;
};
const right = (r: Bounds) => r.left + r.width;
const bottom = (r: Bounds) => r.top + r.height;

/** Four corners in a convex rounded rectangle prove the entire rectangle
 * is hidden inside its fill. This intentionally ignores its border stroke. */
export function insideRoundedBox(inner: Bounds, cover: Bounds) {
  if (
    inner.left < cover.left ||
    inner.top < cover.top ||
    right(inner) > right(cover) ||
    bottom(inner) > bottom(cover)
  )
    return false;
  const radius = Math.min(cardGeometry.radius, cover.width / 2, cover.height / 2);
  return [inner.left, right(inner)].every((x) =>
    [inner.top, bottom(inner)].every((y) => {
      const dx = Math.max(0, cover.left + radius - x, x - (right(cover) - radius));
      const dy = Math.max(0, cover.top + radius - y, y - (bottom(cover) - radius));
      return dx * dx + dy * dy <= radius * radius;
    }),
  );
}

function overlaps(depictions: Depiction[]) {
  const sorted = [...depictions].sort((a, b) => a.bounds.left - b.bounds.left);
  const pairs = [];
  for (const [index, a] of sorted.entries()) {
    for (let cursor = index + 1; cursor < sorted.length; cursor++) {
      const b = sorted[cursor];
      if (b.bounds.left >= right(a.bounds)) break;
      const top = Math.max(a.bounds.top, b.bounds.top);
      const height = Math.min(bottom(a.bounds), bottom(b.bounds)) - top;
      if (height <= 0) continue;
      const [under, over] = a.zOrder < b.zOrder ? [a, b] : [b, a];
      if (pairs.length >= 2048) throw Error("Too many overlaps to inspect in one drawing.");
      pairs.push({
        under: under.key,
        over: over.key,
        region: {
          left: b.bounds.left,
          top,
          width: Math.min(right(a.bounds), right(b.bounds)) - b.bounds.left,
          height,
        },
        fullyObscured: over.opaqueBox && insideRoundedBox(under.bounds, over.bounds),
      });
    }
  }
  return pairs;
}

export function drawingGeometry(drawing: Diagram, scene: Scene, labels: LocalAgentLabelBounds[]) {
  const labelsById = new Map(labels.map(({ kind, id, ...bounds }) => [kind + ":" + id, bounds]));
  const labelBounds = (kind: "arrow" | "step", id: string, hasText: boolean) => {
    if (!hasText) return null;
    const measured = labelsById.get(kind + ":" + id);
    if (!measured)
      throw Error("Painted label geometry is not ready. Inspect the resting drawing again.");
    return measured;
  };
  const depictions: Depiction[] = [];
  const add = (
    card: Scene["cards"][number] | Scene["instanceCards"][number],
    kind: Depiction["kind"],
    id = card.item.id,
  ) => {
    // The person head is centred at the body top and extends outside it.
    const extraTop = card.kind === "person" ? cardGeometry.personHead : 0;
    depictions.push({
      key: kind + ":" + id,
      id,
      elementId: card.item.id,
      kind,
      name: card.item.name,
      bounds: {
        left: card.x - card.width / 2,
        top: card.y - card.height / 2 - extraTop,
        width: card.width,
        height: card.height + extraTop,
      },
      centre: { x: card.x, y: card.y },
      zOrder: depictions.length,
      opaqueBox:
        (kind === "element" || kind === "instance") &&
        card.shape === "box" &&
        card.kind !== "person" &&
        card.kind !== "component",
    });
  };
  for (const card of scene.ghosts) add(card, "ghost");
  for (const card of scene.cards) add(card, "element");
  for (const card of scene.instanceCards) add(card, "instance", card.instance.id);
  if (
    depictions.length +
      scene.edges.length +
      scene.stepEdges.length +
      scene.groups.length +
      scene.notes.length >
    maximumGeometryItems
  )
    throw Error("This drawing is too large for a complete geometry inspection.");
  const layouts = new Map((drawing.arrowLayouts ?? []).map((layout) => [layout.arrow, layout]));
  const arrows = scene.edges.map((edge) => ({
    id: edge.arrow.id,
    kind: "arrow",
    source: edge.arrow.source,
    target: edge.arrow.target,
    label: edge.arrow.label,
    labelCentre: edge.centre,
    labelBounds: labelBounds("arrow", edge.arrow.id, edge.label.length > 0),
    route: layouts.get(edge.arrow.id)?.route ?? "automatic",
    path: arrowPathSvg(edge.path),
    start: edge.points[0],
    arrowhead: edge.points.at(-1),
  }));
  const steps = scene.stepEdges.map((edge) => ({
    id: edge.step.id,
    kind: "step",
    source: edge.step.from,
    target: edge.step.to,
    order: edge.number,
    label: edge.step.label,
    labelCentre: edge.centre,
    labelBounds: labelBounds("step", edge.step.id, edge.label.length > 0),
    path: arrowPathSvg(edge.path),
    start: edge.points[0],
    arrowhead: edge.points.at(-1),
  }));
  return {
    bounds: { left: scene.left, top: scene.top, width: scene.width, height: scene.height },
    depictions,
    overlaps: overlaps(depictions),
    arrows,
    steps,
    notes: scene.notes.map(({ note, bounds }) => ({ id: note.id, text: note.text, bounds })),
    groups: scene.groups.map(({ group, bounds, header }) => ({
      id: group.id,
      members: group.members,
      bounds,
      header,
    })),
  };
}
