import type { Point } from "@archie/model/context";

export type ArrowSegment =
  { kind: "line"; end: Point } | { kind: "cubic"; control1: Point; control2: Point; end: Point };

export type ArrowPath = { start: Point; segments: ArrowSegment[] };

export function linePath([start, ...ends]: Point[]): ArrowPath {
  return { start, segments: ends.map((end) => ({ kind: "line", end })) };
}

export function cubicPath([start, ...points]: Point[]): ArrowPath {
  const segments: ArrowSegment[] = [];
  for (let i = 0; i < points.length; i += 3) {
    segments.push({
      kind: "cubic",
      control1: points[i],
      control2: points[i + 1],
      end: points[i + 2],
    });
  }
  return { start, segments };
}

export function pathPoints({ start, segments }: ArrowPath): Point[] {
  return [
    start,
    ...segments.flatMap((s) => (s.kind === "line" ? [s.end] : [s.control1, s.control2, s.end])),
  ];
}
