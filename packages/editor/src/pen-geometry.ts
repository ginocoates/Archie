import type { Point } from "@archie/model/context";

const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const xy = ({ x, y }: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`;

function smoothSide(points: Point[]): string {
  return points
    .slice(1, -1)
    .map((point, i) => `Q${xy(point)} ${xy(mix(point, points[i + 2], 0.5))}`)
    .concat(`L${xy(points.at(-1)!)}`)
    .join(" ");
}

// A felt pen has a narrow start and lift-off, a broader middle, and slightly
// different growth on each side. Keep the centre within half a unit of the
// authored path and use a filled vector rather than a filter or random jitter.
function pressureContour(points: Point[], width: number, bias: number): string {
  if (points.length < 2) return "";
  const first: Point[] = [];
  const second: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const before = points[Math.max(0, i - 1)];
    const after = points[Math.min(i + 1, points.length - 1)];
    const length = distance(before, after);
    if (length < 0.001) return "";
    const t = i / (points.length - 1);
    const nx = -(after.y - before.y) / length;
    const ny = (after.x - before.x) / length;
    const pressure = Math.sin(Math.PI * t) ** 0.8;
    const half = width * (0.18 + pressure * (0.35 + bias * (t - 0.5) * 0.22));
    const lean = pressure * Math.sin(Math.PI * 2 * t + bias) * 0.48;
    first.push({ x: point.x + nx * (lean + half), y: point.y + ny * (lean + half) });
    second.push({ x: point.x + nx * (lean - half), y: point.y + ny * (lean - half) });
  }
  const tip = (point: Point, previous: Point) => {
    const amount = (width * 0.23) / distance(point, previous);
    return {
      x: point.x + (point.x - previous.x) * amount,
      y: point.y + (point.y - previous.y) * amount,
    };
  };
  const startCap = tip(points[0], points[1]);
  const endCap = tip(points.at(-1)!, points.at(-2)!);
  const decay = second.reverse();
  return `M${xy(first[0])} ${smoothSide(first)} Q${xy(endCap)} ${xy(decay[0])} ${smoothSide(decay)} Q${xy(startCap)} ${xy(first[0])} Z`;
}

function pointOnSegment(points: readonly Point[], i: number, t: number, cubic: boolean): Point {
  const a = points[i];
  if (!cubic) return mix(a, points[i + 1], t);
  const ac = mix(a, points[i + 1], t);
  const cc = mix(points[i + 1], points[i + 2], t);
  const cb = mix(points[i + 2], points[i + 3], t);
  return mix(mix(ac, cc, t), mix(cc, cb, t), t);
}

// Take the same line vertices or cubic control points as the painted route.
// Treat hard elbows as separate pen marks; the thin base route keeps the joins
// and terminal marker attached to the exact original SVG geometry.
export function penStroke(points: readonly Point[], width: number, cubic = false): string {
  const paths: string[] = [];
  const stride = cubic ? 3 : 1;
  for (let i = 0; i + stride < points.length; i += stride) {
    const a = points[i];
    const b = points[i + stride];
    if (distance(a, b) < 1) continue;
    const samples = Array.from({ length: 13 }, (_, j) => pointOnSegment(points, i, j / 12, cubic));
    paths.push(pressureContour(samples, width, i % 2 ? -0.7 : 0.8));
  }
  return paths.join(" ");
}

export function penRect(x: number, y: number, w: number, h: number, radius: number): string {
  const inset = Math.min(radius + 3, Math.min(w, h) / 3);
  const left = x + inset;
  const right = x + w - inset;
  const top = y + inset;
  const bottom = y + h - inset;
  return [
    [
      { x: left, y },
      { x: right, y },
    ],
    [
      { x: x + w, y: top },
      { x: x + w, y: bottom },
    ],
    [
      { x: right, y: y + h },
      { x: left, y: y + h },
    ],
    [
      { x, y: bottom },
      { x, y: top },
    ],
  ]
    .map((side, i) => penStroke(side, [3.9, 4.8, 5.1, 3.6][i]))
    .join(" ");
}

// Two adjacent cubic quarters closely follow an ellipse's SVG arc, including
// the same extrema. Useful for the database rim and circular C4 person head.
export function penArc(x: number, y: number, rx: number, ry: number, width: number): string {
  const k = 0.55228475;
  return penStroke(
    [
      { x: x - rx, y },
      { x: x - rx, y: y + k * ry },
      { x: x - k * rx, y: y + ry },
      { x, y: y + ry },
      { x: x + k * rx, y: y + ry },
      { x: x + rx, y: y + k * ry },
      { x: x + rx, y },
    ],
    width,
    true,
  );
}

// Keep the same dash phase as the Inked SVG route, then vary the pressure
// within each mark. The original caps remain visible for sub-pixel marks.
export function penDashes(
  points: readonly Point[],
  width: number,
  cubic: boolean,
  dotted: boolean,
): string {
  if (points.length < 2) return "";
  const samples = [points[0]];
  const stride = cubic ? 3 : 1;
  const resolution = cubic ? 32 : 1;
  for (let i = 0; i + stride < points.length; i += stride)
    for (let j = 1; j <= resolution; j++)
      samples.push(pointOnSegment(points, i, j / resolution, cubic));
  const lengths = [0];
  for (let i = 1; i < samples.length; i++)
    lengths.push(lengths[i - 1] + distance(samples[i - 1], samples[i]));
  const length = lengths.at(-1)!;
  const markLength = dotted ? 1 : 7;
  const period = markLength + 7;
  // Keep large exports bounded; long connectors still use the rounded dash paint.
  if (length / period > 160) return "";
  let i = 1;
  const sampleAt = (s: number) => {
    while (i < lengths.length - 1 && lengths[i] <= s) i++;
    const span = lengths[i] - lengths[i - 1];
    return span > 0 ? mix(samples[i - 1], samples[i], (s - lengths[i - 1]) / span) : samples[i];
  };
  const d: string[] = [];
  for (let from = 0; from + markLength <= length; from += period) {
    const samples = Array.from({ length: 5 }, (_, j) => sampleAt(from + (markLength * j) / 4));
    d.push(pressureContour(samples, width * (0.98 - 0.07 * Math.sin(from / 24)), 0.6));
  }
  return d.join(" ");
}
