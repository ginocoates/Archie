import type { ArrowAnchor, Point } from "@archie/model/context";
import { bucketCapCentre, bucketCapRadius } from "@archie/model/depiction-geometry";
import { cardGeometry } from "./card-geometry";
import type { Card, InstanceCard } from "./scene";

export type AnchorCard = Pick<
  Card | InstanceCard,
  "x" | "y" | "width" | "height" | "shape" | "kind"
>;
type Side = ArrowAnchor["side"];
const componentBody = cardGeometry.componentInset;
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const arc = (ratio: number) => Math.sqrt(Math.max(0, 1 - ratio * ratio));
const rim = (along: number, span: number, radius: number) =>
  radius * (1 - arc((radius - Math.min(radius, along, span - along)) / radius));

export const anchorNormal: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** Maps a stored fraction to the outer silhouette, not decorative ink or text bounds. */
export function anchoredPort(card: AnchorCard, anchor: ArrowAnchor, inked = false): Point {
  const { width, height, kind, shape } = card;
  const left = card.x - width / 2;
  const top = card.y - height / 2;
  const offset = clamp(anchor.offset);
  const side = anchor.side;
  const horizontal = side === "top" || side === "bottom";
  let u = width * offset;
  let v = height * offset;
  if (kind === "component") {
    // Components have a narrower body and top tabs.
    u = componentBody.left + (width - componentBody.left) * offset;
    v = componentBody.top + (height - componentBody.top) * offset;
    const r = Math.min(
      componentBody.radius,
      (width - componentBody.left) / 2,
      (height - componentBody.top) / 2,
    );
    const inTab = [40, 104].find((x) => u >= x && u <= x + cardGeometry.tabWidth);
    if (side === "top") {
      return {
        x: left + u,
        y:
          top +
          (inTab === undefined
            ? componentBody.top + rim(u - componentBody.left, width - componentBody.left, r)
            : rim(u - inTab, cardGeometry.tabWidth, cardGeometry.tabRadius)),
      };
    }
    if (side === "bottom")
      return {
        x: left + u,
        y: top + height - rim(u - componentBody.left, width - componentBody.left, r),
      };
    const inset = rim(v - componentBody.top, height - componentBody.top, r);
    return { x: left + (side === "left" ? componentBody.left + inset : width - inset), y: top + v };
  }

  if (shape === "cylinder") {
    const crown = inked ? 12 : cardGeometry.cylinderCap;
    const cap = cardGeometry.cylinderCap;
    if (horizontal) {
      const fraction = arc(2 * offset - 1);
      return {
        x: left + u,
        y: top + (side === "top" ? crown * (1 - fraction) : height - cap * (1 - fraction)),
      };
    }
    const inset =
      v < crown
        ? (width / 2) * (1 - arc((v - crown) / crown))
        : v > height - cap
          ? (width / 2) * (1 - arc((v - height + cap) / cap))
          : 0;
    return { x: left + (side === "left" ? inset : width - inset), y: top + v };
  }

  if (shape === "bucket") {
    if (side === "top") {
      u = 6 + (width - 12) * offset;
      return { x: left + u, y: top + bucketCapCentre - bucketCapRadius * arc(2 * offset - 1) };
    }
    if (side === "bottom") return { x: left + 22 + (width - 44) * offset, y: top + height - 4 };
    v = bucketCapCentre + (height - 4 - bucketCapCentre) * offset;
    const inset = 6 + 16 * offset;
    return { x: left + (side === "left" ? inset : width - inset), y: top + v };
  }

  const floor = shape === "folder" ? 8 : 0;
  const radius = Math.min(
    kind === "person" ? cardGeometry.personRadius : cardGeometry.radius,
    width / 2,
    (height - floor) / 2,
  );
  if (side === "top" && kind === "person" && Math.abs(u - width / 2) <= cardGeometry.personHead)
    return {
      x: left + u,
      y: top - cardGeometry.personHead * arc((u - width / 2) / cardGeometry.personHead),
    };
  if (side === "top" && shape === "folder" && u >= 8 && u <= 62) {
    const flange = u < 10 ? 2 - (2 * (u - 8)) / 2 : u <= 52 ? 0 : (8 * (u - 52)) / 10;
    return { x: left + u, y: top + flange };
  }
  if (horizontal)
    return {
      x: left + u,
      y: top + (side === "top" ? floor + rim(u, width, radius) : height - rim(u, width, radius)),
    };
  v = floor + (height - floor) * offset;
  const inset = rim(v - floor, height - floor, radius);
  return { x: left + (side === "left" ? inset : width - inset), y: top + v };
}

/** Project a route's nominal bounding-box contact onto the painted C4 component.
 * Other card kinds retain their existing automatic routing. */
export function componentOutlinePort(card: AnchorCard, point: Point): Point {
  if (card.kind !== "component") return point;
  const x = point.x - (card.x - card.width / 2);
  const y = point.y - (card.y - card.height / 2);
  const distances: Record<Side, number> = {
    top: Math.abs(y),
    right: Math.abs(card.width - x),
    bottom: Math.abs(card.height - y),
    left: Math.abs(x),
  };
  const side = (Object.keys(distances) as Side[]).reduce((best, candidate) =>
    distances[best] < distances[candidate] ? best : candidate,
  );
  const horizontal = side === "top" || side === "bottom";
  const offset = horizontal
    ? (x - componentBody.left) / (card.width - componentBody.left)
    : (y - componentBody.top) / (card.height - componentBody.top);
  return anchoredPort(card, { side, offset });
}

export function anchorForPoint(card: AnchorCard, point: Point, inked = false): ArrowAnchor {
  const x = point.x - (card.x - card.width / 2);
  const y = point.y - (card.y - card.height / 2);
  const candidates = (Object.keys(anchorNormal) as Side[]).map((side) => {
    const horizontal = side === "top" || side === "bottom";
    let inset =
      card.kind === "component" ? (horizontal ? componentBody.left : componentBody.top) : 0;
    let span = horizontal ? card.width - inset : card.height - inset;
    if (card.kind !== "component" && card.shape === "bucket") {
      inset = side === "top" ? 6 : side === "bottom" ? 22 : bucketCapCentre;
      span = horizontal ? card.width - 2 * inset : card.height - 4 - inset;
    }
    if (!horizontal && card.shape === "folder") {
      inset = 8;
      span = card.height - inset;
    }
    const anchor = {
      side,
      offset: Math.round(clamp(((horizontal ? x : y) - inset) / span) * 1000) / 1000,
    };
    const port = anchoredPort(card, anchor, inked);
    return { anchor, distance: Math.hypot(port.x - point.x, port.y - point.y) };
  });
  return candidates.reduce((a, b) => (a.distance <= b.distance ? a : b)).anchor;
}

// Let a centre drop clear the anchor without making the perimeter harder to pin.
export function endpointDockRadius(card: AnchorCard): number {
  return Math.min(18, card.width / 4, card.height / 4);
}

export function anchorForEndpointDrag(
  card: AnchorCard,
  point: Point,
  inked = false,
): ArrowAnchor | null {
  return Math.hypot(point.x - card.x, point.y - card.y) <= endpointDockRadius(card)
    ? null
    : anchorForPoint(card, point, inked);
}
