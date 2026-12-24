import { coordinateLimit } from "@archie/model/schema";
import type { Point } from "@archie/model/context";

export function clampCurvePoint(point: Point): Point {
  const bound = (n: number) => Math.max(-coordinateLimit, Math.min(coordinateLimit, n));
  return { x: bound(point.x), y: bound(point.y) };
}
