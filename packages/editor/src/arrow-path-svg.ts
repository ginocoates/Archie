import type { Point } from "@archie/model/context";
import type { ArrowPath } from "./arrow-path";

const pair = ({ x, y }: Point) => `${x} ${y}`;

export function arrowPathSvg({ start, segments }: ArrowPath): string {
  return [
    "M" + pair(start),
    ...segments.map((segment) =>
      segment.kind === "line"
        ? "L" + pair(segment.end)
        : `C${pair(segment.control1)} ${pair(segment.control2)} ${pair(segment.end)}`,
    ),
  ].join(" ");
}
