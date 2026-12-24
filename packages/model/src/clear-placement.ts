import { coordinateLimit } from "./schema";
import type { DepictionSize, Point } from "./types";

type SizedPoint = Point & { size?: DepictionSize };

// Keep a clear column (or row if the coordinate range is already packed).
// Sort the blocked intervals by their left/top edge, not by centre: a wide
// depiction can start before a narrower depiction that has an earlier centre.
function freeCoordinate(
  occupied: SizedPoint[],
  preferred: number,
  axis: keyof Point,
  incomingExtent: number,
): number | undefined {
  const dimension = axis === "x" ? "width" : "height";
  const intervals = occupied
    .map((point) => {
      const gap = Math.max(280, ((point.size?.[dimension] ?? 216) + incomingExtent) / 2 + 24);
      return { start: point[axis] - gap, end: point[axis] + gap };
    })
    .sort((a, b) => a.start - b.start);
  let low = -coordinateLimit;
  let best: number | undefined;
  for (const interval of [...intervals, { start: Infinity, end: Infinity }]) {
    const high = Math.min(coordinateLimit, interval.start);
    if (low <= high) {
      const candidate = Math.min(high, Math.max(low, preferred));
      if (best === undefined || Math.abs(candidate - preferred) < Math.abs(best - preferred))
        best = candidate;
    }
    low = Math.max(low, interval.end);
  }
  return best;
}

export function clearPlacement(
  occupied: SizedPoint[],
  preferred: Point,
  incomingSize?: DepictionSize,
): Point {
  const x = freeCoordinate(occupied, preferred.x, "x", incomingSize?.width ?? 216);
  if (x !== undefined) return { x, y: preferred.y };
  const y = freeCoordinate(occupied, preferred.y, "y", incomingSize?.height ?? 216);
  if (y !== undefined) return { x: preferred.x, y };
  throw Error("No clear placement is available in the destination.");
}
