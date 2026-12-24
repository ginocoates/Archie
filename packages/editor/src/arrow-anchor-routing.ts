import type { ArrowAnchors, ArrowRoute, Point } from "@archie/model/context";
import { anchorForPoint, anchoredPort, anchorNormal, type AnchorCard } from "./arrow-anchors";
import { cubicPath, linePath } from "./arrow-path";

type Bounds = { left: number; top: number; right: number; bottom: number };
const maxClearance = 14;
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const between = (a: number, b: number, x: number) => x > Math.min(a, b) && x < Math.max(a, b);
const centre = (points: Point[]) => {
  let length = 0;
  const spans = points.slice(1).map((p, i) => {
    const d = Math.hypot(p.x - points[i].x, p.y - points[i].y);
    length += d;
    return d;
  });
  let half = length / 2;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (half <= span && span) return interpolate(points[i], points[i + 1], half / span);
    half -= span;
  }
  return points[0];
};
const interpolate = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
function compact(points: Point[]): Point[] {
  return points.filter((point, i) => !i || !same(points[i - 1], point));
}
function reverses(a: Point | undefined, b: Point, c: Point | undefined) {
  return !!a && !!c && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0;
}
function clear(a: Point, b: Point, bounds: Bounds[]) {
  return bounds.every((r) => {
    if (a.x === b.x)
      return (
        !between(r.left, r.right, a.x) ||
        Math.max(a.y, b.y) <= r.top ||
        Math.min(a.y, b.y) >= r.bottom
      );
    return (
      !between(r.top, r.bottom, a.y) ||
      Math.max(a.x, b.x) <= r.left ||
      Math.min(a.x, b.x) >= r.right
    );
  });
}

type Join = { before?: Point; after?: Point };

/** Find the shortest Manhattan path on endpoint and padded-card sightlines. */
function orthogonal(from: Point, to: Point, boxes: Bounds[], join?: Join): Point[] {
  const tracks = (axis: "x" | "y", bounds: number[]) => {
    const values = [from[axis], to[axis], ...bounds];
    if (join) {
      // A short side step makes even collinear waypoints reachable without
      // reversing. Include outside tracks where an endpoint card blocks a jog.
      values.push(
        (from[axis] + to[axis]) / 2,
        Math.min(...values) - maxClearance,
        Math.max(...values) + maxClearance,
      );
    }
    return [...new Set(values)];
  };
  const xs = tracks(
    "x",
    boxes.flatMap((b) => [b.left, b.right]),
  );
  const ys = tracks(
    "y",
    boxes.flatMap((b) => [b.top, b.bottom]),
  );
  const points = xs.flatMap((x) => ys.map((y) => ({ x, y })));
  const start = points.findIndex((p) => same(p, from));
  const end = points.findIndex((p) => same(p, to));
  const costs = points.map((_, i) => (i === start ? 0 : Infinity));
  const previous = points.map(() => -1);
  const queue = new Set(points.map((_, i) => i));
  while (queue.size) {
    const i = [...queue].reduce((a, b) => (costs[a] <= costs[b] ? a : b));
    if (!Number.isFinite(costs[i]) || i === end) break;
    queue.delete(i);
    const a = points[i];
    for (const j of queue) {
      const b = points[j];
      if (
        (a.x !== b.x && a.y !== b.y) ||
        (join && reverses(i === start ? join.before : points[previous[i]], a, b)) ||
        (j === end && reverses(a, b, join?.after)) ||
        !clear(a, b, boxes)
      )
        continue;
      const cost = costs[i] + Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + 1;
      if (cost < costs[j]) {
        costs[j] = cost;
        previous[j] = i;
      }
    }
  }
  if (!Number.isFinite(costs[end])) return join ? [] : compact([from, { x: to.x, y: from.y }, to]);
  const path = [points[end]];
  for (let i = end; i !== start;) {
    i = previous[i];
    path.push(points[i]);
  }
  return path.reverse();
}

/** Reroute the leg at a reversing join without moving the shared waypoint. */
function removeReversals(legs: Point[][], boxes: Bounds[]) {
  const retry = (index: number) => {
    const leg = legs[index];
    const from = leg[0];
    const to = leg.at(-1)!;
    // An explicitly authored waypoint may be inside a padded endpoint box.
    // That box cannot constrain the leg that must reach or leave the point.
    const traversable = boxes.filter((b) =>
      [from, to].every((p) => !between(b.left, b.right, p.x) || !between(b.top, b.bottom, p.y)),
    );
    const candidate = orthogonal(from, to, traversable, {
      before: legs[index - 1]?.at(-2),
      after: legs[index + 1]?.[1],
    });
    if (candidate.length < 2) return false;
    legs[index] = candidate;
    return true;
  };
  for (let i = 1; i < legs.length; i++) {
    if (!reverses(legs[i - 1].at(-2), legs[i][0], legs[i][1])) continue;
    const outgoing = i < legs.length - 1 && retry(i);
    if (!outgoing && i > 1) retry(i - 1);
  }
}

function roundedRoute(points: Point[]) {
  const controls: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    if (c && ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y))) continue;
    const towards = (other: Point) =>
      interpolate(b, other, Math.min(0.28, 10 / Math.hypot(b.x - other.x, b.y - other.y)));
    const p = c ? towards(a) : b;
    const last = controls.at(-1)!;
    controls.push(interpolate(last, p, 1 / 3), interpolate(last, p, 2 / 3), p);
    if (c) {
      const q = towards(c);
      controls.push(interpolate(p, b, 2 / 3), interpolate(q, b, 2 / 3), q);
    }
  }
  return cubicPath(controls);
}

export function routeFixedAnchors(
  startCard: AnchorCard,
  endCard: AnchorCard,
  anchors: ArrowAnchors,
  automatic: { start: Point; end: Point },
  route: ArrowRoute | undefined,
  inked: boolean,
  bends: Point[] = [],
) {
  const startAnchor = anchors.start ?? anchorForPoint(startCard, automatic.start, inked);
  const endAnchor = anchors.end ?? anchorForPoint(endCard, automatic.end, inked);
  const start = anchors.start ? anchoredPort(startCard, startAnchor, inked) : automatic.start;
  const end = anchors.end ? anchoredPort(endCard, endAnchor, inked) : automatic.end;
  const ns = anchorNormal[startAnchor.side];
  const ne = anchorNormal[endAnchor.side];
  const normalComponent = (a: Point, b: Point, n: Point) => (b.x - a.x) * n.x + (b.y - a.y) * n.y;
  const startFacesEnd = !anchors.start || normalComponent(start, end, ns) > 0;
  const endFacesStart = !anchors.end || normalComponent(end, start, ne) > 0;
  if (route === "straight" || (!route && startFacesEnd && endFacesStart)) {
    const points = [start, end];
    // On a far-side target the card can hide the tip of an explicit Straight
    // route. Keep its line behind cards, but paint the tip above that face.
    return { path: linePath(points), labelPoint: centre(points), tipOverlay: !endFacesStart };
  }

  // In a narrow gap use smaller lead distances so the two padded boxes
  // remain disjoint and neither endpoint is accidentally trapped inside one.
  const gapX = Math.abs(startCard.x - endCard.x) - (startCard.width + endCard.width) / 2;
  const gapY = Math.abs(startCard.y - endCard.y) - (startCard.height + endCard.height) / 2;
  const clearance =
    Math.max(gapX, gapY) > 0 ? Math.min(maxClearance, Math.max(gapX, gapY) / 3) : maxClearance;
  const box = (card: AnchorCard): Bounds => ({
    left: card.x - card.width / 2 - clearance,
    right: card.x + card.width / 2 + clearance,
    top: card.y - card.height / 2 - clearance - (card.kind === "person" ? 20 : 0),
    bottom: card.y + card.height / 2 + clearance,
  });
  const boxes = [box(startCard), box(endCard)];
  const exit = (p: Point, n: Point, b: Bounds) => ({
    x: n.x ? (n.x < 0 ? b.left : b.right) : p.x,
    y: n.y ? (n.y < 0 ? b.top : b.bottom) : p.y,
  });
  const lead = exit(start, ns, boxes[0]);
  const approach = exit(end, ne, boxes[1]);
  const ordered = [lead, ...bends, approach];
  const pivots = route === "angled" ? compact(ordered) : ordered;
  const legs = [
    [start, lead],
    ...pivots.slice(1).map((p, i) => orthogonal(pivots[i], p, boxes)),
    [approach, end],
  ];
  if (route === "angled") removeReversals(legs, boxes);
  const points = compact(legs.flat());
  const labelPoint = centre(points);
  return { path: route === "curved" ? roundedRoute(points) : linePath(points), labelPoint };
}
