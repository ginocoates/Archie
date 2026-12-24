import type { CanvasBounds } from "./canvas-viewport";
import type { Point } from "@archie/model/context";

type LabelBounds = { centre: Point; labelWidth: number; labelHeight: number };

// Partition the visible region into horizontal strips, omitting the union
// of the padded label boxes. Nonoverlapping subpaths clip identically in
// Chromium and in the PDF SVG renderer, without painting a label background.
export function labelStrokeClearance(frame: CanvasBounds, labels: readonly LabelBounds[]) {
  const events: { y: number; left: number; right: number; open: boolean; id: number }[] = [];
  for (const [id, { centre, labelWidth, labelHeight }] of labels.entries()) {
    if (!labelWidth || !labelHeight) continue;
    const left = Math.max(frame.left, centre.x - labelWidth / 2 - 3);
    const right = Math.min(frame.right, centre.x + labelWidth / 2 + 3);
    const top = Math.max(frame.top, centre.y - labelHeight / 2 - 3);
    const bottom = Math.min(frame.bottom, centre.y + labelHeight / 2 + 3);
    if (left >= right || top >= bottom) continue;
    events.push({ y: top, left, right, open: true, id });
    events.push({ y: bottom, left, right, open: false, id });
  }
  if (!events.length) return null;
  events.sort((a, b) => a.y - b.y);
  const active = new Map<number, (typeof events)[number]>();
  const parts: string[] = [];
  let previousY = frame.top;
  function emit(bottom: number) {
    if (bottom <= previousY) return;
    let x = frame.left;
    function rect(right: number) {
      if (right > x) parts.push(`M${x} ${previousY}H${right}V${bottom}H${x}Z`);
    }
    for (const interval of [...active.values()].sort((a, b) => a.left - b.left)) {
      rect(interval.left);
      x = Math.max(x, interval.right);
    }
    rect(frame.right);
    previousY = bottom;
  }
  for (const event of events) {
    emit(event.y);
    if (event.open) active.set(event.id, event);
    else active.delete(event.id);
  }
  emit(frame.bottom);
  return parts.join(" ");
}
