import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import type { Point } from "@archie/model/context";

type LabelPress<Control> = {
  control: Control;
  id: string;
  pointer: number;
  target: SVGGElement;
  press: Point;
  start: DOMPoint;
  inverse: DOMMatrix;
  origin: Point;
  moved: boolean;
};

export function useArrowLabelDrag<Control = undefined>({
  svg,
  diagram,
  onStart,
  onCommit,
  onCancel,
}: {
  svg: RefObject<SVGSVGElement | null>;
  diagram: string;
  onStart?: (id: string) => boolean;
  onCommit?: (id: string, position: Point, control: Control) => Promise<void>;
  onCancel?: () => void;
}) {
  const active = useRef<LabelPress<Control> | null>(null);
  const suppressedClick = useRef<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; point: Point; control: Control } | null>(
    null,
  );

  function position(press: LabelPress<Control>, x: number, y: number): Point {
    const point = new DOMPoint(x, y).matrixTransform(press.inverse);
    return {
      x: Math.round(press.origin.x + point.x - press.start.x),
      y: Math.round(press.origin.y + point.y - press.start.y),
    };
  }

  function take(pointer?: number) {
    const press = active.current;
    if (!press || (pointer !== undefined && press.pointer !== pointer)) return null;
    active.current = null;
    // Let pointerup/pointercancel release capture itself. Releasing early
    // after Escape can send the synthetic click to the blank canvas instead
    // of the original handle, clearing the arrow selection.
    if (press.moved) suppressedClick.current = press.id;
    return press;
  }

  function cancel(pointer?: number) {
    if (!take(pointer)) return;
    setPreview(null);
    onCancel?.();
  }

  function move(event: globalThis.PointerEvent) {
    const press = active.current;
    if (!press || press.pointer !== event.pointerId) return;
    const { clientX, clientY } = event;
    if (!press.moved && Math.hypot(clientX - press.press.x, clientY - press.press.y) < 4) return;
    if (!press.moved) {
      press.moved = true;
      press.target.setPointerCapture?.(press.pointer);
    }
    event.preventDefault();
    setPreview({ id: press.id, point: position(press, clientX, clientY), control: press.control });
  }

  function end(event: globalThis.PointerEvent) {
    const press = take(event.pointerId);
    if (!press) return;
    const bounds = svg.current?.closest(".viewport")?.getBoundingClientRect();
    const { clientX, clientY } = event;
    if (
      !press.moved ||
      !onCommit ||
      !bounds ||
      clientX < bounds.left ||
      clientX > bounds.right ||
      clientY < bounds.top ||
      clientY > bounds.bottom
    ) {
      setPreview(null);
      onCancel?.();
      return;
    }
    void onCommit(press.id, position(press, clientX, clientY), press.control).finally(() =>
      setPreview(null),
    );
  }

  useEffect(() => {
    cancel();
  }, [diagram, !onStart]);

  useEffect(() => {
    const blur = () => cancel();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !active.current) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    const cancelPointer = (event: globalThis.PointerEvent) => cancel(event.pointerId);
    window.addEventListener("blur", blur);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", cancelPointer, true);
    return () => {
      window.removeEventListener("blur", blur);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", cancelPointer, true);
    };
  });

  return {
    preview,
    start(event: PointerEvent<SVGGElement>, id: string, origin: Point, control: Control) {
      suppressedClick.current = null;
      if (
        active.current ||
        !onStart ||
        !event.isPrimary ||
        event.button !== 0 ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      const matrix = svg.current?.getScreenCTM();
      if (!matrix || !onStart(id)) return;
      const inverse = matrix.inverse();
      const press = { x: event.clientX, y: event.clientY };
      const target = event.currentTarget;
      active.current = {
        id,
        control,
        pointer: event.pointerId,
        target,
        press,
        inverse,
        origin,
        start: new DOMPoint(press.x, press.y).matrixTransform(inverse),
        moved: false,
      };
    },
    cancel,
    consumeClick(event: MouseEvent<SVGGElement>, id: string) {
      if (suppressedClick.current !== id) return;
      suppressedClick.current = null;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
