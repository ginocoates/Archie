import type { ArrowBends, ArrowRoute, Point } from "@archie/model/context";
import { cubicPath, linePath, type ArrowPath } from "./arrow-path";

type Endpoint = Point & { width: number; height: number };

export function rectangularPort(card: Endpoint, toward: Point): Point {
  const x = toward.x - card.x;
  const y = toward.y - card.y;
  const scale =
    1 / Math.max(Math.abs(x) / (card.width / 2), Math.abs(y) / (card.height / 2), 0.0001);
  return { x: card.x + x * scale, y: card.y + y * scale };
}

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export type ElbowControls = { handles: [Point, Point] };
type RoutedArrow = {
  path: ArrowPath;
  labelPoint: Point;
  overlay?: boolean;
  elbows?: ElbowControls;
};

/** Connect exact waypoints with orthogonal legs. Preserve the approach
 * axis from the legacy automatic route, inserting jogs only as needed. */
function routeFreeElbows(
  start: Point,
  end: Point,
  fallback: [Point, Point],
  bends: ArrowBends | undefined,
  approach: "x" | "y",
  overlay = false,
): RoutedArrow | null {
  if (!bends?.first && !bends?.second) return null;
  const waypoint = (bend: ArrowBends["first"], otherwise: Point): Point =>
    bend ? { x: bend.x, y: bend.y } : otherwise;
  const first = waypoint(bends.first, fallback[0]);
  const second = waypoint(bends.second, fallback[1]);
  const otherAxis = (axis: "x" | "y") => (axis === "x" ? "y" : "x");
  const cross = otherAxis(approach);
  // Leave the first control perpendicular to its incoming leg, and arrive
  // perpendicular to the second control's outgoing leg. Otherwise a drag
  // past an endpoint can double back on itself instead of making a corner.
  const firstAxis = first[cross] === start[cross] ? cross : approach;
  const secondAxis = second[cross] === end[cross] ? cross : approach;
  const bridge: Point[] = [];
  if (first.x !== second.x && first.y !== second.y) {
    if (firstAxis === secondAxis) {
      const halfway = (first[firstAxis] + second[firstAxis]) / 2;
      bridge.push({ ...first, [firstAxis]: halfway }, { ...second, [firstAxis]: halfway });
    } else {
      bridge.push({ ...first, [firstAxis]: second[firstAxis] });
    }
  }
  const points = [
    start,
    { ...start, [approach]: first[approach] },
    first,
    ...bridge,
    second,
    { ...end, [approach]: second[approach] },
    end,
  ].filter((p, i, list) => i === 0 || p.x !== list[i - 1].x || p.y !== list[i - 1].y);
  let remaining = (Math.abs(first.x - second.x) + Math.abs(first.y - second.y)) / 2;
  const inner = [first, ...bridge, second];
  let labelPoint = second;
  for (let i = 1; i < inner.length; i++) {
    const a = inner[i - 1];
    const b = inner[i];
    const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (length && remaining <= length) {
      const fraction = remaining / length;
      labelPoint = { x: a.x + fraction * (b.x - a.x), y: a.y + fraction * (b.y - a.y) };
      break;
    }
    remaining -= length;
  }
  return {
    path: linePath(points),
    labelPoint,
    elbows: { handles: [first, second] },
    ...(overlay ? { overlay: true } : {}),
  };
}

/** Authored styles choose a route; endpoint locations still follow the drawn cards. */
export function routeArrow<T extends Endpoint>(
  route: ArrowRoute,
  a: T,
  b: T,
  roof: number,
  bends?: ArrowBends,
  outline: (card: T, nominal: Point) => Point = (_card, nominal) => nominal,
): RoutedArrow {
  const gapX = Math.abs(a.x - b.x) - (a.width + b.width) / 2;
  const gapY = Math.abs(a.y - b.y) - (a.height + b.height) / 2;
  if (gapX <= 0 && gapY <= 0) {
    // Every forced mode needs a visible route while the boxes overlap. The
    // saved mode is unchanged; the two separate roof ports avoid a zero path.
    const limit = Math.min(a.y - a.height / 2 - 32, b.y - b.height / 2 - 32);
    const height = Math.min(roof, limit);
    const start = outline(a, { x: a.x - a.width / 4, y: a.y - a.height / 2 });
    const targetX = b.x + b.width / 4;
    const end = outline(b, { x: targetX === start.x ? b.x : targetX, y: b.y - b.height / 2 });
    const elbowA = { x: start.x, y: height };
    const elbowB = { x: end.x, y: height };
    const free =
      route === "angled" && routeFreeElbows(start, end, [elbowA, elbowB], bends, "y", true);
    if (free) return free;
    const points = [start, elbowA, elbowB, end];
    return {
      path: linePath(points),
      labelPoint: midpoint(elbowA, elbowB),
      overlay: true,
      ...(route === "angled" ? { elbows: { handles: [elbowA, elbowB] } } : {}),
    };
  }

  if (route === "straight") {
    const start = outline(a, rectangularPort(a, b));
    const end = outline(b, rectangularPort(b, a));
    const points = [start, end];
    return { path: linePath(points), labelPoint: midpoint(start, end) };
  }

  // Work in a coordinate system whose U axis is across the gap; transpose
  // when the open gap is vertical. Both styles approach the target normally.
  const horizontal = gapX > 0 && (gapY <= 0 || Math.abs(a.x - b.x) >= Math.abs(a.y - b.y));
  const orient = (u: number, v: number): Point => (horizontal ? { x: u, y: v } : { x: v, y: u });
  const aU = horizontal ? a.x : a.y;
  const bU = horizontal ? b.x : b.y;
  const nominalAV = horizontal ? a.y : a.x;
  const nominalBV = horizontal ? b.y : b.x;
  const direction = bU >= aU ? 1 : -1;
  const start = outline(
    a,
    orient(aU + (direction * (horizontal ? a.width : a.height)) / 2, nominalAV),
  );
  const end = outline(
    b,
    orient(bU - (direction * (horizontal ? b.width : b.height)) / 2, nominalBV),
  );
  const startU = horizontal ? start.x : start.y;
  const endU = horizontal ? end.x : end.y;
  const aV = horizontal ? start.y : start.x;
  const bV = horizontal ? end.y : end.x;
  const span = endU - startU;
  const middleU = startU + span / 2;

  if (route === "angled") {
    const uAxis = horizontal ? "x" : "y";
    if (aV === bV) {
      const lane = aV - 44;
      const elbowA = orient(startU + span / 3, lane);
      const elbowB = orient(endU - span / 3, lane);
      const free = routeFreeElbows(start, end, [elbowA, elbowB], bends, uAxis);
      if (free) return free;
      const points = [
        start,
        orient(startU + span / 3, aV),
        elbowA,
        elbowB,
        orient(endU - span / 3, aV),
        end,
      ];
      return {
        path: linePath(points),
        labelPoint: midpoint(elbowA, elbowB),
        elbows: { handles: [elbowA, elbowB] },
      };
    }
    const elbowA = orient(middleU, aV);
    const elbowB = orient(middleU, bV);
    const free = routeFreeElbows(start, end, [elbowA, elbowB], bends, uAxis);
    if (free) return free;
    const points = [start, elbowA, elbowB, end];
    return {
      path: linePath(points),
      labelPoint: midpoint(elbowA, elbowB),
      elbows: { handles: [elbowA, elbowB] },
    };
  }

  if (aV === bV) {
    const peak = orient(middleU, aV - 44);
    const c1 = orient(startU + span / 5, aV);
    const c2 = orient(middleU - span / 5, aV - 44);
    const c3 = orient(middleU + span / 5, aV - 44);
    const c4 = orient(endU - span / 5, bV);
    return {
      path: cubicPath([start, c1, c2, peak, c3, c4, end]),
      labelPoint: peak,
    };
  }
  const c1 = orient(middleU, aV);
  const c2 = orient(middleU, bV);
  return {
    path: cubicPath([start, c1, c2, end]),
    labelPoint: midpoint(c1, c2),
  };
}
