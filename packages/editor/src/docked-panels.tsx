import { useLayoutEffect, useRef, useState } from "react";

type Side = "left" | "right";
type Widths = Record<Side, number>;
type Preferences = Widths & { priority: Side };
type Preview = { side: Side; width: number };

const storageKey = "archie:dock-widths";
const defaults: Preferences = { left: 220, right: 260, priority: "left" };
const minimum: Widths = { left: 160, right: 200 };
const maximum: Widths = { left: 480, right: 640 };
const minimumWorkArea = 400;

const otherSide = (side: Side): Side => (side === "left" ? "right" : "left");
const clamp = (width: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(width)));

function preferredWidths(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    const read = (side: Side) =>
      typeof saved?.[side] === "number" && Number.isFinite(saved[side])
        ? clamp(saved[side], minimum[side], maximum[side])
        : defaults[side];
    return {
      left: read("left"),
      right: read("right"),
      priority: saved?.priority === "right" ? "right" : "left",
    };
  } catch {
    return defaults;
  }
}

function rememberWidths(preferences: Preferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(preferences));
  } catch {
    // Resizing remains available if browser storage is blocked.
  }
}

export function useDockedPanels(leftVisible: boolean, rightVisible: boolean) {
  const layout = useRef<HTMLDivElement>(null);
  const [layoutWidth, setLayoutWidth] = useState(0);
  const [preferred, setPreferred] = useState(defaults);
  const [preview, setPreview] = useState<Preview | null>(null);

  useLayoutEffect(() => {
    const element = layout.current;
    if (!element) return;
    setPreferred(preferredWidths());
    const measure = () => setLayoutWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    setPreview((pending) =>
      pending && (pending.side === "left" ? leftVisible : rightVisible) ? pending : null,
    );
  }, [leftVisible, rightVisible]);

  const visible = { left: leftVisible, right: rightVisible };
  const active = preview && visible[preview.side] ? preview : null;
  const available = layoutWidth ? layoutWidth - minimumWorkArea : maximum.left + maximum.right;
  const desired = active ? { ...preferred, [active.side]: active.width } : preferred;
  const first = active?.side ?? preferred.priority;
  const second = otherSide(first);
  const widths: Widths = { left: 0, right: 0 };
  if (visible[first])
    widths[first] = clamp(
      desired[first],
      minimum[first],
      Math.min(maximum[first], available - (visible[second] ? minimum[second] : 0)),
    );
  if (visible[second])
    widths[second] = clamp(
      desired[second],
      minimum[second],
      Math.min(maximum[second], available - widths[first]),
    );

  function limits(side: Side) {
    return {
      min: minimum[side],
      max: Math.max(minimum[side], Math.min(maximum[side], available - widths[otherSide(side)])),
    };
  }

  function commit(side: Side, width: number) {
    const settled = { ...preferred, [side]: width, priority: side };
    setPreview(null);
    setPreferred(settled);
    rememberWidths(settled);
  }

  return { layout, widths, limits, setPreview, commit };
}

export function DockResizeHandle({
  side,
  controls,
  width,
  min,
  max,
  onPreview,
  onCommit,
}: {
  side: Side;
  controls: string;
  width: number;
  min: number;
  max: number;
  onPreview: (preview: Preview | null) => void;
  onCommit: (side: Side, width: number) => void;
}) {
  // Keep the initial range for the entire press so intermediate resizes or
  // a preferred width on the opposite dock cannot move the grip mid-gesture.
  const drag = useRef<{ id: number; x: number; width: number; min: number; max: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);
  const direction = side === "left" ? 1 : -1;
  function widthAt(x: number, start: NonNullable<typeof drag.current>) {
    return clamp(start.width + (x - start.x) * direction, start.min, start.max);
  }
  function finish(id: number, x?: number) {
    const start = drag.current;
    if (!start || start.id !== id) return;
    drag.current = null;
    setDragging(false);
    if (x !== undefined && widthAt(x, start) !== start.width) onCommit(side, widthAt(x, start));
    else onPreview(null);
  }

  return (
    <div
      className={`dock-resize dock-resize-${side}`}
      role="separator"
      tabIndex={0}
      aria-label={side === "left" ? "Resize shape palette" : "Resize navigator and properties"}
      aria-orientation="vertical"
      aria-controls={controls}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={`${width} pixels`}
      data-dragging={dragging ? "true" : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary || drag.current) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, width, min, max };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start?.id === event.pointerId)
          onPreview({ side, width: widthAt(event.clientX, start) });
      }}
      onPointerUp={(event) => finish(event.pointerId, event.clientX)}
      onPointerCancel={(event) => finish(event.pointerId)}
      onLostPointerCapture={(event) => finish(event.pointerId)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && drag.current) {
          event.preventDefault();
          event.stopPropagation();
          const id = drag.current.id;
          finish(id);
          if (event.currentTarget.hasPointerCapture(id))
            event.currentTarget.releasePointerCapture(id);
          return;
        }
        if (event.altKey || event.ctrlKey || event.metaKey || drag.current) return;
        const step = (event.shiftKey ? 40 : 12) * direction;
        let next: number;
        switch (event.key) {
          case "ArrowLeft":
            next = width - step;
            break;
          case "ArrowRight":
            next = width + step;
            break;
          case "Home":
            next = min;
            break;
          case "End":
            next = max;
            break;
          default:
            return;
        }
        event.preventDefault();
        const requested = clamp(next, min, max);
        if (requested !== width) onCommit(side, requested);
      }}
    />
  );
}
