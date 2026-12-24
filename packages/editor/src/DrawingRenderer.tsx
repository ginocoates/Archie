import {
  DiagramTitleBlock,
  type DiagramTitleLayout,
  type DiagramTitleBindings,
} from "./DiagramTitleBlock";
import { arrowPathSvg } from "./arrow-path-svg";
import { pathPoints, type ArrowPath } from "./arrow-path";
import { useId, type CSSProperties, type Ref, type ReactNode, type SVGProps } from "react";
import type { ArrowEndpointSlot, Diagram, DrawingPresentation, Point } from "@archie/model/context";
import {
  bucketCapCentre,
  bucketCapRadius,
  depictionDescriptionFontSize,
  wrap,
} from "@archie/model/depiction-geometry";
import { DiagramNoteFace } from "./DiagramNoteFace";
import { DiagramKey, type DiagramKeyLayout } from "./DiagramKey";
import { DepictionGlyph } from "./DepictionGlyph";
import { CodeGlyph, isCodeGlyphKind } from "./CodeGlyph";
import { penArc, penDashes, penRect, penStroke } from "./pen-geometry";
import { inkedLineStyleDash, lineStyleDash, relationshipStyle } from "./relationship-appearance";
import { contrastingInk } from "./colour-contrast";
import { drawingCaption, elementCaption } from "./diagram-presentation";
import { drawingFontStacks } from "./drawing-presentation";
import {
  cardGeometry,
  type buildScene,
  type Card,
  type InstanceCard,
  type StepEdge,
  type Lifeline,
} from "./scene";
import type { CanvasBounds } from "./canvas-viewport";
import { labelStrokeClearance } from "./label-stroke-clearance";

export type PreparedScene = ReturnType<typeof buildScene>;
type SceneEdge = PreparedScene["edges"][number];
type PaintEvents<T> = Pick<SVGProps<T>, Extract<keyof SVGProps<T>, `on${string}`>>;
type GroupEvents = PaintEvents<SVGGElement>;
type TextEvents = PaintEvents<SVGTextElement>;
type KeyBindings = Pick<React.ComponentProps<typeof DiagramKey>, "menu" | "drag">;
export type SceneBindings = {
  svgRef: Ref<SVGSVGElement>;
  svg: PaintEvents<SVGSVGElement>;
  geometryResting?: string;
  dockPreview?: { card: Card | InstanceCard; slot: ArrowEndpointSlot };
  previews?: ReactNode;
  beforeLabels?: ReactNode;
  afterLabels?: ReactNode;
  inline?: ReactNode;
  armedMode?: boolean;
  pickNotes: boolean;
  pickSteps: boolean;
  sequenceItem?(id: string): void;
  editLabels: boolean;
  movableLabels: boolean;
  labelPosition(edge: SceneEdge, subdued: boolean): Point;
  note(layout: PreparedScene["notes"][number]): GroupEvents;
  ghost(card: Card): GroupEvents;
  card(card: Card): GroupEvents;
  instance(card: InstanceCard): GroupEvents;
  group(group: PreparedScene["groups"][number]): GroupEvents;
  arrowLabel(edge: SceneEdge, subdued: boolean): GroupEvents;
  arrowLabelText(edge: SceneEdge, subdued: boolean): TextEvents;
  arrow(edge: SceneEdge, subdued: boolean): GroupEvents;
  step(edge: StepEdge): GroupEvents;
  stepText(edge: StepEdge): TextEvents;
  keyMenu: KeyBindings["menu"];
  keyDrag: KeyBindings["drag"];
  title?: DiagramTitleBindings;
};

// Keep the whole label box interactive without painting over the drawing.
function arrowLabelHitArea(centre: Point, width: number, height: number) {
  return (
    <rect
      x={centre.x - width / 2}
      y={centre.y - height / 2}
      width={width}
      height={height}
      fill="none"
      pointerEvents="all"
      aria-hidden="true"
    />
  );
}

function depictedCardStyle({
  fill,
  border,
}: {
  fill?: string;
  border?: Card["border"];
}): CSSProperties | undefined {
  const strokeDasharray = border === "dashed" ? "8 5" : border === "dotted" ? "2 5" : "none";
  const style = border ? ({ "--depiction-border-dash": strokeDasharray } as CSSProperties) : {};
  if (!fill) return style;
  const ink = contrastingInk(fill);
  return {
    ...style,
    "--archie-card": fill,
    "--archie-card-person": fill,
    "--archie-ink": ink,
    "--archie-muted": ink,
    color: ink,
  } as CSSProperties;
}

function PenMark({ d, part, fill }: { d: string; part: "rim" | "line" | "tip"; fill: string }) {
  return <path d={d} fill={fill} data-ink-stroke={part} aria-hidden="true" pointerEvents="none" />;
}

function replicaSuffix(count: number) {
  return count > 1 ? ` ×${count}` : "";
}

// The card's silhouette and text block (archie #8), shared by the drawing's
// own cards, the read-only parent-context ghosts (R5 D5: "same card geometry")
// and the deployment instance cards (archie #17) so an instance renders exactly
// like the element it refers to. The card group owns pointer interactions.
function cardFaces(
  c: Card | InstanceCard,
  left: number,
  top: number,
  selected: boolean,
  inked: boolean,
  fontScale: number,
) {
  // A heavier marker rim needs more clearance from the label. Preserve the
  // cylinder's top, bottom and side bounds so existing relationship ports stay put.
  const crownDepth = inked ? 12 : cardGeometry.cylinderCap;
  const inkRim = inked && (!("border" in c) || !c.border || c.border === "solid");
  const shapeClass =
    "card " + c.kind + (selected ? " selected" : "") + (inkRim ? " ink-rim-base" : "");
  const icon = "icon" in c ? c.icon : undefined;
  const person = c.kind === "person";
  const node = c.kind === "node" || c.kind === "infrastructure";
  const component = c.kind === "component";
  const codeKind = isCodeGlyphKind(c.kind) ? c.kind : undefined;
  const alignment = "alignment" in c ? (c.alignment ?? "center") : "center";
  const componentBody = cardGeometry.componentInset;
  const bodyLeft = component ? left + componentBody.left : left;
  const textX =
    alignment === "left"
      ? bodyLeft + 14
      : alignment === "right"
        ? left + c.width - 14
        : (bodyLeft + left + c.width) / 2;
  const textAnchor = alignment === "left" ? "start" : alignment === "right" ? "end" : "middle";
  // The badge only shares the first title row. Leave the rest of the text
  // and the card geometry unchanged, including relationship attachment points.
  const badgeInset = 40;
  const firstNameX = codeKind && alignment === "left" ? left + badgeInset : textX;
  const firstNameWidth = c.width - badgeInset - (alignment === "center" ? badgeInset : 14);
  const fitFirstName = (line: string) =>
    Array.from(line).reduce((width, char) => {
      if (char.codePointAt(0)! > 255 || /[MW@%]/.test(char)) return width + 16;
      return width + (/[ilI1 .,:;'|]/.test(char) ? 6 : 11);
    }, 0) *
      fontScale >
    firstNameWidth;
  const annotation = `<<${c.role}>>${"instance" in c ? replicaSuffix(c.instance.count) : ""}`;
  const annotationWidth = left + c.width - bodyLeft - 28;
  // Reserve room for the brackets at large font sizes and on narrow cards.
  const fitAnnotation = annotation.length * 9 * fontScale > annotationWidth;
  const text = (
    <text x={textX} textAnchor={textAnchor}>
      {c.name.map((l, i) => (
        <tspan
          className="card-name"
          x={i ? textX : firstNameX}
          y={top + c.baselines.name[i]}
          key={`name-${i}`}
          textLength={codeKind && !i && fitFirstName(l) ? firstNameWidth : undefined}
          lengthAdjust={codeKind && !i && fitFirstName(l) ? "spacingAndGlyphs" : undefined}
        >
          {l}
        </tspan>
      ))}
      {c.technology.map((line, index) => (
        <tspan
          key={`technology-${index}`}
          className="card-tech"
          x={textX}
          y={top + c.baselines.technology[index]}
        >
          {line}
        </tspan>
      ))}
      <tspan
        className="card-kind"
        x={textX}
        y={top + c.baselines.kind}
        textLength={fitAnnotation ? annotationWidth : undefined}
        lengthAdjust={fitAnnotation ? "spacingAndGlyphs" : undefined}
      >
        {annotation}
      </tspan>
      {c.description.map((l, i) => (
        <tspan
          key={`description-${i}`}
          x={textX}
          className="card-description"
          fontSize={depictionDescriptionFontSize * fontScale}
          y={top + c.baselines.description[i]}
        >
          {l}
        </tspan>
      ))}
    </text>
  );
  const rim = (d: string) =>
    inkRim && (
      <PenMark part="rim" d={d} fill={selected ? "var(--archie-focus)" : "var(--archie-muted)"} />
    );
  const rectRim = (x: number, y: number, width: number, height: number, radius: number) =>
    inkRim && rim(penRect(x, y, width, height, radius));
  const centreX = left + c.width / 2;
  const right = left + c.width;
  const bottom = top + c.height;
  return (
    <>
      {c.kind === "component" ? (
        <>
          <rect
            className={shapeClass}
            x={bodyLeft}
            y={top + componentBody.top}
            width={c.width - componentBody.left}
            height={c.height - componentBody.top}
            rx={componentBody.radius}
          />
          {rectRim(
            bodyLeft,
            top + componentBody.top,
            c.width - componentBody.left,
            c.height - componentBody.top,
            componentBody.radius,
          )}
          <rect
            className={"card-tab" + (selected ? " selected" : "")}
            x={left + 40}
            y={top}
            width={cardGeometry.tabWidth}
            height={cardGeometry.tabHeight}
            rx={cardGeometry.tabRadius}
          />
          <rect
            className={"card-tab" + (selected ? " selected" : "")}
            x={left + 104}
            y={top}
            width={cardGeometry.tabWidth}
            height={cardGeometry.tabHeight}
            rx={cardGeometry.tabRadius}
          />
        </>
      ) : c.shape === "cylinder" ? (
        <>
          <path
            className={shapeClass}
            d={[
              `M ${left} ${top + crownDepth}`,
              `A ${c.width / 2} ${crownDepth} 0 0 1 ${left + c.width} ${top + crownDepth}`,
              `L ${left + c.width} ${top + c.height - cardGeometry.cylinderCap}`,
              `A ${c.width / 2} ${cardGeometry.cylinderCap} 0 0 1 ${left} ${top + c.height - cardGeometry.cylinderCap}`,
              "Z",
            ].join(" ")}
          />
          <path
            className="cylinder-seam"
            d={`M ${left} ${top + crownDepth} A ${c.width / 2} ${crownDepth} 0 0 0 ${left + c.width} ${top + crownDepth}`}
          />
          {inkRim &&
            rim(
              [
                penArc(centreX, top + crownDepth, c.width / 2, -crownDepth, 4.3),
                penArc(centreX, top + crownDepth, c.width / 2, crownDepth, 3.1),
                penStroke(
                  [
                    { x: right, y: top + crownDepth },
                    { x: right, y: bottom - cardGeometry.cylinderCap },
                  ],
                  4.7,
                ),
                penArc(
                  centreX,
                  bottom - cardGeometry.cylinderCap,
                  c.width / 2,
                  cardGeometry.cylinderCap,
                  4.7,
                ),
                penStroke(
                  [
                    { x: left, y: bottom - cardGeometry.cylinderCap },
                    { x: left, y: top + crownDepth },
                  ],
                  3.8,
                ),
              ].join(" "),
            )}
        </>
      ) : c.shape === "browser" || c.shape === "shell" ? (
        <>
          <rect
            className={shapeClass}
            x={left}
            y={top}
            width={c.width}
            height={c.height}
            rx={cardGeometry.radius}
          />
          {rectRim(left, top, c.width, c.height, cardGeometry.radius)}
          {c.shape === "browser" ? (
            <>
              <path
                className="shape-chrome"
                d={`M ${left} ${top + 18} L ${left + c.width} ${top + 18}`}
              />
              <g className="shape-chrome" fill="currentColor">
                <circle cx={left + 14} cy={top + 9} r="3" />
                <circle cx={left + 26} cy={top + 9} r="3" />
                <circle cx={left + 38} cy={top + 9} r="3" />
              </g>
            </>
          ) : (
            // Shell: the ">_" prompt glyph from the C4 reference.
            <path
              className="shape-chrome"
              d={`M ${left + 12} ${top + 8} L ${left + 20} ${top + 15} L ${left + 12} ${top + 22} M ${left + 24} ${top + 22} L ${left + 34} ${top + 22}`}
            />
          )}
        </>
      ) : c.shape === "folder" ? (
        <>
          <rect
            className={shapeClass}
            x={left}
            y={top + 8}
            width={c.width}
            height={c.height - 8}
            rx={cardGeometry.radius}
          />
          {rectRim(left, top + 8, c.width, c.height - 8, cardGeometry.radius)}
          <path
            className={shapeClass}
            d={`M ${left + 8} ${top + 8} L ${left + 8} ${top + 2} Q ${left + 8} ${top} ${left + 10} ${top} L ${left + 52} ${top} Q ${left + 56} ${top} ${left + 58} ${top + 4} L ${left + 62} ${top + 8} Z`}
          />
        </>
      ) : c.shape === "bucket" ? (
        <>
          <path
            className={shapeClass}
            d={`M ${left + 6} ${top + bucketCapCentre} L ${left + c.width - 6} ${top + bucketCapCentre} L ${left + c.width - 22} ${top + c.height - 4} L ${left + 22} ${top + c.height - 4} Z`}
          />
          <ellipse
            className={shapeClass}
            cx={left + c.width / 2}
            cy={top + bucketCapCentre}
            rx={(c.width - 12) / 2}
            ry={bucketCapRadius}
          />
          <path
            className="cylinder-seam"
            d={`M ${left + 6} ${top + bucketCapCentre} A ${(c.width - 12) / 2} ${bucketCapRadius} 0 0 0 ${left + c.width - 6} ${top + bucketCapCentre}`}
            fill="none"
          />
          {inkRim &&
            rim(
              [
                penArc(centreX, top + bucketCapCentre, (c.width - 12) / 2, -bucketCapRadius, 4.5),
                penArc(centreX, top + bucketCapCentre, (c.width - 12) / 2, bucketCapRadius, 3.5),
                penStroke(
                  [
                    { x: right - 6, y: top + bucketCapCentre },
                    { x: right - 22, y: bottom - 4 },
                    { x: left + 22, y: bottom - 4 },
                    { x: left + 6, y: top + bucketCapCentre },
                  ],
                  4.2,
                ),
              ].join(" "),
            )}
        </>
      ) : (
        <>
          <rect
            className={shapeClass}
            x={left}
            y={top}
            width={c.width}
            height={c.height}
            rx={person ? cardGeometry.personRadius : cardGeometry.radius}
          />
          {rectRim(
            left,
            top,
            c.width,
            c.height,
            person ? cardGeometry.personRadius : cardGeometry.radius,
          )}
          {person && (
            // C4 person silhouette: a circular head seated on the body's
            // top edge; its fill masks the edge it overlaps.
            <circle
              className={shapeClass}
              cx={left + c.width / 2}
              cy={top}
              r={cardGeometry.personHead}
            />
          )}
          {person &&
            inkRim &&
            rim(
              [
                penArc(centreX, top, cardGeometry.personHead, -cardGeometry.personHead, 4.3),
                penArc(centreX, top, cardGeometry.personHead, cardGeometry.personHead, 3.4),
              ].join(" "),
            )}
          {node && (
            // Deployment node silhouette (archie #16): a small cube glyph in the
            // top-left corner, so a host reads as hardware at a glance. The
            // infrastructure variant keeps the same body and is distinguished by
            // its kind label below.
            <path
              className="shape-chrome"
              d={`M ${left + 12} ${top + 14} L ${left + 20} ${top + 8} L ${left + 30} ${top + 12} L ${left + 30} ${top + 22} L ${left + 20} ${top + 26} L ${left + 12} ${top + 22} Z M ${left + 12} ${top + 14} L ${left + 20} ${top + 18} L ${left + 30} ${top + 12} M ${left + 20} ${top + 18} L ${left + 20} ${top + 26}`}
              fill="none"
            />
          )}
        </>
      )}
      {codeKind && (
        <CodeGlyph
          kind={codeKind}
          data-code-glyph={codeKind}
          x={left + 9}
          y={top + 8}
          width={27}
          height={17}
          stroke="var(--archie-ink)"
          strokeWidth={1.65}
          pointerEvents="none"
        />
      )}
      {icon && (
        <g
          className="depiction-icon"
          data-depiction-icon={icon}
          aria-hidden="true"
          pointerEvents="none"
          transform={`translate(${left + c.width - 17} ${top - 8})`}
        >
          <rect x={-3} y={-3} width={23} height={23} rx={5} />
          <DepictionGlyph icon={icon} size={18} stroke="var(--archie-ink)" />
        </g>
      )}
      {"fixedSize" in c && c.fixedSize ? (
        <svg
          x={left}
          y={top}
          width={c.width}
          height={c.height}
          viewBox={`${left} ${top} ${c.width} ${c.height}`}
          overflow="hidden"
        >
          {text}
        </svg>
      ) : (
        text
      )}
    </>
  );
}

type DrawingRendererProps = {
  drawing: Diagram;
  scene: PreparedScene;
  frame: CanvasBounds;
  presentation: Required<DrawingPresentation>;
  relationshipPattern?: "solid" | "dashed" | "dotted";
  diagramKey?: DiagramKeyLayout | null;
  diagramTitle?: DiagramTitleLayout | null;
  markerId?: string;
  selected?: string | null;
  selectedInstance?: string | null;
  selectedGroup?: readonly string[];
  selectedNote?: string;
  selectedStep?: string;
  selectedSequenceItem?: string;
  zoom?: number;
  bindings?: SceneBindings;
};

// Canvas and file export paint the same accepted geometry. Only the canvas
// supplies bindings and overlays; exports never mount the gesture adapter.
export function DrawingRenderer({
  drawing,
  scene: shown,
  frame,
  presentation,
  relationshipPattern = "solid",
  diagramKey,
  diagramTitle,
  markerId,
  selected = null,
  selectedInstance,
  selectedGroup = [],
  selectedNote,
  selectedStep,
  selectedSequenceItem,
  zoom = 1,
  bindings,
}: DrawingRendererProps) {
  const showAuthoringHints = !!bindings;
  const armedMode = !!bindings?.armedMode;
  const dockPreview = bindings?.dockPreview;
  const inked = presentation.style === "hand-drawn";
  const relationshipDash = inked ? inkedLineStyleDash : lineStyleDash;
  const relationshipWeight = (id: string, pressure = false) => {
    const picked = selected === id;
    if (pressure) return picked ? 2.6 : 1.8;
    if (inked) return picked ? 4.2 : 3.1;
    return picked ? 3 : 2;
  };
  function lineInk(
    path: { path: ArrowPath; points: readonly Point[] },
    id: string,
    pattern: keyof typeof relationshipDash,
    fill = "currentColor",
  ) {
    const width = selected === id ? 5.9 : 4.7;
    const cubic = path.path.segments[0]?.kind === "cubic";
    const d =
      pattern === "solid"
        ? penStroke(path.points, width, cubic)
        : penDashes(path.points, width, cubic, pattern === "dotted");
    return d && <PenMark part="line" d={d} fill={fill} />;
  }
  const drawingFont = presentation.font;
  const { fontScale } = shown;
  const generatedId = useId().replace(/:/g, "");
  const marker = markerId ?? generatedId;
  const labelBounds = [
    ...shown.edges.map((edge) => ({
      labelWidth: edge.labelWidth,
      labelHeight: edge.labelHeight,
      centre: bindings?.labelPosition(edge, false) ?? edge.centre,
    })),
    ...shown.stepEdges,
  ].filter(({ labelWidth }) => labelWidth > 0);
  const clearStroke = labelStrokeClearance(frame, labelBounds);
  const clearanceId = generatedId + "-label-clearance";
  const strokeClip = clearStroke === null ? undefined : `url(#${clearanceId})`;
  // Very short connectors can fit entirely under a single authored label.
  // Leave their shaft visible; on every connector keep the tip independent
  // of clipping so a close label never erases the direction.
  const clipConnector = (path: ArrowPath) => {
    if (!strokeClip) return undefined;
    const points = pathPoints(path);
    const covered = labelBounds.some(({ centre, labelWidth, labelHeight }) =>
      points.every(
        ({ x, y }) =>
          Math.abs(x - centre.x) <= labelWidth / 2 + 3 &&
          Math.abs(y - centre.y) <= labelHeight / 2 + 3,
      ),
    );
    return covered ? undefined : strokeClip;
  };
  const arrowLayouts = new Map(
    (drawing.arrowLayouts ?? []).map((layout) => [layout.arrow, layout]),
  );
  const arrowColours = new Map(
    (drawing.arrowLayouts ?? []).flatMap(({ arrow, colour }) =>
      colour ? [[arrow, colour] as const] : [],
    ),
  );
  const markerForColour = (colour: string | undefined) =>
    colour ? marker + "-" + colour.slice(1) : marker;
  const markerReference = (colour?: string) => `url(#${markerForColour(colour)})`;

  // Keep authored labels reachable even where a shape covers the connector.
  const arrowLabel = (e: SceneEdge, subdued: boolean) => {
    if (!e.label.length) return null;
    const labelled = !subdued && !!bindings?.movableLabels;
    const labelPosition = bindings?.labelPosition(e, subdued) ?? e.centre;
    return (
      <g
        key={e.arrow.id}
        {...bindings?.arrowLabel(e, subdued)}

        data-arrow-label={e.arrow.id}
        className={labelled ? "movable-arrow-label" : undefined}
      >
        {showAuthoringHints && arrowLabelHitArea(labelPosition, e.labelWidth, e.labelHeight)}
        <text textAnchor="middle" className="arrow-label" {...bindings?.arrowLabelText(e, subdued)}>
          {e.label.map((l, i) => (
            <tspan
              key={i}
              x={labelPosition.x}
              y={labelPosition.y - e.labelHeight / 2 + (16 + i * 18) * fontScale}
            >
              {l}
            </tspan>
          ))}
        </text>
      </g>
    );
  };

  // One arrow renderer shared by the placed edges and the subdued trace
  // (archie #12): identical geometry and selection behaviour; the subdued
  // variant draws dashed and faint through .subdued-edge and offers no label
  // editing — its parent lives on another drawing.
  const edgeGroup = (e: SceneEdge, subdued: boolean) => {
    const d = arrowPathSvg(e.path);
    const colour = subdued ? undefined : arrowColours.get(e.arrow.id);
    const pattern = subdued
      ? "dashed"
      : relationshipStyle(relationshipPattern, arrowLayouts.get(e.arrow.id));
    return (
      <g
        key={e.arrow.id}
        data-arrow={e.arrow.id}
        data-subdued={subdued ? "true" : undefined}
        aria-label={e.description}
        tabIndex={showAuthoringHints ? 0 : undefined}
        aria-keyshortcuts={!subdued && bindings?.editLabels ? "F2" : undefined}
        {...bindings?.arrow(e, subdued)}
        className={subdued ? "subdued-edge" : undefined}
      >
        <title>
          {e.description}
          {!subdued && bindings?.editLabels ? " · F2 to edit label" : ""}
        </title>
        {showAuthoringHints && !subdued && (
          // Even a perfectly horizontal or vertical path needs a nonempty
          // focus box now that its label is painted outside the arrow group.
          <circle
            cx={e.centre.x}
            cy={e.centre.y}
            r={1}
            fill="none"
            pointerEvents="none"
            aria-hidden="true"
          />
        )}
        <path d={d} fill="none" stroke="transparent" strokeWidth="18" />
        <path
          d={d}
          fill="none"
          stroke={colour ?? "currentColor"}
          strokeOpacity={0}
          strokeLinecap={inked ? "round" : undefined}
          strokeLinejoin={inked ? "round" : undefined}
          strokeDasharray={relationshipDash[pattern]}
          strokeWidth={relationshipWeight(e.arrow.id, inked && pattern === "solid")}
          markerEnd={markerReference(colour)}
        />
        <g clipPath={clipConnector(e.path)}>
          <path
            d={d}
            fill="none"
            strokeLinecap={inked ? "round" : undefined}
            strokeLinejoin={inked ? "round" : undefined}
            stroke={colour ?? "currentColor"}
            strokeDasharray={relationshipDash[pattern]}
            strokeWidth={relationshipWeight(e.arrow.id, inked && pattern === "solid")}
          />
          {inked && !subdued && lineInk(e, e.arrow.id, pattern, colour)}
        </g>
        {(subdued || !showAuthoringHints) && arrowLabel(e, subdued)}
      </g>
    );
  };
  // Numbered interaction steps (archie #14, ADR 0010): the same edge geometry as
  // a structural arrow plus the step's authored order — a numbered badge beside
  // the label. The number is render-only: it reads from the diagram's step
  // order, so reordering never touches placements or ids.
  const stepGroup = (e: StepEdge) => {
    const d = arrowPathSvg(e.path);
    const kind = drawing.style === "sequence" ? e.step.messageKind : undefined;
    const pattern =
      kind === "reply" || kind === "create" ? "dashed" : kind ? "solid" : relationshipPattern;
    const terminal = kind === "destroy" || kind === "lost";
    const open = kind === "async" || kind === "reply" || kind === "create";
    const start = e.points[0],
      end = e.points.at(-1);
    return (
      <g
        key={e.step.id}
        data-step={e.step.id}
        data-message-kind={kind}
        role={bindings?.pickSteps ? "button" : undefined}
        aria-pressed={bindings?.pickSteps ? selectedStep === e.step.id : undefined}
        aria-label={`Step ${e.number}: ${e.description}`}
        tabIndex={showAuthoringHints ? 0 : undefined}
        aria-keyshortcuts={bindings?.editLabels ? "F2" : undefined}
        {...bindings?.step(e)}
        className="step-edge"
      >
        <title>{`Step ${e.number}: ${e.description}${bindings?.editLabels ? " · F2 to edit label" : ""}`}</title>
        <path d={d} fill="none" stroke="transparent" strokeWidth="18" />
        <path
          d={d}
          fill="none"
          stroke={"currentColor"}
          strokeOpacity={0}
          strokeLinecap={inked ? "round" : undefined}
          strokeLinejoin={inked ? "round" : undefined}
          strokeDasharray={relationshipDash[pattern]}
          strokeWidth={relationshipWeight(e.step.id, inked && pattern === "solid")}
          markerEnd={
            terminal ? undefined : open ? `url(#${marker}-sequence-open)` : markerReference()
          }
        />
        <g clipPath={clipConnector(e.path)}>
          <path
            d={d}
            fill="none"
            strokeLinecap={inked ? "round" : undefined}
            strokeLinejoin={inked ? "round" : undefined}
            stroke="currentColor"
            strokeDasharray={relationshipDash[pattern]}
            strokeWidth={relationshipWeight(e.step.id, inked && pattern === "solid")}
          />
          {inked && lineInk(e, e.step.id, pattern)}
        </g>
        {!e.step.gateId && ((kind === "found" && start) || (kind === "lost" && end)) && (
          <circle
            cx={kind === "found" ? start.x : end?.x}
            cy={kind === "found" ? start.y : end?.y}
            r={5}
            fill="currentColor"
          />
        )}
        {kind === "destroy" && end && (
          <path
            d={`M${end.x - 6},${end.y - 6} l12,12 M${end.x + 6},${end.y - 6} l-12,12`}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          />
        )}
        {e.label.length > 0 && (
          <>
            {showAuthoringHints && arrowLabelHitArea(e.centre, e.labelWidth, e.labelHeight)}
            <text textAnchor="middle" className="arrow-label" {...bindings?.stepText(e)}>
              {e.label.map((l, i) => (
                <tspan
                  key={i}
                  x={e.centre.x}
                  y={e.centre.y - e.labelHeight / 2 + (16 + i * 18) * fontScale}
                >
                  {l}
                </tspan>
              ))}
            </text>
          </>
        )}
        {/* The step number badge sits left of the label (or at the midpoint
          when the step is unlabelled), clear of the arrowhead. Sequence style
          (archie #15) carries no badge: the vertical message order IS the
          sequence's numbering, so a disc would only add noise. */}
        {drawing.style !== "sequence" && (
          <g
            className="step-number"
            transform={`translate(${e.centre.x - e.labelWidth / 2 - 16} ${e.centre.y})`}
            aria-hidden="true"
          >
            <circle r={11} />
            <text textAnchor="middle" y={4}>
              {e.number}
            </text>
          </g>
        )}
      </g>
    );
  };
  function dockingSlot(card: Card | InstanceCard) {
    if (!dockPreview) return undefined;
    const target = dockPreview.card;
    const same =
      "instance" in card
        ? "instance" in target && target.instance.id === card.instance.id
        : !("instance" in target) && target.item.id === card.item.id;
    return same ? dockPreview.slot : undefined;
  }
  return (
    <svg
      ref={bindings?.svgRef}
      {...bindings?.svg}
      className="drawing"
      data-drawing-style={inked ? "hand-drawn" : "clean"}
      data-drawing-font={drawingFont}
      data-drawing-font-size={presentation.fontSize}
      style={
        {
          "--archie-drawing-font": drawingFontStacks[drawingFont],
          "--archie-font-scale": fontScale,
        } as CSSProperties
      }
      data-agent-geometry-resting={bindings?.geometryResting}
      aria-label={drawingCaption(drawing) + " drawing"}
      // The caller supplies the frame: the editor can extend it to its
      // viewport; export uses diagram bounds. Matching the physical size
      // to the viewBox extent preserves the exact zoom and pointer mapping.
      width={(frame.right - frame.left) * zoom}
      height={(frame.bottom - frame.top) * zoom}
      viewBox={[frame.left, frame.top, frame.right - frame.left, frame.bottom - frame.top].join(
        " ",
      )}
    >
      <defs>
        {clearStroke !== null && (
          <clipPath id={clearanceId}>
            <path d={clearStroke} />
          </clipPath>
        )}
        {[undefined, ...new Set(arrowColours.values())].map((colour) => (
          <marker
            key={markerForColour(colour)}
            id={markerForColour(colour)}
            viewBox="0 0 12 10"
            refX={inked ? "11.7" : "12"}
            refY="5"
            markerWidth="12"
            markerHeight="10"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            {inked ? (
              <PenMark
                part="tip"
                d={penStroke(
                  [
                    { x: 2, y: 1.6 },
                    { x: 10.8, y: 5 },
                    { x: 2, y: 8.4 },
                  ],
                  3.1,
                )}
                fill={colour ?? "currentColor"}
              />
            ) : (
              <path d="M0 0 L12 5 L0 10 Z" fill={colour ?? "currentColor"} />
            )}
          </marker>
        ))}
        <marker
          id={`${marker}-sequence-open`}
          viewBox="0 0 12 10"
          refX="11"
          refY="5"
          markerWidth="11"
          markerHeight="10"
          orient="auto"
        >
          <path d="M1 1 L11 5 L1 9" fill="none" stroke="currentColor" strokeWidth="1.3" />
        </marker>
      </defs>
      {shown.sequenceFrame &&
        (() => {
          const { left, top, width, height } = shown.sequenceFrame;
          const caption = "sd " + drawing.title;
          const header = Math.min(width - 12, 28 + caption.length * 9);
          return (
            <g data-sequence-frame="true" pointerEvents="none" color="var(--archie-ink)">
              <rect
                x={left}
                y={top}
                width={width}
                height={height}
                fill="none"
                stroke="currentColor"
              />
              <path
                d={`M${left},${top + 30} h${header - 12} l12,-12 v-18`}
                fill="none"
                stroke="currentColor"
              />
              <text x={left + 8} y={top + 21} fill="currentColor">
                {caption}
              </text>
            </g>
          );
        })()}
      {bindings?.previews}
      {/* Sequence lifelines (archie #15): dashed stems under each participant,
          drawn beneath the cards and message labels. */}
      {shown.lifelines.map((l: Lifeline) => (
        <g key={"lifeline-" + l.card.item.id} aria-hidden="true" className="lifeline">
          <line clipPath={strokeClip} x1={l.x} y1={l.top} x2={l.x} y2={l.bottom} />
        </g>
      ))}
      {shown.sequenceItems.map(({ item, title, bounds }) => {
        const { left: x, top: y, width: w, height: h } = bounds;
        const selectedItem = selectedSequenceItem === item.id;
        const isFrame = item.kind === "fragment" || item.kind === "reference";
        const heading =
          item.kind === "fragment"
            ? item.operator === "region"
              ? "critical"
              : (item.operator ?? "opt")
            : item.kind === "reference"
              ? "ref"
              : undefined;
        const content = [title, item.label].filter(Boolean).join(": ");
        const lines = wrap(content, Math.max(8, Math.floor((w - 16) / 8)));
        const activate = () => bindings?.sequenceItem?.(item.id);
        const colour = selectedItem ? "var(--archie-accent, currentColor)" : "currentColor";
        return (
          <g
            key={item.id}
            data-sequence-item={item.id}
            data-sequence-kind={item.kind}
            color="var(--archie-ink)"
            role={bindings?.sequenceItem ? "button" : undefined}
            aria-label={`${item.kind}: ${content || item.id}`}
            aria-pressed={bindings?.sequenceItem ? selectedItem : undefined}
            tabIndex={bindings?.sequenceItem ? 0 : undefined}
            onClick={
              bindings?.sequenceItem
                ? (event) => {
                    event.stopPropagation();
                    activate();
                  }
                : undefined
            }
            onKeyDown={
              bindings?.sequenceItem
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      event.stopPropagation();
                      activate();
                    }
                  }
                : undefined
            }
          >
            {item.kind === "termination" ? (
              <path
                d={`M${x},${y - 7} l${w},14 m-${w},0 l${w},-14`}
                fill="none"
                stroke={colour}
                strokeWidth={2}
              />
            ) : item.kind === "duration" || item.kind === "time" ? (
              <path
                d={item.kind === "duration" ? `M${x + 10},${y} h-10 v${h} h10` : `M${x},${y} h${w}`}
                fill="none"
                stroke={colour}
              />
            ) : (
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                stroke={colour}
                strokeWidth={selectedItem ? 3 : 1.5}
                fill={isFrame ? "none" : "var(--archie-paper, white)"}
              />
            )}
            {heading && (
              <text x={x + 8} y={y + 19} fill={colour} fontWeight="bold">
                {heading}
              </text>
            )}
            {item.guards?.map((guard, index) => {
              const yy = y + (index * h) / item.guards!.length;
              return (
                <g key={index}>
                  {index > 0 && (
                    <path d={`M${x},${yy} h${w}`} stroke={colour} strokeDasharray="4 4" />
                  )}
                  <text x={x + 8} y={yy + (index > 0 ? 18 : 38)} fill={colour}>{`[${guard}]`}</text>
                </g>
              );
            })}
            {content && (
              <text
                x={x + 8}
                y={y + (heading ? (item.guards?.length ? 58 : 38) : 23)}
                fill={colour}
              >
                {lines
                  .slice(0, Math.max(1, Math.floor((h - (heading ? 38 : 20)) / 18)))
                  .map((line, index) => (
                    <tspan key={index} x={x + 8} dy={index ? 18 : 0}>
                      {line}
                    </tspan>
                  ))}
              </text>
            )}
          </g>
        );
      })}
      {shown.groups.map(({ group, bounds }) => (
        <rect
          key={group.id}
          data-visual-group={group.id}
          className="visual-group-frame"
          clipPath={strokeClip}
          pointerEvents="none"
          x={bounds.left}
          y={bounds.top}
          width={bounds.width}
          height={bounds.height}
          rx={8}
        />
      ))}
      {shown.edges.map((e) => edgeGroup(e, false))}
      {/* The inherited parent summaries render with no trace at all (archie #59,
          ADR 0016): the drill-down shows only the parent shapes; the author
          recreates the connections through mouse gestures. */}
      {shown.stepEdges.map((e) => stepGroup(e))}
      {shown.boundary && (
        <g
          aria-hidden="true"
          className="scope-boundary"
          data-dock-slot={
            dockPreview &&
            !("instance" in dockPreview.card) &&
            dockPreview.card.item.id === drawing.scope?.element &&
            !shown.cards.some((card) => card.item.id === dockPreview.card.item.id) &&
            !shown.ghosts.some((card) => card.item.id === dockPreview.card.item.id)
              ? dockPreview.slot
              : undefined
          }
        >
          <rect
            x={shown.boundary.left}
            y={shown.boundary.top}
            width={shown.boundary.width}
            height={shown.boundary.height}
            rx={cardGeometry.boundaryRadius}
            className="scope-boundary-rect"
            clipPath={strokeClip}
          />
          <text
            x={shown.boundary.left + 12}
            y={shown.boundary.top + 20}
            className="scope-boundary-label"
          >
            {shown.scopeLabel}
          </text>
        </g>
      )}
      {shown.parentBoundary && (
        // Parent scope boundary (R5 D5): the diagram one level up, when itself
        // scoped, so the nesting reads correctly. Drawn beneath the ghosts and
        // the scope boundary.
        <g aria-hidden="true" className="scope-boundary parent-scope-boundary">
          <rect
            x={shown.parentBoundary.left}
            y={shown.parentBoundary.top}
            width={shown.parentBoundary.width}
            height={shown.parentBoundary.height}
            rx={cardGeometry.boundaryRadius}
            className="scope-boundary-rect"
            clipPath={strokeClip}
          />
          <text
            x={shown.parentBoundary.left + 12}
            y={shown.parentBoundary.top + 20}
            className="scope-boundary-label"
          >
            {shown.parentScopeLabel}
          </text>
        </g>
      )}
      {shown.notes.map((layout) => (
        <g
          key={layout.note.id}
          data-diagram-note={layout.note.id}
          className="diagram-note"
          style={layout.note.fill ? { color: contrastingInk(layout.note.fill) } : undefined}
          role={bindings?.pickNotes ? "button" : undefined}
          aria-label={bindings?.pickNotes ? "Sticky note: " + layout.note.text : undefined}
          aria-pressed={bindings?.pickNotes ? selectedNote === layout.note.id : undefined}
          tabIndex={bindings?.pickNotes && !armedMode ? 0 : undefined}
          pointerEvents={!bindings?.pickNotes || armedMode ? "none" : undefined}
          {...bindings?.note(layout)}
        >
          <DiagramNoteFace layout={layout} fontScale={fontScale} />
        </g>
      ))}
      {shown.ghosts.map((g) => {
        // Selectable parent context is still read-only on this drawing. A
        // deliberate drag repositions its authored depiction on the parent.
        const top = g.y - g.height / 2,
          left = g.x - g.width / 2;
        const selectedParent = showAuthoringHints && g.item.id === selected;
        return (
          <g
            key={g.item.id}
            data-ghost={g.item.id}
            data-dock-slot={dockingSlot(g)}
            style={depictedCardStyle(g)}
            data-shape={g.shape}
            role={showAuthoringHints ? "button" : undefined}
            aria-label={
              showAuthoringHints ? elementCaption(g.item) + ", parent diagram shape" : undefined
            }
            aria-pressed={showAuthoringHints ? selectedParent : undefined}
            tabIndex={showAuthoringHints ? 0 : undefined}
            className="ghost-card"
            {...bindings?.ghost(g)}
          >
            {cardFaces(g, left, top, selectedParent, inked, fontScale)}
          </g>
        );
      })}
      {showAuthoringHints &&
        shown.boundary &&
        !shown.cards.length &&
        !shown.instanceCards.length && (
          // The kind-aware empty hint sits against the boundary label (R5 D6):
          // inside the boundary, below its label, so an empty scoped view reads
          // as "this scope awaits its first part".
          <text
            aria-hidden="true"
            className="empty-hint-svg"
            x={shown.boundary.left + 16}
            y={shown.boundary.top + 48}
          >
            {drawing.kind === "container"
              ? "Add a container"
              : drawing.kind === "component"
                ? "Add a component"
                : drawing.kind === "code"
                  ? "Add a class, interface, function, type or table"
                  : drawing.kind === "deployment"
                    ? "Add a deployment node"
                    : "Add a person or software system"}
          </text>
        )}
      {shown.cards.map((c) => {
        const top = c.y - c.height / 2,
          left = c.x - c.width / 2;
        const selectedCard = selectedGroup.length
          ? selectedGroup.includes(c.item.id)
          : c.item.id === selected;
        return (
          <g
            key={c.item.id}
            data-element={c.item.id}
            data-dock-slot={dockingSlot(c)}
            style={depictedCardStyle(c)}
            data-shape={c.shape}
            aria-pressed={selectedCard}
            tabIndex={showAuthoringHints ? 0 : undefined}
            aria-keyshortcuts={bindings?.editLabels ? "F2" : undefined}
            {...bindings?.card(c)}
          >
            <title>
              {elementCaption(c.item) +
                ", " +
                c.role +
                (c.item.responsibility ? ", " + c.item.responsibility : "") +
                (bindings?.editLabels ? " · F2 to rename" : "")}
            </title>
            {cardFaces(c, left, top, selectedCard, inked, fontScale)}
          </g>
        );
      })}
      {/* Deployment instances (archie #17): each instance is its own card —
          keyed by the INSTANCE id, so several replicas of one element coexist
          and move independently. The shared element's geometry renders through
          the same cardFaces; the count rides the role label. */}
      {shown.instanceCards.map((c) => {
        const top = c.y - c.height / 2,
          left = c.x - c.width / 2;
        const selectedCard = c.instance.id === selectedInstance;
        const canRename = !!bindings?.editLabels;

        return (
          <g
            key={c.instance.id}
            data-instance={c.instance.id}
            data-dock-slot={dockingSlot(c)}
            data-element={c.item.id}
            style={depictedCardStyle(c)}
            data-shape={c.shape}
            aria-pressed={selectedCard}
            tabIndex={showAuthoringHints ? 0 : undefined}
            aria-keyshortcuts={canRename ? "F2" : undefined}
            {...bindings?.instance(c)}
          >
            <title>
              {elementCaption(c.item) +
                ", " +
                c.role +
                replicaSuffix(c.instance.count) +
                (c.item.responsibility ? ", " + c.item.responsibility : "")}
            </title>
            {cardFaces(c, left, top, selectedCard, inked, fontScale)}
          </g>
        );
      })}
      {bindings?.beforeLabels}
      {showAuthoringHints && shown.edges.map((edge) => arrowLabel(edge, false))}
      {bindings?.afterLabels}
      {shown.groups.map((item) => (
        <g
          key={item.group.id}
          data-group-header={item.group.id}
          role={bindings ? "button" : undefined}
          aria-label={item.group.label}
          aria-keyshortcuts={bindings ? "Shift+F10" : undefined}
          tabIndex={showAuthoringHints ? 0 : undefined}
          className="visual-group-header"
          {...bindings?.group(item)}
        >
          <title>{item.group.label}</title>
          <rect
            x={item.header.left}
            y={item.header.top}
            width={item.header.width}
            height={item.header.height}
            rx={5}
          />
          <text x={item.header.left + 9} y={item.header.top + 17 * Math.max(1, fontScale)}>
            {item.group.label.length > 25 ? item.group.label.slice(0, 24) + "…" : item.group.label}
          </text>
        </g>
      ))}
      {/* Paint roof routes over covered cards, or just the tip when an
          explicit Straight connector ends on the far side of its target.
          The original hit region still owns all interaction. */}
      {shown.edges
        .filter((edge) => edge.overlay || edge.tipOverlay)
        .map((edge) => {
          const colour = arrowColours.get(edge.arrow.id);
          const pattern = relationshipStyle(relationshipPattern, arrowLayouts.get(edge.arrow.id));
          const d = arrowPathSvg(edge.path);
          return (
            <g key={edge.arrow.id} aria-hidden="true" pointerEvents="none">
              {edge.overlay && (
                <g clipPath={clipConnector(edge.path)}>
                  <path
                    d={d}
                    fill="none"
                    strokeLinecap={inked ? "round" : undefined}
                    strokeLinejoin={inked ? "round" : undefined}
                    stroke={colour ?? "currentColor"}
                    strokeDasharray={relationshipDash[pattern]}
                    strokeWidth={relationshipWeight(edge.arrow.id, inked && pattern === "solid")}
                  />
                  {inked && lineInk(edge, edge.arrow.id, pattern, colour)}
                </g>
              )}
              <path
                data-overlap-arrow={edge.overlay ? edge.arrow.id : undefined}
                data-overlay-tip={edge.overlay ? undefined : edge.arrow.id}
                d={d}
                fill="none"
                stroke="none"
                markerEnd={markerReference(colour)}
              />
            </g>
          );
        })}
      {diagramKey && (
        <DiagramKey layout={diagramKey} menu={bindings?.keyMenu} drag={bindings?.keyDrag} />
      )}
      {diagramTitle && <DiagramTitleBlock layout={diagramTitle} bindings={bindings?.title} />}
      {bindings?.inline}
    </svg>
  );
}
