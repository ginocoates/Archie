import type { MouseEventHandler, PointerEventHandler, RefObject } from "react";
import type { Diagram, Point } from "@archie/model/context";
import type { CanvasBounds } from "./canvas-viewport";
import { drawingCaption } from "./diagram-presentation";
import type { DiagramKeyLayout } from "./DiagramKey";
import { wrap, type buildScene } from "./scene";

const gap = 16;
const padding = 10;
const width = 408;
const titleStep = 22;
const scopeStep = 19;

export function layoutDiagramTitle(
  drawing: Diagram,
  scene: ReturnType<typeof buildScene>,
  key: DiagramKeyLayout | null,
) {
  if (drawing.titleBlockVisible === false) return null;
  const name = drawingCaption(drawing);
  const title = wrap(name, 36);
  const scope = drawing.scopeText ? wrap(drawing.scopeText, 48) : [];
  const height =
    padding * 2 + title.length * titleStep + (scope.length ? 5 + scope.length * scopeStep : 0);
  const x =
    drawing.titleBlockPosition?.x ??
    (scene.contentBounds?.left ?? scene.left) + (scene.contentBounds ? 0 : gap);
  let y =
    drawing.titleBlockPosition?.y ??
    (scene.contentBounds
      ? scene.contentBounds.bottom + gap
      : scene.top + scene.height - height - gap);
  if (
    !drawing.titleBlockPosition &&
    key &&
    x < key.x + key.width + gap &&
    x + width + gap > key.x &&
    y < key.y + key.height + gap &&
    y + height + gap > key.y
  ) {
    y = key.y + key.height + gap;
  }
  return { x, y, width, height, name, title, scope };
}

export type DiagramTitleLayout = NonNullable<ReturnType<typeof layoutDiagramTitle>>;

export function includeDiagramTitle(frame: CanvasBounds, title: DiagramTitleLayout | null) {
  if (!title) return frame;
  return {
    left: Math.min(frame.left, title.x - gap),
    top: Math.min(frame.top, title.y - gap),
    right: Math.max(frame.right, title.x + title.width + gap),
    bottom: Math.max(frame.bottom, title.y + title.height + gap),
  };
}

export type DiagramTitleBindings = {
  target: RefObject<SVGGElement | null>;
  select: () => void;
  open: (anchor: Point, trigger: SVGGElement) => void;
  selected: boolean;
  start?: PointerEventHandler<SVGGElement>;
  cancel?: PointerEventHandler<SVGGElement>;
  consumeClick?: MouseEventHandler<SVGGElement>;
};

export function DiagramTitleBlock({
  layout,
  bindings,
}: {
  layout: DiagramTitleLayout;
  bindings?: DiagramTitleBindings;
}) {
  return (
    <g
      className="canvas-title-block"
      data-diagram-title-block=""
      data-title-selected={bindings?.selected ? "true" : undefined}
      transform={`translate(${layout.x} ${layout.y})`}
      onPointerDown={bindings?.start}
      onPointerCancel={bindings?.cancel}
      onLostPointerCapture={bindings?.cancel}
      onClickCapture={bindings?.consumeClick}
      onClick={(event) => {
        event.stopPropagation();
        if (!event.defaultPrevented) bindings?.select();
      }}
      onContextMenu={(event) => {
        if (!bindings) return;
        event.preventDefault();
        event.stopPropagation();
        bindings.open({ x: event.clientX, y: event.clientY }, event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (!bindings) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          bindings.select();
        } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault();
          event.stopPropagation();
          const bounds = event.currentTarget.getBoundingClientRect();
          bindings.open({ x: bounds.left + padding, y: bounds.top + padding }, event.currentTarget);
        }
      }}
    >
      {bindings && (
        <rect className="canvas-title-hit" width={layout.width} height={layout.height} rx={4} />
      )}
      <g
        ref={bindings?.target}
        className="canvas-title"
        role={bindings ? "heading" : undefined}
        aria-level={bindings ? 2 : undefined}
        aria-label={bindings ? layout.name : undefined}
        tabIndex={bindings ? 0 : undefined}
        data-export-part="title"
      >
        {layout.title.map((line, i) => (
          <text key={i} x={padding} y={padding + 17 + i * titleStep}>
            {line}
          </text>
        ))}
      </g>
      {layout.scope.length > 0 && (
        <g className="canvas-scope" data-export-part="scope">
          {layout.scope.map((line, i) => (
            <text
              key={i}
              x={padding}
              y={padding + layout.title.length * titleStep + 19 + i * scopeStep}
            >
              {line}
            </text>
          ))}
        </g>
      )}
    </g>
  );
}
