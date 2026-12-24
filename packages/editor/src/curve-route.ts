import type { Point } from "@archie/model/context";
import { cubicPath, type ArrowPath } from "./arrow-path";

function unit(from: Point, to: Point, fallback: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return length > 0.01 ? { x: dx / length, y: dy / length } : fallback;
}

function shifted(point: Point, direction: Point, amount: number): Point {
  return { x: point.x + direction.x * amount, y: point.y + direction.y * amount };
}

// Two cubics pass through the dragged body point. Their shared tangent makes
// a smooth join, while the original port tangents keep both ends facing the
// same way, including ends pinned to a particular edge.
export function shapeCurve(base: ArrowPath, through: Point) {
  const start = base.start;
  const firstSegment = base.segments[0],
    lastSegment = base.segments.at(-1);
  if (!firstSegment || !lastSegment) return null;
  const end = lastSegment.end;
  const firstControl = firstSegment.kind === "cubic" ? firstSegment.control1 : firstSegment.end;
  const lastControl =
    lastSegment.kind === "cubic" ? lastSegment.control2 : (base.segments.at(-2)?.end ?? start);
  const chord = unit(start, end, { x: 1, y: 0 });
  const reverse = { x: -chord.x, y: -chord.y };
  const first = Math.max(1, Math.hypot(through.x - start.x, through.y - start.y) / 3);
  const last = Math.max(1, Math.hypot(end.x - through.x, end.y - through.y) / 3);
  const points = [
    start,
    shifted(start, unit(start, firstControl, chord), first),
    shifted(through, reverse, first),
    through,
    shifted(through, chord, last),
    shifted(end, unit(end, lastControl, reverse), last),
    end,
  ];
  return cubicPath(points);
}
