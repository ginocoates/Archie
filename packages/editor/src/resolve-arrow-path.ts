import type {
  ArrowAnchors,
  ArrowBends,
  ArrowLayout,
  ArrowRoute,
  Point,
} from "@archie/model/context";
import { componentOutlinePort, type AnchorCard } from "./arrow-anchors";
import { routeFixedAnchors } from "./arrow-anchor-routing";
import { linePath, type ArrowPath } from "./arrow-path";
import { rectangularPort, routeArrow } from "./arrow-routing";
import { shapeCurve } from "./curve-route";

type RouteLayout = {
  route?: ArrowRoute;
  elbowBase?: ArrowLayout["elbowBase"];
  anchors?: ArrowAnchors;
  bends?: ArrowBends;
  curve?: Point;
};
type RouteRequest = {
  from: AnchorCard;
  to: AnchorCard;
  layout?: RouteLayout;
  obstacles: readonly AnchorCard[];
  labelSize: { width: number; height: number };
  roof: number;
  lane?: number;
  avoidObstacles: boolean;
  self: boolean;
  inked: boolean;
};

function automaticPath({
  from,
  to,
  obstacles,
  labelSize,
  lane,
  avoidObstacles,
  self,
}: RouteRequest) {
  const port = (card: AnchorCard, toward: Point) =>
    componentOutlinePort(card, rectangularPort(card, toward));
  const start = port(from, to),
    end = port(to, from);
  const labelPoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const intersects = (card: AnchorCard) =>
    Math.abs(labelPoint.x - card.x) < (labelSize.width + card.width) / 2 + 5 &&
    Math.abs(labelPoint.y - labelSize.height / 2 - 5 - card.y) <
      (labelSize.height + card.height) / 2 + 5;
  if (lane === undefined && !(avoidObstacles && (self || obstacles.some(intersects)))) {
    return { path: linePath([start, end]), labelPoint };
  }
  const top = lane ?? Math.min(from.y - from.height / 2, to.y - to.height / 2) - 32;
  const towards = to.x >= from.x ? 1 : -1;
  const first = { x: from.x + (towards * from.width) / 4, y: top };
  const second = { x: to.x - (towards * to.width) / 4, y: top };
  return {
    path: linePath([port(from, first), first, second, port(to, second)]),
    labelPoint: { x: (first.x + second.x) / 2, y: top },
  };
}

function routeGuides(path: ArrowPath, body?: Point): [Point, Point, Point] {
  const points = [path.start];
  let start = path.start;
  for (const segment of path.segments) {
    if (segment.kind === "cubic") {
      for (let step = 1; step < 16; step++) {
        const t = step / 16;
        const u = 1 - t;
        const axis = (key: "x" | "y") =>
          u ** 3 * start[key] +
          3 * u ** 2 * t * segment.control1[key] +
          3 * u * t ** 2 * segment.control2[key] +
          t ** 3 * segment.end[key];
        points.push({ x: axis("x"), y: axis("y") });
      }
    }
    points.push(segment.end);
    start = segment.end;
  }
  const lengths = points
    .slice(1)
    .map((point, index) => Math.hypot(point.x - points[index].x, point.y - points[index].y));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const at = (distance: number) => {
    let remaining = distance;
    for (const [index, length] of lengths.entries()) {
      if (length && remaining <= length) {
        const a = points[index],
          b = points[index + 1];
        return {
          x: a.x + ((b.x - a.x) * remaining) / length,
          y: a.y + ((b.y - a.y) * remaining) / length,
        };
      }
      remaining -= length;
    }
    return points.at(-1)!;
  };
  const split = body && points.findIndex((point) => point.x === body.x && point.y === body.y);
  if (body && split && split > 0 && split < points.length - 1) {
    const distance = lengths.slice(0, split).reduce((sum, length) => sum + length, 0);
    return [at(distance / 2), body, at((distance + total) / 2)];
  }
  return [at(total / 3), at(total / 2), at((2 * total) / 3)];
}

export function resolveArrowPath(request: RouteRequest) {
  const { from, to, layout, roof, inked, labelSize } = request;
  const elbowBase = layout?.route === "angled" ? layout.elbowBase : undefined;
  const route = elbowBase ?? layout?.route;
  const authored = route
    ? routeArrow(route, from, to, roof, layout?.bends, componentOutlinePort)
    : undefined;
  const base = authored ?? automaticPath(request);
  const anchors = layout?.anchors;
  const fixed =
    anchors?.start || anchors?.end
      ? routeFixedAnchors(
          from,
          to,
          anchors,
          { start: base.path.start, end: base.path.segments.at(-1)?.end ?? base.path.start },
          route,
          inked,
          layout?.bends?.first || layout?.bends?.second ? authored?.elbows?.handles : undefined,
        )
      : undefined;
  const initial = fixed ?? base;
  const curve = route === "curved" ? (layout?.curve ?? initial.labelPoint) : undefined;
  // Match the original curve, including a manually dragged body and the
  // editable fallback curve used when overlapping shapes need a roof detour.
  const customCurve =
    curve && (layout?.curve || initial.path.segments[0]?.kind !== "cubic")
      ? shapeCurve(initial.path, curve)
      : null;
  const initialPath = customCurve ?? initial.path;
  const guides = elbowBase
    ? routeGuides(initialPath, elbowBase === "curved" ? layout?.curve : undefined)
    : undefined;
  const bends = elbowBase ? layout?.bends : undefined;
  const hasBends = !!(bends?.first || bends?.second);
  const handles: [Point, Point] | undefined = guides
    ? [bends?.first ?? guides[0], bends?.second ?? guides[2]]
    : authored?.elbows?.handles;
  const pivots =
    guides && handles && (hasBends || elbowBase === "curved")
      ? hasBends
        ? handles
        : [handles[0], guides[1], handles[1]]
      : undefined;
  const adjusted = pivots
    ? routeFixedAnchors(
        from,
        to,
        anchors ?? {},
        { start: initialPath.start, end: initialPath.segments.at(-1)?.end ?? initialPath.start },
        "angled",
        inked,
        pivots,
      )
    : undefined;
  const routed = adjusted ?? initial;
  const curveBody = layout?.route === "curved" ? curve : undefined;
  const labelPoint = curveBody ?? routed.labelPoint;
  return {
    path: adjusted?.path ?? initialPath,
    labelOrigin: { x: labelPoint.x, y: labelPoint.y - labelSize.height / 2 - 5 },
    curveBody,
    elbows: handles && { handles },
    authoredRoute: !!authored || !!fixed,
    overlay:
      authored?.overlay === true ||
      (!!fixed &&
        Math.abs(from.x - to.x) < (from.width + to.width) / 2 &&
        Math.abs(from.y - to.y) < (from.height + to.height) / 2),
    tipOverlay: !adjusted && fixed?.tipOverlay === true,
  };
}
