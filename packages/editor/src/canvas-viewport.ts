import { coordinateLimit } from "@archie/model/schema";
import { flushSync } from "react-dom";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";

export const zoomLevels = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export type CanvasZoom = number;
export type CanvasBounds = { left: number; top: number; right: number; bottom: number };
type Point = { x: number; y: number };

export function zoomLabel(zoom: CanvasZoom) {
  const percent = zoom * 100;
  return (percent < 1 ? Number(percent.toPrecision(2)) : Math.round(percent)) + "%";
}

export function fitZoom(
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
) {
  return Math.min(
    2,
    Math.max(1, viewportWidth - 32) / width,
    Math.max(1, viewportHeight - 32) / height,
  );
}

/** Expand only the sides panning would run into. Keep a viewport-sized runway
 * in world coordinates so normal pointer moves don't rebuild the SVG frame. */
export function extendPanBounds(
  frame: CanvasBounds,
  scroll: Point,
  delta: Point,
  viewport: { width: number; height: number },
  zoom: CanvasZoom,
  worldLimit: number,
): CanvasBounds | null {
  const left = scroll.x + delta.x;
  const top = scroll.y + delta.y;
  const right = left + viewport.width;
  const bottom = top + viewport.height;
  const next = {
    left:
      left < 0
        ? Math.min(frame.left, Math.max(-worldLimit, frame.left + (left - viewport.width) / zoom))
        : frame.left,
    top:
      top < 0
        ? Math.min(frame.top, Math.max(-worldLimit, frame.top + (top - viewport.height) / zoom))
        : frame.top,
    right:
      delta.x > 0
        ? Math.max(frame.right, Math.min(worldLimit, frame.left + (right + viewport.width) / zoom))
        : frame.right,
    bottom:
      delta.y > 0
        ? Math.max(
            frame.bottom,
            Math.min(worldLimit, frame.top + (bottom + viewport.height) / zoom),
          )
        : frame.bottom,
  };
  // Don't pay for lookahead until the natural scroll bounds are exhausted.
  if (right <= (frame.right - frame.left) * zoom + 1) next.right = frame.right;
  if (bottom <= (frame.bottom - frame.top) * zoom + 1) next.bottom = frame.bottom;
  // The viewport can extend past a small SVG at rest. Materialise that
  // implicit right/bottom space when the origin moves, or the browser clamps
  // the compensation before we can preserve the world point under the cursor.
  if (next.left < frame.left) next.right = Math.max(next.right, frame.left + viewport.width / zoom);
  if (next.top < frame.top) next.bottom = Math.max(next.bottom, frame.top + viewport.height / zoom);

  return next.left !== frame.left ||
    next.top !== frame.top ||
    next.right !== frame.right ||
    next.bottom !== frame.bottom
    ? next
    : null;
}

export function stepZoom(zoom: CanvasZoom, direction: -1 | 1): CanvasZoom {
  if (direction === 1) return zoomLevels.find((level) => level > zoom + 1e-7) ?? zoom;
  for (let index = zoomLevels.length - 1; index >= 0; index--) {
    if (zoomLevels[index] < zoom - 1e-7) return zoomLevels[index];
  }
  return zoom;
}

function isMiddleCanvasPress(event: MouseEvent<HTMLDivElement>) {
  return (
    event.button === 1 &&
    (event.target === event.currentTarget || event.target instanceof SVGElement)
  );
}

/** Panning changes viewport scroll in display pixels, never drawing data. */
function useCanvasPan(
  viewport: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  scrollBy: (x: number, y: number) => void,
) {
  const space = useRef(false);
  const drag = useRef<{
    pointer: number;
    button: 0 | 1;
    x: number;
    y: number;
  } | null>(null);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(false);

  function finish(pointer?: number) {
    const held = drag.current;
    if (!held || (pointer !== undefined && pointer !== held.pointer)) return;
    drag.current = null;
    setActive(false);
    const canvas = viewport.current;
    if (canvas?.hasPointerCapture?.(held.pointer)) canvas.releasePointerCapture(held.pointer);
  }

  function reset() {
    space.current = false;
    setReady(false);
    finish();
  }

  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (event.key === "Escape") reset();
      else if (event.code === "Space") {
        space.current = false;
        setReady(false);
        if (drag.current?.button === 0) finish();
      }
    }
    if (!enabled) reset();
    window.addEventListener("keyup", keys);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keyup", keys);
      window.removeEventListener("blur", reset);
    };
  }, [enabled, viewport]);

  return {
    ready,
    active,
    beginKey() {
      if (!enabled) return false;
      space.current = true;
      setReady(true);
      return true;
    },
    start(event: PointerEvent<HTMLDivElement>, handTool = false) {
      const middle = event.pointerType === "mouse" && isMiddleCanvasPress(event);
      const leftDrag =
        (handTool || space.current) &&
        event.button === 0 &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        event.target instanceof Element &&
        !event.target.closest("button, form, input, textarea, select, [contenteditable]") &&
        (handTool ||
          !event.target.closest(
            "[data-element], [data-ghost], [data-instance], [data-step], [data-arrow]",
          ));
      if (!enabled || !event.isPrimary || drag.current || (!middle && !leftDrag)) return;
      const canvas = event.currentTarget;
      event.preventDefault();
      event.stopPropagation();
      canvas.setPointerCapture(event.pointerId);
      drag.current = {
        pointer: event.pointerId,
        button: middle ? 1 : 0,
        x: event.clientX,
        y: event.clientY,
      };
      setActive(true);
    },
    suppressMiddleDefault(event: MouseEvent<HTMLDivElement>) {
      // Cancel platform autoscroll on mousedown and keep a completed pan
      // from turning into a browser middle-click action on release.
      if (isMiddleCanvasPress(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    move(event: PointerEvent<HTMLDivElement>) {
      const held = drag.current;
      if (!held || event.pointerId !== held.pointer) return;
      event.stopPropagation();
      const dx = held.x - event.clientX;
      const dy = held.y - event.clientY;
      held.x = event.clientX;
      held.y = event.clientY;
      scrollBy(dx, dy);
    },
    finish,
    reset,
  };
}

/** Input adapter for the expanding canvas. Camera mutations stay local to the
 * active editor and never enter the model or export snapshot. */
export function useInfiniteCanvasPan(
  viewport: RefObject<HTMLDivElement | null>,
  zoom: CanvasZoom,
  enabled: boolean,
  isBusy: () => boolean,
  zoomAt: (direction: -1 | 1, point: Point) => void,
) {
  const [panBounds, setPanBounds] = useState<CanvasBounds | null>(null);
  const subpixel = useRef<Point>({ x: 0, y: 0 });
  const zoomWheel = useRef({ total: 0, last: 0, sign: 0 });
  const latestZoomAt = useRef(zoomAt);
  latestZoomAt.current = zoomAt;
  useEffect(() => {
    subpixel.current = { x: 0, y: 0 };
  }, [zoom]);

  const panCanvasBy = useCallback(
    (x: number, y: number) => {
      const canvas = viewport.current;
      const box = canvas?.querySelector<SVGSVGElement>("svg.drawing")?.viewBox.baseVal;
      if (!canvas || !box || (!x && !y) || isBusy()) return;
      const delta = { x: x + subpixel.current.x, y: y + subpixel.current.y };
      const expanded = extendPanBounds(
        { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height },
        { x: canvas.scrollLeft, y: canvas.scrollTop },
        delta,
        { width: canvas.clientWidth, height: canvas.clientHeight },
        zoom,
        coordinateLimit,
      );
      // Drawing compensates any changed world origin in its layout effect.
      // Apply this input delta only once, against the resulting frame.
      if (expanded) flushSync(() => setPanBounds(expanded));
      const left = canvas.scrollLeft + delta.x;
      const top = canvas.scrollTop + delta.y;
      canvas.scrollLeft = left;
      canvas.scrollTop = top;
      // Chromium rounds actual scroll offsets. Carry only the rounding
      // remainder forward, never a larger delta blocked by the world limit.
      const rx = left - canvas.scrollLeft;
      const ry = top - canvas.scrollTop;
      subpixel.current = { x: Math.abs(rx) <= 0.5 ? rx : 0, y: Math.abs(ry) <= 0.5 ? ry : 0 };
    },
    [viewport, zoom, isBusy],
  );

  const pan = useCanvasPan(viewport, enabled, panCanvasBy);

  useEffect(() => {
    const canvas = viewport.current;
    if (!canvas || !enabled) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.target === canvas || event.target instanceof SVGElement)) return;
      const pageMode = event.deltaMode === WheelEvent.DOM_DELTA_PAGE;
      const lineMode = event.deltaMode === WheelEvent.DOM_DELTA_LINE;
      const yFactor = pageMode ? canvas.clientHeight : lineMode ? 16 : 1;
      if (event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        if (isBusy() || !event.deltaY) return;
        // A single light wheel notch should zoom immediately. Accumulate
        // subsequent deltas to avoid stepping at trackpad event frequency.
        const input = event.deltaY * yFactor;
        const sign = Math.sign(input);
        const state = zoomWheel.current;
        const startsGesture = state.sign !== sign || event.timeStamp - state.last > 180;
        state.last = event.timeStamp;
        state.sign = sign;
        state.total += input;
        if (!startsGesture && Math.abs(state.total) < 48) return;
        state.total = 0;
        latestZoomAt.current(sign < 0 ? 1 : -1, { x: event.clientX, y: event.clientY });
        return;
      }
      if (event.ctrlKey || isBusy()) return;
      zoomWheel.current.total = 0;
      zoomWheel.current.sign = 0;
      const x = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      const y = event.shiftKey && !event.deltaX ? 0 : event.deltaY;
      event.preventDefault();
      panCanvasBy(x * (pageMode ? canvas.clientWidth : lineMode ? 16 : 1), y * yFactor);
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => canvas.removeEventListener("wheel", wheel);
  }, [viewport, enabled, isBusy, panCanvasBy]);

  return { pan, panBounds, setPanBounds };
}
