import {
  includeDiagramTitle,
  type DiagramTitleLayout,
  type DiagramTitleBindings,
} from "./DiagramTitleBlock";
import { arrowPathSvg } from "./arrow-path-svg";
import { arrowTargetAt } from "./arrow-tool";
import type { StepSelection } from "./canvas-selection";
import type { CanvasBounds } from "./canvas-viewport";
import {
  clampDiagramKeyPosition,
  includeDiagramKey,
  type DiagramKeyMenu,
  type DiagramKeyLayout,
} from "./DiagramKey";
import type { ArrowAnchor, ArrowEndpointSlot, ElbowSlot } from "@archie/model/context";
import { anchorForEndpointDrag } from "./arrow-anchors";
import { clampCurvePoint } from "./arrow-edit-bounds";
import { useArrowLabelDrag } from "./arrow-label-drag";
import type { DrawingTextTarget } from "./DrawingText";
import type { CanvasMove, SelectionMove } from "./canvas-gesture-authority";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  modelDrawingPresentation,
  moveSequenceParticipant,
  parentDiagramId,
} from "@archie/model/context";
import type { Diagram, Model, Point } from "@archie/model/context";
import { buildScene, cardWidth, projectConnectorEdit, type Card, type InstanceCard } from "./scene";
import { attachedLabelOrigins } from "./shape-label-moves";
import { DrawingRenderer, type PreparedScene, type SceneBindings } from "./DrawingRenderer";

// Ordinary-shape move gestures (archie #58). A press below this many CSS px
// of Euclidean travel stays the original click; at or above it, the press
// becomes a captured move drag with a live preview. The palette-drag
// placement gesture in ContextEditor.tsx shares this threshold.
export const MOVE_THRESHOLD = 4;

// The one captured primary pointer: everything the move needs was captured at
// pointerdown — the stable prior placement, the press point in both screen and
// diagram coordinates (projected through the frozen inverse screen CTM), and
// the pointer identity. The screen CTM is captured once so viewport shifts
// mid-gesture cannot compound drift into the projection.
type MovePreview = {
  element?: string;
  ghost?: string;
  instance?: string;
  note?: string;
  sequenceBefore?: string | null;
  selectionMove?: SelectionMove;
  position: Point;
};
type MoveDrag = {
  pointerId: number;
  revision: number | undefined;
  target: SVGGElement;
  elementId: string;
  origin: Point;
  start: Point;
  startScreen: Point;
  inverse: DOMMatrix;
  dragging: boolean;
  // The parent view a ghost drag commits against (archie #11): a ghost card
  // renders the diagram one level up's placement in parent-view coordinates,
  // so its deliberate move writes moveElement on the PARENT drawing — the
  // authored repositioning then survives the collapse. Null for an ordinary
  // card, whose move commits on the drawing it was pressed on.
  parent: string | null;
  // The diagram-local instance a deployment drag moves (archie #17): set when
  // the press started on an instance card, so the release writes moveInstance
  // instead of moveElement and only that replica repositions.
  instance?: string;
  group?: readonly string[];
  visualGroupId?: string;
  note?: boolean;
};

// Armed Arrow connect gesture (archie #58 r7): with the Arrow tool armed
// with an explicit source, a body press becomes a connection drag instead of a
// move — the preview runs from the armed source card to the pointer, and the
// release hit-tests a different placed card as the target.
type ConnectDrag = {
  pointerId: number;
  target: SVGGElement;
  elementId: string;
  source: string;
  startScreen: Point;
  inverse: DOMMatrix;
  dragging: boolean;
};

// A point on the card's boundary towards `toward`, mirroring scene.ts's edge
// projection so the connect preview ends where the arrow will meet the card.
// Exported: the Workspace anchors the provisional arrow form at the same
// projected edge midpoint.
export function boundaryPoint(
  card: { x: number; y: number; height: number; width?: number },
  toward: Point,
): Point {
  const x = toward.x - card.x,
    y = toward.y - card.y;
  const scale =
    1 /
    Math.max(
      Math.abs(x) / ((card.width ?? cardWidth) / 2),
      Math.abs(y) / (card.height / 2),
      0.0001,
    );
  return { x: card.x + x * scale, y: card.y + y * scale };
}

// The render frame a move freezes (archie #58): the scene's frame at press.
// Extents derive from the cards, so a committed move re-derives them and the
// viewBox would re-centre — shifting the world-to-screen transform the
// instant the commit lands (a re-settled arrow can pull the scene's top
// padding above the frozen frame, and min()-ing the origin would move the
// viewBox and jump the whole drawing under the pointer). The frame captured
// at press is kept across the commit: its origin stays pinned and only the
// right/bottom edges expand to cover content that now falls outside it,
// one-to-one (physical width = coordinates width). Keyed to its diagram, and
// the Workspace remounts per session, so other diagrams and fresh model loads
// keep their normal viewport behavior.
export type CanvasFrameHold = {
  diagram: string;
  stepsKey: string | null;
  left: number;
  top: number;
  width: number;
  height: number;
};

export function Drawing({
  model,
  drawing,
  scene,
  relationshipPattern = "solid",
  diagramKey,
  diagramKeyMenu,
  diagramKeyMove,
  diagramTitle,
  diagramTitleBinding,
  diagramTitleMove,
  selected,
  selectedInstance,
  selectedGroup = [],
  selectedNote,
  onPickNote,
  onNoteMenu,
  placementFrame,
  panBounds,
  fitVersion = 0,
  zoom = 1,
  preview,
  onPick,
  onDrill,
  onExpand,
  onPosition,
  moveEnabled = false,
  moveRevision,
  onDragStart,
  onDragEnd,
  onDragCancel,
  onStaleSelectionDrag,
  armed = null,
  // Any armed arrow state, including "awaiting source" (archie #12): ghosts
  // stay inert to selection and drilling, but while the tool is armed they
  // become valid endpoints for traced and cross-boundary arrows, so a ghost
  // click routes through the editor's pick flow instead of being swallowed.
  armedMode = false,
  optionConnectPreview = false,
  onConnectTarget,
  onConnectInvalid,
  onEditLabel,
  inlineText,
  onLabelMoveStart,
  onLabelMoveEnd,
  onLabelMoveCancel,
  onBendMoveStart,
  onBendMoveEnd,
  onBendMoveCancel,
  onCurveMoveStart,
  onCurveMoveEnd,
  onCurveMoveCancel,
  onAnchorMoveStart,
  onAnchorMoveEnd,
  onAnchorMoveCancel,
  onPickVisualGroup,
  onGeometryResting,
  onVisualGroupMenu,
  // Numbered interaction steps (archie #14): bound only on a dynamic diagram in
  // ordinary select state. A step click selects the step; the right-click menu
  // (owned by the editor) carries relabel, reorder and delete.
  selectedStep,
  selectedSequenceItem,
  onSelectSequenceItem,
  onPickStep,
  onStepMenu,
  // Deployment instances (archie #17): bound only on a deployment diagram in
  // ordinary select state. An instance click selects the instance; its drag
  // commits a moveInstance; the right-click menu (owned by the editor) carries
  // count editing and deletion.
  onPickInstance,
  onInstanceMenu,
  onShapeMenu,
  // Arrow context menu (archie #74): a right-click on an arrow opens the
  // editor's Delete surface — the delete action left the Properties panel
  // (Gino's #59 review). The anchor is a client-space point, or null when the
  // screen CTM is unavailable (jsdom).
  onArrowMenu,
}: {
  model: Model;
  drawing: Diagram;
  relationshipPattern?: "solid" | "dashed" | "dotted";
  scene: PreparedScene;
  diagramKey?: DiagramKeyLayout | null;
  diagramTitle?: DiagramTitleLayout | null;
  diagramTitleBinding?: DiagramTitleBindings;
  diagramTitleMove?: {
    start: (diagramId: string) => boolean;
    commit: (diagramId: string, position: Point) => Promise<void>;
    cancel: () => void;
  };
  diagramKeyMenu?: DiagramKeyMenu;
  diagramKeyMove?: {
    start: (diagramId: string) => boolean;
    commit: (diagramId: string, position: Point) => Promise<void>;
    cancel: () => void;
  };
  selected: string | null;
  selectedInstance?: string | null;
  selectedGroup?: readonly string[];
  selectedNote?: string;
  onNoteMenu?: (id: string, anchor: Point | null, trigger: SVGGElement) => void;
  onPickNote?: (id: string) => void;
  placementFrame?: CanvasFrameHold | null;
  panBounds?: CanvasBounds | null;
  fitVersion?: number;
  zoom?: number;
  preview: { position: Point } | { from: string; to: string } | null;
  onPick: (id: string, additive?: boolean) => void;
  onDrill: (diagramId: string) => void;
  // Expansion (archie #8): creates the element's containers diagram when it
  // does not exist yet. Optional so callers without hierarchy stay valid;
  // the expand badge only renders when this is provided.
  onExpand?: (elementId: string) => void;
  onPosition: (p: Point) => void;
  // Ordinary body-shape move (archie #58). Pointer capture and the preview
  // live here; the editor owns commit authority through these hooks.
  moveEnabled?: boolean;
  onDragStart?: (id: string) => boolean;
  moveRevision?: number;
  onDragEnd?: (move: CanvasMove) => Promise<boolean>;
  onDragCancel?: () => void;
  onStaleSelectionDrag?: () => void;
  // Armed Arrow tool (archie #58 r7): the armed source's id drives the
  // source halo and turns a body press into a connect drag — the preview runs
  // from the armed source to the pointer and the release hit-tests a different
  // placed card. An invalid release explains through onConnectInvalid and keeps the armed
  // state (the editor owns the mode and its announcements).
  armed?: string | null;
  armedMode?: boolean;
  optionConnectPreview?: boolean;
  onConnectTarget?: (targetId: string) => void;
  onConnectInvalid?: (reason: string) => void;
  // Only existing label text opens the inline editor. Modifier clicks and
  // arrow body gestures keep their normal behaviour. The anchor is in client
  // coordinates, or null when the SVG has no screen transform.
  onEditLabel?: (target: DrawingTextTarget) => void;
  inlineText?: { target: DrawingTextTarget; field: ReactNode } | null;
  onLabelMoveStart?: (id: string) => boolean;
  onLabelMoveEnd?: (id: string, position: Point) => Promise<void>;
  onLabelMoveCancel?: () => void;
  onBendMoveStart?: (id: string) => boolean;
  onBendMoveEnd?: (id: string, position: Point | null, slot: ElbowSlot) => Promise<void>;
  onBendMoveCancel?: () => void;
  onCurveMoveStart?: (id: string) => boolean;
  onCurveMoveEnd?: (id: string, position: Point | null) => Promise<void>;
  onCurveMoveCancel?: () => void;
  onAnchorMoveStart?: (id: string) => boolean;
  onAnchorMoveEnd?: (
    id: string,
    anchor: ArrowAnchor | null,
    slot: ArrowEndpointSlot,
  ) => Promise<void>;
  onAnchorMoveCancel?: () => void;
  onGeometryResting?: (resting: boolean) => void;
  onPickVisualGroup?: (id: string) => void;
  onVisualGroupMenu?: (id: string, anchor: Point | null, trigger: SVGGElement) => void;
  selectedStep?: string;
  selectedSequenceItem?: string;
  onSelectSequenceItem?: (id: string) => void;
  onPickStep?: (target: StepSelection) => void;
  onStepMenu?: (stepId: string, anchor: Point | null) => void;
  // Deployment instances (archie #17): an instance click selects the instance
  // by its own id; the drag commits a moveInstance through the editor's hooks.
  onPickInstance?: (instanceId: string) => void;
  onInstanceMenu?: (instanceId: string, anchor: Point | null) => void;
  // Opens the shape context menu on a placed card at a client-space point.
  onShapeMenu?: (elementId: string, anchor: Point | null) => void;
  // Arrow context menu (archie #74): bound in ordinary select state. A
  // right-click on an arrow opens the editor's Delete surface. The anchor is a
  // client-space point, or null when the screen CTM is unavailable (jsdom).
  onArrowMenu?: (arrowId: string, anchor: Point | null) => void;
}) {
  // Keep the original persisted token for models saved before Inked was renamed.
  const presentation = modelDrawingPresentation(model);
  const inked = presentation.style === "hand-drawn";
  const { fontScale } = scene;
  const stepsKey = drawing.kind === "dynamic" ? JSON.stringify(drawing.steps ?? []) : null;
  // The move preview projects the drawing with the dragged card at its
  // preview position, so attached arrows follow; the model is never mutated
  // and no revision is generated while previewing. A deployment instance drag
  // (archie #17) carries `instance` instead of `element`: the projection moves
  // that one instance, leaving every sibling replica in place.
  const [dragPreview, setMovePreview] = useState<MovePreview | null>(null);
  const [releasePreview, setReleasePreview] = useState<{
    diagram: string;
    revision: number;
    preview: MovePreview;
  } | null>(null);
  const settlingMove =
    releasePreview?.diagram === drawing.id && releasePreview.revision === moveRevision
      ? releasePreview
      : null;
  // A committed revision supersedes its projection before paint. A revision
  // change or diagram switch also prevents a late reply from reviving it.
  if (releasePreview && !settlingMove) setReleasePreview(null);
  const movePreview = dragPreview ?? settlingMove?.preview;
  const drag = useRef<MoveDrag | null>(null);
  // Armed connect gesture state (archie #58 r7): the captured press of the
  // connect drag and its live preview (source id, pointer in diagram
  // coordinates, validity under the pointer). The preview renders as a dashed
  // line from the armed source's boundary to the pointer, snapping to the
  // hovered valid target's boundary.
  const [connectPreview, setConnectPreview] = useState<{
    from: string;
    to: Point;
  } | null>(null);
  const [optionPointer, setOptionPointer] = useState<Point | null>(null);
  useEffect(() => {
    if (!optionConnectPreview || !armed) {
      setOptionPointer(null);
      return;
    }
    function clear() {
      setOptionPointer(null);
    }
    function release(event: KeyboardEvent) {
      if (event.key === "Alt" || !event.altKey) clear();
    }
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, [armed, optionConnectPreview]);
  const optionHover =
    optionConnectPreview && armed && optionPointer ? { from: armed, to: optionPointer } : null;
  const connectDrag = useRef<ConnectDrag | null>(null);
  // The frame frozen at the current (or most recent) move press for this
  // diagram. A ref, never state: the preview cannot drive accumulating
  // updates through it, and the frame is overwritten at each press.
  const moveFrame = useRef<CanvasFrameHold | null>(null);
  const lastFitVersion = useRef(fitVersion);
  if (lastFitVersion.current !== fitVersion) {
    lastFitVersion.current = fitVersion;
    moveFrame.current = null;
  }
  // The element whose post-drag synthetic click was consumed: a moved gesture
  // suppresses exactly that one click, never the next unrelated one.
  const suppressClick = useRef<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const canvas = svgRef.current?.closest<HTMLElement>(".viewport");
    if (!canvas) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      setViewportSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  const labelDrag = useArrowLabelDrag({
    svg: svgRef,
    diagram: drawing.id,
    onStart: onLabelMoveStart,
    onCommit: onLabelMoveEnd,
    onCancel: onLabelMoveCancel,
  });
  const bendDrag = useArrowLabelDrag<ElbowSlot>({
    svg: svgRef,
    diagram: drawing.id,
    onStart: onBendMoveStart,
    onCommit: onBendMoveEnd,
    onCancel: onBendMoveCancel,
  });
  const curveDrag = useArrowLabelDrag({
    svg: svgRef,
    diagram: drawing.id,
    onStart: onCurveMoveStart,
    onCommit: onCurveMoveEnd,
    onCancel: onCurveMoveCancel,
  });
  type AnchorControl = { slot: ArrowEndpointSlot; card: Card | InstanceCard };
  const anchorDrag = useArrowLabelDrag<AnchorControl>({
    svg: svgRef,
    diagram: drawing.id,
    onStart: onAnchorMoveStart,
    onCommit: onAnchorMoveEnd
      ? (id, point, { slot, card }) =>
          onAnchorMoveEnd(id, anchorForEndpointDrag(card, point, inked), slot)
      : undefined,
    onCancel: onAnchorMoveCancel,
  });
  const endpointPreview = anchorDrag.preview;
  const previewAnchor = endpointPreview
    ? anchorForEndpointDrag(endpointPreview.control.card, endpointPreview.point, inked)
    : null;
  const keyDrag = useArrowLabelDrag({
    svg: svgRef,
    diagram: drawing.id,
    onStart: diagramKeyMove?.start,
    onCommit:
      diagramKeyMove && ((id, point) => diagramKeyMove.commit(id, clampDiagramKeyPosition(point))),
    onCancel: diagramKeyMove?.cancel,
  });
  const paintedKey =
    diagramKey && keyDrag.preview?.id === drawing.id
      ? { ...diagramKey, ...clampDiagramKeyPosition(keyDrag.preview.point) }
      : (diagramKey ?? null);
  const titleDrag = useArrowLabelDrag({
    svg: svgRef,
    diagram: drawing.id,
    onStart: diagramTitleMove?.start,
    onCommit:
      diagramTitleMove &&
      ((id, point) => diagramTitleMove.commit(id, clampDiagramKeyPosition(point))),
    onCancel: diagramTitleMove?.cancel,
  });
  const paintedTitle =
    diagramTitle && titleDrag.preview?.id === drawing.id
      ? { ...diagramTitle, ...clampDiagramKeyPosition(titleDrag.preview.point) }
      : (diagramTitle ?? null);
  const geometryResting =
    !movePreview &&
    !connectPreview &&
    !optionHover &&
    !labelDrag.preview &&
    !bendDrag.preview &&
    !curveDrag.preview &&
    !anchorDrag.preview &&
    !keyDrag.preview &&
    !titleDrag.preview &&
    !preview;
  useLayoutEffect(() => {
    onGeometryResting?.(geometryResting);
  }, [onGeometryResting, geometryResting]);
  const shown = (() => {
    if (!movePreview) {
      if (endpointPreview) {
        return projectConnectorEdit(model, drawing, scene, endpointPreview.id, {
          anchors: { [endpointPreview.control.slot]: previewAnchor },
        }).scene;
      }
      const curve = curveDrag.preview;
      if (curve) {
        return projectConnectorEdit(model, drawing, scene, curve.id, {
          curve: clampCurvePoint(curve.point),
        }).scene;
      }
      const bend = bendDrag.preview;
      return bend
        ? projectConnectorEdit(model, drawing, scene, bend.id, {
            bends: { [bend.control]: { ...bend.point, free: true } },
          }).scene
        : scene;
    }
    const { element, ghost, instance, note, position, sequenceBefore, selectionMove } = movePreview;
    if (note)
      return buildScene(model, {
        ...drawing,
        notes: drawing.notes?.map((item) => (item.id === note ? { ...item, ...position } : item)),
      });
    // Project the pressed depiction, not every card with that shared ID.
    // A held ghost uses the same scene position for paint and arrow routing;
    // its normal render-only boundary clearance returns after the gesture.
    const followed = attachedLabelOrigins(
      scene,
      new Set(selectionMove?.elements ?? (ghost ? [ghost] : element ? [element] : [])),
      instance,
    );
    if (ghost) return buildScene(model, drawing, { id: ghost, position }, followed);

    const base = buildScene(
      model,
      {
        ...drawing,
        placements:
          sequenceBefore !== undefined && element
            ? moveSequenceParticipant(drawing, element, sequenceBefore)
            : drawing.placements.map((p) => {
                if (selectionMove)
                  return selectionMove.elements.includes(p.element)
                    ? { ...p, x: p.x + selectionMove.delta.x, y: p.y + selectionMove.delta.y }
                    : p;
                return p.element === element ? { ...p, ...position } : p;
              }),
        instances: drawing.instances?.map((i) => (i.id === instance ? { ...i, ...position } : i)),
      },
      undefined,
      followed,
    );
    if (selectionMove?.visualGroupId) {
      // Header collision packing is for resting diagrams. During a press
      // keep the grip at the captured position plus the same delta as the
      // cards, even when it crosses another group's resting position.
      const restingHeaders = new Map(scene.groups.map((item) => [item.group.id, item.header]));
      return {
        ...base,
        groups: base.groups.map((item) => {
          const resting = restingHeaders.get(item.group.id);
          if (!resting) return item;
          const header =
            item.group.id === selectionMove.visualGroupId
              ? { ...resting, left: position.x, top: position.y }
              : resting;
          return { ...item, header };
        }),
      };
    }
    if (sequenceBefore !== undefined) {
      // Keep keyed SVG groups in press-time DOM order while their geometry
      // moves. Re-inserting the active group cancels pointer capture/focus.
      const projected = new Map(base.cards.map((card) => [card.item.id, card]));
      return { ...base, cards: scene.cards.map((card) => projected.get(card.item.id) ?? card) };
    }
    return base;
  })();
  let previewPath = "";
  if (preview && "from" in preview && preview.from && preview.to) {
    const id = "";
    const provisional = { id, source: preview.from, target: preview.to, label: "" };
    const geometry = buildScene(
      { ...model, relationships: [...model.relationships, provisional] },
      {
        ...drawing,
        relationships: [...drawing.relationships, id],
        arrowLayouts: [...(drawing.arrowLayouts ?? []), { arrow: id, route: "straight" }],
      },
    ).edges.find((edge) => edge.arrow.id === id)?.path;
    if (geometry) previewPath = arrowPathSvg(geometry);
  }
  // The frame in effect: the press-frozen frame while it belongs to this
  // diagram, with its origin pinned and only the right/bottom edges expanded
  // as far as content now reaches. A frame from another diagram never
  // applies; a fresh model load remounts the Workspace and starts clean.
  const placementHold =
    placementFrame?.diagram === drawing.id && placementFrame.stepsKey === stepsKey
      ? placementFrame
      : null;
  const held =
    placementHold ??
    (moveFrame.current?.diagram === drawing.id && moveFrame.current.stepsKey === stepsKey
      ? moveFrame.current
      : null);
  const frame = held
    ? {
        left: placementHold ? Math.min(held.left, scene.left) : held.left,
        top: placementHold ? Math.min(held.top, scene.top) : held.top,
        right: Math.max(held.left + held.width, scene.left + scene.width),
        bottom: Math.max(held.top + held.height, scene.top + scene.height),
      }
    : {
        left: scene.left,
        top: scene.top,
        right: scene.left + scene.width,
        bottom: scene.top + scene.height,
      };
  if (panBounds) {
    frame.left = Math.min(frame.left, panBounds.left);
    frame.top = Math.min(frame.top, panBounds.top);
    frame.right = Math.max(frame.right, panBounds.right);
    frame.bottom = Math.max(frame.bottom, panBounds.bottom);
  }
  Object.assign(frame, includeDiagramTitle(includeDiagramKey(frame, paintedKey), paintedTitle));
  if (
    movePreview?.note ||
    movePreview?.selectionMove ||
    bendDrag.preview ||
    curveDrag.preview ||
    anchorDrag.preview
  ) {
    frame.right = Math.max(frame.right, shown.left + shown.width);
    frame.bottom = Math.max(frame.bottom, shown.top + shown.height);
  }
  // At low zoom the scroll viewport can be larger than the SVG. Include a
  // preview dragged into that empty region without moving the pressing origin.
  if (labelDrag.preview) {
    const moved = shown.edges.find((edge) => edge.arrow.id === labelDrag.preview?.id);
    if (moved) {
      frame.right = Math.max(frame.right, labelDrag.preview.point.x + moved.labelWidth / 2 + 20);
      frame.bottom = Math.max(frame.bottom, labelDrag.preview.point.y + moved.labelHeight / 2 + 20);
    }
  }
  // The frame as actually painted on the previous commit of this diagram —
  // never the raw scene bounds. When the painted origin does grow toward
  // negative (an ordinary scene frame re-deriving its padding above or left
  // of itself), the viewBox would draw every world point lower/right on
  // screen; compensate the viewport's real scroll by the growth delta here,
  // before paint, so the world-to-screen transform holds. The browser's own
  // scroll anchoring is disabled on this viewport (context.css) so it cannot
  // double-compensate on top of this correction.
  const paintedFrame = useRef<{ diagram: string; left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    // A step edit can introduce a lane above the former origin. Don't keep
    // (or restore on Undo) a frame frozen before those interactions changed.
    if (moveFrame.current?.diagram === drawing.id && moveFrame.current.stepsKey !== stepsKey) {
      moveFrame.current = null;
    }
    const prev = paintedFrame.current;
    paintedFrame.current = { diagram: drawing.id, left: frame.left, top: frame.top };
    // A first paint or another diagram re-seeds without touching scroll: the
    // editor restores per-diagram viewport memory on arrival anyway.
    if (!prev || prev.diagram !== drawing.id) return;
    const growLeft = prev.left - frame.left;
    const growTop = prev.top - frame.top;
    if (growLeft <= 0 && growTop <= 0) return;
    const canvas = svgRef.current?.closest<HTMLElement>(".viewport");
    if (!canvas) return;
    if (growLeft > 0) canvas.scrollLeft += growLeft * zoom;
    if (growTop > 0) canvas.scrollTop += growTop * zoom;
  });
  // Screen point to diagram point through the gesture's frozen inverse CTM,
  // then onto the stable prior placement so the grab offset is preserved.
  function previewPosition(d: MoveDrag, screen: Point): Point {
    const p = new DOMPoint(screen.x, screen.y).matrixTransform(d.inverse);
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    return d.group
      ? { x: d.origin.x + Math.round(dx), y: d.origin.y + Math.round(dy) }
      : { x: Math.round(d.origin.x + dx), y: Math.round(d.origin.y + dy) };
  }
  // Inline label editing (archie #58): project a diagram point through the
  // live screen CTM to client coordinates for the editor's anchored label
  // form. Without a CTM (jsdom) the anchor is null.
  function geometryAnchor(p: Point): Point | null {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    const q = new DOMPoint(p.x, p.y).matrixTransform(matrix);
    return { x: q.x, y: q.y };
  }
  function beginDrag(
    ev: ReactPointerEvent<SVGGElement>,
    card: (typeof scene.cards)[number] | (typeof scene.instanceCards)[number],
    // A deliberate ghost drag commits on the parent view. Read-only
    // selection and arrow endpoints use the click path instead.
    ghost = false,
    // A deployment instance press (archie #17): the card carries its own
    // identity, so the drag commits a moveInstance on this view — only that
    // replica repositions. The instance id rides the gesture alongside the
    // shared element id for the click/pick path.
    instance?: string,
  ) {
    // One primary mouse pointer at a time. Touch, pen and secondary pointers
    // can never start a gesture.
    if (ev.button !== 0 || ev.pointerType !== "mouse" || !ev.isPrimary) return;
    // The viewport handles Option-click after release. Never begin moving
    // or connecting a shape for a press reserved for that shortcut.
    if (ev.altKey) return;
    // Armed connect drag (archie #58 r7): with a source armed, a body press
    // previews the connection from the armed source instead of moving the
    // pressed shape and hit-tests the target on release.
    if (armed && onConnectTarget) {
      if ((ev.target as Element).closest("text") || drag.current || connectDrag.current) return;
      const matrix = svgRef.current?.getScreenCTM();
      if (!matrix) return;
      suppressClick.current = null;
      connectDrag.current = {
        target: ev.currentTarget,
        pointerId: ev.pointerId,
        elementId: instance ?? card.item.id,
        source: armed,
        startScreen: { x: ev.clientX, y: ev.clientY },
        inverse: matrix.inverse(),
        dragging: false,
      };
      ev.currentTarget.setPointerCapture(ev.pointerId);
      return;
    }
    if (!moveEnabled || settlingMove || drag.current || ev.shiftKey) return;
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix || onDragStart?.(instance ?? card.item.id) === false) return;
    suppressClick.current = null;
    // Freeze this press's render frame: the commit must not re-centre the
    // viewBox and shift the world-to-screen transform under the pointer.
    moveFrame.current = {
      diagram: drawing.id,
      stepsKey,
      left: frame.left,
      top: frame.top,
      width: frame.right - frame.left,
      height: frame.bottom - frame.top,
    };
    drag.current = {
      revision: moveRevision,
      target: ev.currentTarget,
      pointerId: ev.pointerId,
      elementId: card.item.id,
      origin: { x: card.x, y: card.y },
      start: new DOMPoint(ev.clientX, ev.clientY).matrixTransform(matrix.inverse()),
      startScreen: { x: ev.clientX, y: ev.clientY },
      inverse: matrix.inverse(),
      dragging: false,
      parent: ghost ? parentDiagramId(model, drawing.id) : null,
      // A deployment instance press (archie #17): the release commits a
      // moveInstance on this view, so only that replica repositions.
      instance,
      group:
        !ghost && !instance && selectedGroup.length > 1 && selectedGroup.includes(card.item.id)
          ? [...selectedGroup]
          : undefined,
    };
    ev.currentTarget.setPointerCapture(ev.pointerId);
  }
  const isSequence = drawing.kind === "dynamic" && drawing.style === "sequence";
  function sequenceDestination(elementId: string, x: number): string | null | undefined {
    const columns = [...scene.cards].sort((a, b) => a.x - b.x);
    const source = columns.findIndex((column) => column.item.id === elementId);
    if (source < 0) return undefined;
    let nearest = source;
    for (let i = 0; i < columns.length; i++) {
      if (Math.abs(columns[i].x - x) < Math.abs(columns[nearest].x - x)) nearest = i;
    }
    if (nearest === source) return undefined;
    const peers = columns.filter((_, index) => index !== source);
    return peers[nearest]?.item.id ?? null;
  }

  function beginVisualGroupDrag(
    event: ReactPointerEvent<SVGGElement>,
    item: (typeof scene.groups)[number],
  ) {
    if (
      !moveEnabled ||
      settlingMove ||
      armedMode ||
      drag.current ||
      event.button !== 0 ||
      event.pointerType !== "mouse" ||
      !event.isPrimary ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix || onDragStart?.(item.group.id) === false) return;
    const inverse = matrix.inverse();
    suppressClick.current = null;
    moveFrame.current = {
      diagram: drawing.id,
      stepsKey,
      left: frame.left,
      top: frame.top,
      width: frame.right - frame.left,
      height: frame.bottom - frame.top,
    };
    drag.current = {
      revision: moveRevision,
      target: event.currentTarget,
      pointerId: event.pointerId,
      elementId: item.group.id,
      origin: { x: item.header.left, y: item.header.top },
      start: new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse),
      startScreen: { x: event.clientX, y: event.clientY },
      inverse,
      dragging: false,
      parent: null,
      group: [...item.group.members],
      visualGroupId: item.group.id,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function beginNoteDrag(
    event: ReactPointerEvent<SVGGElement>,
    note: (typeof scene.notes)[number]["note"],
  ) {
    if (
      !onPickNote ||
      !moveEnabled ||
      settlingMove ||
      armedMode ||
      drag.current ||
      event.button !== 0 ||
      !event.isPrimary ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix || onDragStart?.(note.id) === false) return;
    const inverse = matrix.inverse();
    suppressClick.current = null;
    moveFrame.current = {
      diagram: drawing.id,
      stepsKey,
      left: frame.left,
      top: frame.top,
      width: frame.right - frame.left,
      height: frame.bottom - frame.top,
    };
    drag.current = {
      revision: moveRevision,
      target: event.currentTarget,
      pointerId: event.pointerId,
      elementId: note.id,
      origin: note,
      start: new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse),
      startScreen: { x: event.clientX, y: event.clientY },
      inverse,
      dragging: false,
      parent: null,
      note: true,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function selectionDelta(press: MoveDrag, point: Point): SelectionMove | undefined {
    return press.group
      ? {
          elements: press.group,
          ...(press.visualGroupId ? { visualGroupId: press.visualGroupId } : {}),
          delta: {
            x: Math.round(point.x - press.origin.x),
            y: Math.round(point.y - press.origin.y),
          },
        }
      : undefined;
  }

  function projectMove(d: MoveDrag, position: Point): MovePreview | null {
    if (d.note) return { note: d.elementId, position };
    if (isSequence) {
      const sequenceBefore = sequenceDestination(d.elementId, position.x);
      return sequenceBefore === undefined
        ? null
        : { element: d.elementId, position, sequenceBefore };
    }
    if (d.instance) return { instance: d.instance, position };
    if (d.parent) return { ghost: d.elementId, position };
    return { element: d.elementId, position, selectionMove: selectionDelta(d, position) };
  }

  function trackDrag(ev: ReactPointerEvent<SVGGElement>) {
    const d = drag.current;
    if (!d || ev.pointerId !== d.pointerId) return;
    if (!d.dragging) {
      const travel = Math.hypot(ev.clientX - d.startScreen.x, ev.clientY - d.startScreen.y);
      if (travel < MOVE_THRESHOLD) return;
      d.dragging = true;
      suppressClick.current = d.elementId;
    }
    setMovePreview(projectMove(d, previewPosition(d, { x: ev.clientX, y: ev.clientY })));
  }

  function endDrag(ev: ReactPointerEvent<SVGGElement>) {
    const d = drag.current;
    if (!d || ev.pointerId !== d.pointerId) return;
    drag.current = null;
    if (!d.dragging) {
      onDragCancel?.();
      return;
    }
    setMovePreview(null);
    // A release outside the canvas cancels instead of committing.
    const rect = svgRef.current?.closest(".viewport")?.getBoundingClientRect();
    if (
      rect &&
      (ev.clientX < rect.left ||
        ev.clientX > rect.right ||
        ev.clientY < rect.top ||
        ev.clientY > rect.bottom)
    ) {
      onDragCancel?.();
      return;
    }
    const position = previewPosition(d, { x: ev.clientX, y: ev.clientY });
    const projection = projectMove(d, position);
    if (!projection) {
      onDragCancel?.();
      return;
    }
    const id = d.elementId;
    let move: CanvasMove;
    if (d.note) {
      moveFrame.current = null;
      onPickNote?.(id);
      move = { kind: "note", id, position };
    } else if (projection.selectionMove)
      move = { kind: "selection", id, selection: projection.selectionMove };
    else if (projection.sequenceBefore !== undefined)
      move = { kind: "sequence", id, before: projection.sequenceBefore };
    else if (d.instance) move = { kind: "instance", id: d.instance, position };
    else move = { kind: "element", id, position, parentDiagramId: d.parent };

    if (!onDragEnd) return;
    // A distinct edit may have superseded the press before pointer-up. Let
    // the authority reject that captured move without projecting it again.
    if (d.revision === undefined || d.revision !== moveRevision) {
      void onDragEnd(move);
      return;
    }
    const pending = { diagram: drawing.id, revision: d.revision, preview: projection };
    setReleasePreview(pending);
    function discard() {
      setReleasePreview((active) => (active === pending ? null : active));
    }
    void onDragEnd(move).then((committed) => {
      if (!committed) discard();
    }, discard);
  }
  // Armed connect gesture (archie #58 r7): tracks the pointer from the armed
  // source and previews the connection; the release hit-tests the target and
  // hands a valid different placed card to the editor. An invalid release
  // (blank canvas or the source itself) explains and keeps the armed state;
  // the editor owns the mode, so no write happens here.
  function trackConnect(ev: ReactPointerEvent<SVGGElement>) {
    const d = connectDrag.current;
    if (!d || ev.pointerId !== d.pointerId) return;
    if (!d.dragging) {
      const travel = Math.hypot(ev.clientX - d.startScreen.x, ev.clientY - d.startScreen.y);
      if (travel < MOVE_THRESHOLD) return;
      d.dragging = true;
      suppressClick.current = d.elementId;
    }
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(d.inverse);
    setConnectPreview({ from: d.source, to: p });
  }
  function endConnect(ev: ReactPointerEvent<SVGGElement>) {
    const d = connectDrag.current;
    if (!d || ev.pointerId !== d.pointerId) return;
    connectDrag.current = null;
    // Below threshold: the press stays the ordinary click — the card's own
    // click handler runs the target-selection path.
    if (!d.dragging) return;
    setConnectPreview(null);
    // A release outside the canvas cancels the gesture, armed state intact.
    const rect = svgRef.current?.closest(".viewport")?.getBoundingClientRect();
    if (
      rect &&
      (ev.clientX < rect.left ||
        ev.clientX > rect.right ||
        ev.clientY < rect.top ||
        ev.clientY > rect.bottom)
    )
      return;
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(d.inverse);
    const hit = arrowTargetAt(scene, d.source, p);
    if (hit.kind === "target") onConnectTarget?.(hit.id);
    else
      onConnectInvalid?.(
        hit.kind === "source"
          ? "An arrow cannot start and end on the same shape."
          : "An arrow needs a placed shape as its target.",
      );
  }
  // Escape, blur, pointercancel, unexpected lost capture: cancel any in-flight
  // gesture (move or connect) and clear, preserving the no-op behavior (a
  // later release writes nothing). The armed mode is not a gesture: it
  // survives — the workspace's own Escape disarms it.
  function abortDrag() {
    if (drag.current) {
      drag.current = null;
      setMovePreview(null);
      onDragCancel?.();
    }
    if (connectDrag.current) {
      connectDrag.current = null;
      setConnectPreview(null);
    }
  }
  // Drop a stale group preview before a concurrent edit can move focus and
  // turn its pointer release into an unannounced cancellation.
  useLayoutEffect(() => {
    const d = drag.current;
    if (d?.group && d.dragging && d.revision !== undefined && d.revision !== moveRevision) {
      abortDrag();
      onStaleSelectionDrag?.();
    }
  });
  // An onBlur on the focused SVG group alone does not fire when the whole
  // window loses focus, so an actual WINDOW blur also cancels any in-flight
  // drag. A blur whose document still holds focus is only an element-to-
  // element handoff inside the page (the canvas heading losing focus to the
  // viewport on a press), not a lost gesture — archie #78: that handoff used
  // to cancel a ghost drag mid-flight, so its release hit endDrag's first
  // guard and never committed. No dependency list: the handler must always
  // see the latest abortDrag closure.
  useEffect(() => {
    const handle = () => {
      if (document.hasFocus()) return;
      abortDrag();
    };
    window.addEventListener("blur", handle);
    return () => window.removeEventListener("blur", handle);
  });
  // Escape cancels an in-flight connect gesture even when focus is not on the
  // pressed card. The event still reaches the workspace, whose Escape
  // disarms the armed mode in the same stroke.
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drag.current?.note) {
        moveFrame.current = null;
        abortDrag();
      }
      if (e.key === "Escape" && connectDrag.current) {
        connectDrag.current = null;
        setConnectPreview(null);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  function abortDragFrom(event: { currentTarget: SVGGElement }) {
    // A pointer press focuses the new card after starting its gesture. The
    // former card's blur must not cancel the gesture just captured elsewhere.
    if (
      drag.current?.target === event.currentTarget ||
      connectDrag.current?.target === event.currentTarget
    )
      abortDrag();
  }
  const marker = useId().replace(/:/g, "");
  const elbowHandles = (e: (typeof scene.edges)[number]) =>
    e.elbows?.handles.map((handle, index) => {
      const slot: ElbowSlot = index === 0 ? "first" : "second";
      return (
        <g
          key={e.arrow.id + ":" + index}
          data-arrow-elbow={index}
          className="arrow-elbow"
          role="button"
          tabIndex={0}
          aria-label={"Move elbow " + (index + 1)}
          onPointerDown={(event) => {
            event.stopPropagation();
            bendDrag.start(event, e.arrow.id, handle, slot);
          }}
          onPointerCancel={(event) => bendDrag.cancel(event.pointerId)}
          onLostPointerCapture={(event) => bendDrag.cancel(event.pointerId)}
          onClick={(event) => event.stopPropagation()}
          onClickCapture={(event) => bendDrag.consumeClick(event, e.arrow.id)}
          onKeyDown={(event) => {
            const dx = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
            const dy = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
            const reset = event.key === "Home";
            if (!dx && !dy && !reset) return;
            event.preventDefault();
            event.stopPropagation();
            if (!onBendMoveEnd || !onBendMoveStart?.(e.arrow.id)) return;
            const amount = event.shiftKey ? 24 : 8;
            void onBendMoveEnd(
              e.arrow.id,
              reset ? null : { x: handle.x + dx * amount, y: handle.y + dy * amount },
              slot,
            );
          }}
        >
          <title>Drag elbows · arrow keys to nudge · Home to reset</title>
          <circle cx={handle.x} cy={handle.y} r={13} fill="transparent" />
          <circle cx={handle.x} cy={handle.y} r={5.5} className="arrow-elbow-knob" />
        </g>
      );
    });

  const curveHandle = (e: (typeof scene.edges)[number]) => {
    const point = e.curveBody;
    if (!point) return null;
    const id = e.arrow.id;
    const radius = 13;
    const overlapsLabel =
      !!e.label.length &&
      Math.abs(point.x - e.centre.x) < e.labelWidth / 2 + radius + 2 &&
      Math.abs(point.y - e.centre.y) < e.labelHeight / 2 + radius + 2;
    const grip = overlapsLabel
      ? {
          x: point.x,
          y: e.centre.y + (e.labelHeight / 2 + radius + 3) * (point.y < e.centre.y ? -1 : 1),
        }
      : point;
    return (
      <g key={id}>
        {overlapsLabel && (
          <line
            x1={point.x}
            y1={point.y}
            x2={grip.x}
            y2={grip.y}
            pointerEvents="none"
            stroke="var(--archie-accent, currentColor)"
            strokeWidth={1.5}
            strokeDasharray="3 2"
          />
        )}
        <g
          data-arrow-curve={id}
          className="arrow-elbow arrow-curve"
          role="button"
          tabIndex={0}
          aria-label="Move curve"
          onPointerDown={(event) => {
            event.stopPropagation();
            curveDrag.start(event, id, point, undefined);
          }}
          onPointerCancel={(event) => curveDrag.cancel(event.pointerId)}
          onLostPointerCapture={(event) => curveDrag.cancel(event.pointerId)}
          onClick={(event) => event.stopPropagation()}
          onClickCapture={(event) => curveDrag.consumeClick(event, id)}
          onKeyDown={(event) => {
            const dx = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
            const dy = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
            const reset = event.key === "Home";
            if (!dx && !dy && !reset) return;
            event.preventDefault();
            event.stopPropagation();
            if (!onCurveMoveEnd || !onCurveMoveStart?.(id)) return;
            const amount = event.shiftKey ? 24 : 8;
            void onCurveMoveEnd(
              id,
              reset ? null : { x: point.x + dx * amount, y: point.y + dy * amount },
            );
          }}
        >
          <title>Drag to reshape the curve · arrow keys to nudge · Home to reset</title>
          <circle cx={grip.x} cy={grip.y} r={radius} fill="transparent" />
          <circle cx={grip.x} cy={grip.y} r={5.5} className="arrow-elbow-knob" />
        </g>
      </g>
    );
  };

  const namePress = useRef<string | null>(null);
  const textShortcut = (event: React.KeyboardEvent<SVGGElement>, target: DrawingTextTarget) => {
    if (
      event.key !== "F2" ||
      !onEditLabel ||
      event.altKey ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    onEditLabel(target);
  };
  const textDoubleClick = (event: React.MouseEvent<SVGElement>, target: DrawingTextTarget) => {
    if (!onEditLabel || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    onEditLabel(target);
  };
  const inlineField = () => {
    if (!inlineText) return null;
    const { target, field } = inlineText;
    const card =
      target.kind === "name" ? shown.cards.find((c) => c.item.id === target.id) : undefined;
    const instance =
      target.kind === "instance-name"
        ? shown.instanceCards.find((item) => item.instance.id === target.id)
        : undefined;
    const arrow =
      target.kind === "arrow" ? shown.edges.find((e) => e.arrow.id === target.id) : undefined;
    const step =
      target.kind === "step" ? shown.stepEdges.find((e) => e.step.id === target.id) : undefined;
    const note =
      target.kind === "note" ? shown.notes.find((entry) => entry.note.id === target.id) : undefined;
    const centre = arrow?.centre ?? step?.centre;
    const shape = card ?? instance;
    if (!shape && !centre && !note) return null;
    const height = note
      ? Math.min(Math.max(88, note.bounds.height), frame.bottom - frame.top - 8)
      : Math.max(25, 23 * fontScale);
    const width = Math.min(
      frame.right - frame.left - 8,
      Math.max(
        98,
        note
          ? note.bounds.width
          : shape
            ? shape.width - 24
            : (arrow?.labelWidth ?? step?.labelWidth ?? 0),
        155 * fontScale,
      ),
    );
    const x = note ? note.bounds.left + note.bounds.width / 2 : (shape?.x ?? centre!.x);
    const y = note
      ? note.bounds.top + height / 2
      : shape
        ? shape.y - shape.height / 2 + shape.baselines.name[0] - height * 0.28
        : centre!.y;
    return (
      <foreignObject
        data-inline-drawing-text={target.kind}
        x={Math.max(frame.left + 4, Math.min(x - width / 2, frame.right - width - 4))}
        y={Math.max(frame.top + 4, Math.min(y - height / 2, frame.bottom - height - 4))}
        width={width}
        height={height}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {field}
      </foreignObject>
    );
  };

  const endpointSides = {
    ArrowUp: "top",
    ArrowRight: "right",
    ArrowDown: "bottom",
    ArrowLeft: "left",
  } as const;
  function endpointHandles(edge: (typeof scene.edges)[number]) {
    if (!onAnchorMoveEnd) return null;
    return (["start", "end"] as const).map((slot) => {
      const [point, card, label] =
        slot === "start"
          ? ([edge.start, edge.startCard, "start"] as const)
          : ([edge.end, edge.endCard, "end"] as const);
      if (!point || !card) return null;
      const current = drawing.arrowLayouts?.find((layout) => layout.arrow === edge.arrow.id)
        ?.anchors?.[slot];
      return (
        <g
          key={edge.arrow.id + "-" + slot}
          data-arrow-anchor={slot}
          data-anchor-arrow={edge.arrow.id}
          className="arrow-anchor-handle"
          role="button"
          tabIndex={0}
          aria-label={`Move arrow ${label} attachment`}
          aria-disabled={!onAnchorMoveStart}
          aria-description={`${current ? current.side + " attachment" : "Automatic attachment"}. Drag to the shape centre or press Home for automatic attachment; arrow keys choose a side.`}
          onPointerDown={(event) => {
            event.stopPropagation();
            anchorDrag.start(event, edge.arrow.id, point, { slot, card });
          }}
          onPointerCancel={(event) => anchorDrag.cancel(event.pointerId)}
          onLostPointerCapture={(event) => anchorDrag.cancel(event.pointerId)}
          onClickCapture={(event) => anchorDrag.consumeClick(event, edge.arrow.id)}
          onClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onArrowMenu?.(edge.arrow.id, { x: event.clientX, y: event.clientY });
          }}
          onKeyDown={(event) => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              event.preventDefault();
              event.stopPropagation();
              onArrowMenu?.(edge.arrow.id, geometryAnchor(point));
              return;
            }
            const side = Object.hasOwn(endpointSides, event.key)
              ? endpointSides[event.key as keyof typeof endpointSides]
              : undefined;
            if (!side && event.key !== "Home") return;
            event.preventDefault();
            event.stopPropagation();
            if (onAnchorMoveStart?.(edge.arrow.id))
              void onAnchorMoveEnd(edge.arrow.id, side ? { side, offset: 0.5 } : null, slot);
          }}
        >
          <title>Drag to edge to pin · Centre or Home for automatic attachment</title>
          <circle cx={point.x} cy={point.y} r={12} fill="transparent" />
          <rect
            x={point.x - 4.5}
            y={point.y - 4.5}
            width={9}
            height={9}
            rx={2}
            className="arrow-anchor-knob"
          />
        </g>
      );
    });
  }
  const dockPreview = previewAnchor === null ? endpointPreview?.control : undefined;

  const bindings: SceneBindings = {
    svgRef,
    geometryResting: onGeometryResting ? String(geometryResting) : undefined,
    dockPreview,
    armedMode,
    pickNotes: !!onPickNote,
    pickSteps: !!onPickStep,
    sequenceItem: onSelectSequenceItem,
    editLabels: !!onEditLabel,
    movableLabels: !!onLabelMoveStart,
    labelPosition: (e, subdued) =>
      !subdued && labelDrag.preview?.id === e.arrow.id ? labelDrag.preview.point : e.centre,
    previews: (
      <>
        {previewPath && (
          <path className="draft-preview" d={previewPath} markerEnd={"url(#" + marker + ")"} />
        )}
        {connectPreview &&
          (() => {
            // The armed connect preview: a dashed line from the armed source's
            // boundary to the pointer, snapping to the hovered valid target's
            // boundary. Invalid under the pointer (blank canvas or the source
            // itself) renders in the danger colour.
            const src = scene.arrowAnchors.get(connectPreview.from);
            if (!src) return null;
            const hit = arrowTargetAt(scene, connectPreview.from, connectPreview.to);
            const target = hit.kind === "target" ? hit.anchor : undefined;
            const start = boundaryPoint(
              src,
              target ? { x: target.x, y: target.y } : connectPreview.to,
            );
            const end = target ? boundaryPoint(target, { x: src.x, y: src.y }) : connectPreview.to;
            return (
              <path
                aria-hidden="true"
                className={
                  "draft-preview connect-preview " + (target ? "connect-valid" : "connect-invalid")
                }
                d={`M ${start.x} ${start.y} L ${end.x} ${end.y}`}
                markerEnd={"url(#" + marker + ")"}
              />
            );
          })()}
      </>
    ),
    beforeLabels: (
      <>
        {!connectPreview &&
          optionHover &&
          (() => {
            const source = scene.arrowAnchors.get(optionHover.from);
            if (!source) return null;
            const { to } = optionHover;
            const start = boundaryPoint(source, to);
            return (
              <path
                aria-hidden="true"
                className="draft-preview connect-preview option-connect-preview"
                d={`M ${start.x} ${start.y} L ${to.x} ${to.y}`}
                markerEnd={"url(#" + marker + ")"}
              />
            );
          })()}
        {/* The curve handle never intercepts a drag on the relationship label. */}
        {onCurveMoveStart &&
          shown.edges.filter((edge) => edge.arrow.id === selected).map(curveHandle)}
      </>
    ),
    afterLabels: (
      <>
        {onBendMoveStart &&
          shown.edges.filter((edge) => edge.arrow.id === selected).map(elbowHandles)}
        {shown.edges.filter((edge) => edge.arrow.id === selected).map(endpointHandles)}
        {armed &&
          (() => {
            // The armed source's visible indication: a dashed halo around the
            // source card, drawn over the shapes and pointer-transparent so it
            // never blocks a press.
            const src = scene.arrowAnchors.get(armed);
            if (!src) return null;
            return (
              <rect
                aria-hidden="true"
                className="connect-source"
                x={src.x - src.width / 2 - 5}
                y={src.y - src.height / 2 - 5}
                width={src.width + 10}
                height={src.height + 10}
                rx={9}
              />
            );
          })()}
      </>
    ),
    inline: inlineField(),
    title: diagramTitleBinding && {
      ...diagramTitleBinding,
      ...(diagramTitleMove && diagramTitle
        ? {
            start: (event) => {
              if (!event.defaultPrevented)
                titleDrag.start(event, drawing.id, diagramTitle, undefined);
            },
            cancel: (event) => titleDrag.cancel(event.pointerId),
            consumeClick: (event) => titleDrag.consumeClick(event, drawing.id),
          }
        : {}),
    },
    keyMenu: diagramKeyMenu,
    keyDrag:
      diagramKeyMove && diagramKey
        ? {
            start: (event) => {
              if (!event.defaultPrevented) keyDrag.start(event, drawing.id, diagramKey, undefined);
            },
            cancel: (event) => keyDrag.cancel(event.pointerId),
            consumeClick: (event) => keyDrag.consumeClick(event, drawing.id),
          }
        : undefined,
    arrowLabel: (e, subdued) => {
      return {
        onClick: (event) => {
          event.stopPropagation();
          onPick(e.arrow.id);
        },
        onContextMenu: (event) => {
          event.preventDefault();
          event.stopPropagation();
          onArrowMenu?.(e.arrow.id, { x: event.clientX, y: event.clientY });
        },
        onPointerDown:
          !subdued && onLabelMoveStart
            ? (event) => labelDrag.start(event, e.arrow.id, e.centre, undefined)
            : undefined,
        onPointerCancel: (event) => labelDrag.cancel(event.pointerId),
        onLostPointerCapture: (event) => labelDrag.cancel(event.pointerId),
        onClickCapture: (event) => labelDrag.consumeClick(event, e.arrow.id),
      };
    },
    arrowLabelText: (e, subdued) => {
      return {
        onDoubleClick: !subdued
          ? (event) => textDoubleClick(event, { kind: "arrow", id: e.arrow.id })
          : undefined,
      };
    },
    arrow: (e, subdued) => {
      return {
        onDoubleClick:
          !subdued && !e.label.length
            ? (event) => textDoubleClick(event, { kind: "arrow", id: e.arrow.id })
            : undefined,
        onClick: (ev) => {
          ev.stopPropagation();
          onPick(e.arrow.id);
        },
        onKeyDown: (ev) => {
          if (!subdued) textShortcut(ev, { kind: "arrow", id: e.arrow.id });
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            onPick(e.arrow.id);
          }
          if (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10")) {
            ev.preventDefault();
            onArrowMenu?.(e.arrow.id, geometryAnchor(e.centre));
          }
        },
        onContextMenu: (ev) => {
          // The arrow context menu (archie #74): a right-click opens the
          // editor's Delete surface.
          ev.preventDefault();
          ev.stopPropagation();
          onArrowMenu?.(e.arrow.id, { x: ev.clientX, y: ev.clientY });
        },
      };
    },
    step: (e) => {
      return {
        onDoubleClick: !e.label.length
          ? (event) => textDoubleClick(event, { kind: "step", id: e.step.id })
          : undefined,
        onClick: (ev) => {
          ev.stopPropagation();
          onPickStep?.({ kind: "step", id: e.step.id });
        },
        onKeyDown: (ev) => {
          textShortcut(ev, { kind: "step", id: e.step.id });
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            onPickStep?.({ kind: "step", id: e.step.id });
          }
          if (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10")) {
            ev.preventDefault();
            onStepMenu?.(e.step.id, geometryAnchor(e.centre));
          }
        },
        onContextMenu: (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          onStepMenu?.(e.step.id, { x: ev.clientX, y: ev.clientY });
        },
      };
    },
    stepText: (e) => {
      return { onDoubleClick: (event) => textDoubleClick(event, { kind: "step", id: e.step.id }) };
    },
    svg: {
      onPointerMove: optionConnectPreview
        ? (event) => {
            if (
              event.pointerType !== "mouse" ||
              (event.buttons !== 0 && event.buttons !== 1) ||
              !event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey
            ) {
              setOptionPointer(null);
              return;
            }
            const matrix = event.currentTarget.getScreenCTM();
            if (!matrix) return;
            const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(
              matrix.inverse(),
            );
            if (Number.isFinite(x) && Number.isFinite(y)) setOptionPointer({ x, y });
          }
        : undefined,
      onPointerLeave: optionConnectPreview ? () => setOptionPointer(null) : undefined,
      onPointerUpCapture: optionConnectPreview ? () => setOptionPointer(null) : undefined,
      onPointerCancel: optionConnectPreview ? () => setOptionPointer(null) : undefined,
      onClick: (e) => {
        const svg = e.currentTarget,
          matrix = svg.getScreenCTM();
        if (matrix) {
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
          onPosition({ x: Math.round(p.x), y: Math.round(p.y) });
        }
        // Blank-canvas click while the Arrow tool is armed: an invalid target,
        // rejected with an explanation; the armed state is preserved.
        if (armed && onConnectInvalid)
          onConnectInvalid("An arrow needs a placed shape as its target.");
      },
    },
    note: (layout) => {
      return {
        onPointerDown: (event) => beginNoteDrag(event, layout.note),
        onPointerMove: trackDrag,
        onPointerUp: endDrag,
        onBlur: abortDragFrom,
        onPointerCancel: abortDragFrom,
        onLostPointerCapture: abortDragFrom,
        onClick: (event) => {
          if (!onPickNote || armedMode || event.altKey || event.defaultPrevented) return;
          if (suppressClick.current === layout.note.id) {
            suppressClick.current = null;
            return;
          }
          onPickNote(layout.note.id);
        },
        onDoubleClick: (event) => textDoubleClick(event, { kind: "note", id: layout.note.id }),
        onContextMenu: (event) => {
          if (!onNoteMenu || armedMode) return;
          event.preventDefault();
          event.stopPropagation();
          onNoteMenu(layout.note.id, { x: event.clientX, y: event.clientY }, event.currentTarget);
        },
        onKeyDown: (event) => {
          if (
            onNoteMenu &&
            !armedMode &&
            (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))
          ) {
            event.preventDefault();
            event.stopPropagation();
            const box = event.currentTarget.getBoundingClientRect();
            onNoteMenu(layout.note.id, { x: box.left, y: box.bottom }, event.currentTarget);
            return;
          }
          textShortcut(event, { kind: "note", id: layout.note.id });
          if (!onPickNote || armedMode || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          event.stopPropagation();
          onPickNote(layout.note.id);
        },
      };
    },
    ghost: (g) => {
      return {
        onPointerDown: (ev) => beginDrag(ev, g, true),
        onPointerMove: (ev) => (connectDrag.current ? trackConnect(ev) : trackDrag(ev)),
        onPointerUp: (ev) => (connectDrag.current ? endConnect(ev) : endDrag(ev)),
        onPointerCancel: abortDrag,
        onLostPointerCapture: abortDrag,
        onBlur: abortDragFrom,
        onClick: (ev) => {
          abortDrag();
          ev.stopPropagation();
          if (suppressClick.current === g.item.id) {
            suppressClick.current = null;
            ev.preventDefault();
            return;
          }
          onPick(g.item.id);
        },
        onKeyDown: (ev) => {
          if (ev.key === "Escape" && drag.current?.target === ev.currentTarget) {
            ev.preventDefault();
            ev.stopPropagation();
            abortDrag();
            return;
          }
          if ((ev.key === "Enter" || ev.key === " ") && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
            ev.preventDefault();
            onPick(g.item.id);
          }
        },
        onContextMenu: (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
        },
      };
    },
    card: (c) => {
      return {
        onPointerDown: (ev) => {
          namePress.current =
            ev.target instanceof Element && ev.target.closest(".card-name") ? c.item.id : null;
          beginDrag(ev, c);
        },
        onPointerMove: (ev) => (connectDrag.current ? trackConnect(ev) : trackDrag(ev)),
        onPointerUp: (ev) => (connectDrag.current ? endConnect(ev) : endDrag(ev)),
        onPointerCancel: abortDrag,
        onLostPointerCapture: abortDrag,
        onBlur: abortDragFrom,
        onClick: (ev) => {
          // A click release also clears any leftover capture state;
          // the click itself is unchanged.
          abortDrag();
          // A moved gesture consumes its own synthetic click; the next
          // unrelated click is untouched.
          if (suppressClick.current === c.item.id) {
            suppressClick.current = null;
            ev.stopPropagation();
            ev.preventDefault();
            return;
          }
          ev.stopPropagation();
          onPick(c.item.id, ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey);
        },
        onKeyDown: (ev) => {
          textShortcut(ev, { kind: "name", id: c.item.id });
          if (ev.key === "Escape" && (drag.current || connectDrag.current)) {
            ev.preventDefault();
            // A move drag stops here; a connect gesture also lets the
            // event bubble so the workspace disarms the armed mode in the
            // same stroke.
            if (drag.current) ev.stopPropagation();
            abortDrag();
            return;
          }
          if (ev.key === "Enter" || ev.key === " ") {
            if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
            ev.preventDefault();
            onPick(c.item.id, ev.shiftKey);
          }
          if (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10")) {
            ev.preventDefault();
            onShapeMenu?.(c.item.id, geometryAnchor({ x: c.x, y: c.y }));
          }
        },
        onContextMenu: (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          onShapeMenu?.(c.item.id, { x: ev.clientX, y: ev.clientY });
        },
        onDoubleClick: (ev) => {
          if (
            onEditLabel &&
            (namePress.current === c.item.id ||
              (ev.target instanceof Element && ev.target.closest(".card-name")))
          ) {
            textDoubleClick(ev, { kind: "name", id: c.item.id });
            return;
          }
          // Double-click is pure navigation (R7-d): an expandable card
          // (system, container or component) drills into its child diagram
          // when one exists; a legacy element whose view was removed
          // creates it on the spot; anything else is inert. The model
          // re-validates the intent on apply.
          if (!c.expandable || ev.shiftKey) return;
          ev.preventDefault();
          if (c.childDiagramId) {
            onDrill(c.childDiagramId);
          } else if (onExpand) {
            onExpand(c.item.id);
          }
        },
      };
    },
    instance: (c) => {
      const canRename = !!onEditLabel;
      const target = { kind: "instance-name" as const, id: c.instance.id };
      return {
        onPointerDown: (ev) => {
          namePress.current =
            ev.target instanceof Element && ev.target.closest(".card-name") ? c.instance.id : null;
          beginDrag(ev, c, false, c.instance.id);
        },
        onDoubleClick: (event) => {
          if (
            canRename &&
            (namePress.current === c.instance.id ||
              (event.target instanceof Element && event.target.closest(".card-name")))
          )
            textDoubleClick(event, target);
        },
        onPointerMove: (ev) => (connectDrag.current ? trackConnect(ev) : trackDrag(ev)),
        onPointerUp: (ev) => (connectDrag.current ? endConnect(ev) : endDrag(ev)),
        onPointerCancel: abortDrag,
        onLostPointerCapture: abortDrag,
        onBlur: abortDragFrom,
        onClick: (ev) => {
          abortDrag();
          if (suppressClick.current === c.instance.id) {
            suppressClick.current = null;
            ev.stopPropagation();
            ev.preventDefault();
            return;
          }
          ev.stopPropagation();
          onPickInstance?.(c.instance.id);
        },
        onKeyDown: (ev) => {
          if (canRename) textShortcut(ev, target);
          if (ev.key === "Escape" && (drag.current || connectDrag.current)) {
            ev.preventDefault();
            if (drag.current) ev.stopPropagation();
            abortDrag();
            return;
          }
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            onPickInstance?.(c.instance.id);
          }
          if (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10")) {
            ev.preventDefault();
            onInstanceMenu?.(c.instance.id, geometryAnchor({ x: c.x, y: c.y }));
          }
        },
        onContextMenu: (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          onInstanceMenu?.(c.instance.id, { x: ev.clientX, y: ev.clientY });
        },
      };
    },
    group: (item) => {
      return {
        onPointerDown: (event) => beginVisualGroupDrag(event, item),
        onPointerMove: trackDrag,
        onPointerUp: endDrag,
        onBlur: abortDragFrom,
        onPointerCancel: abortDragFrom,
        onLostPointerCapture: abortDragFrom,
        onClick: (event) => {
          event.stopPropagation();
          if (suppressClick.current === item.group.id) {
            suppressClick.current = null;
            return;
          }
          if (!armedMode) onPickVisualGroup?.(item.group.id);
        },
        onKeyDown: (event) => {
          if (event.key === "Escape" && drag.current?.target === event.currentTarget) {
            event.preventDefault();
            event.stopPropagation();
            abortDrag();
          } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
            event.preventDefault();
            event.stopPropagation();
            onVisualGroupMenu?.(
              item.group.id,
              geometryAnchor({ x: item.header.left, y: item.header.top + item.header.height }),
              event.currentTarget,
            );
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            if (!armedMode) onPickVisualGroup?.(item.group.id);
          }
        },
        onContextMenu: (event) => {
          event.preventDefault();
          event.stopPropagation();
          onVisualGroupMenu?.(
            item.group.id,
            { x: event.clientX, y: event.clientY },
            event.currentTarget,
          );
        },
      };
    },
  };

  // Extend the painted plane (and its coordinate extent) together. A CSS
  // resize alone changes the world-to-screen scale during a drag. Keep this
  // viewport padding separate from scene, export, and gesture-held bounds.
  const paintFrame = {
    ...frame,
    right: Math.max(frame.right, frame.left + viewportSize.width / zoom),
    bottom: Math.max(frame.bottom, frame.top + viewportSize.height / zoom),
  };
  return (
    <DrawingRenderer
      drawing={drawing}
      scene={shown}
      frame={paintFrame}
      relationshipPattern={relationshipPattern}
      presentation={presentation}
      diagramKey={paintedKey}
      diagramTitle={paintedTitle}
      markerId={marker}
      selected={selected}
      selectedInstance={selectedInstance}
      selectedGroup={selectedGroup}
      selectedNote={selectedNote}
      selectedStep={selectedStep}
      selectedSequenceItem={selectedSequenceItem}
      zoom={zoom}
      bindings={bindings}
    />
  );
}
