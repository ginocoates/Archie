import type { MouseEventHandler, PointerEventHandler, ReactNode, RefObject } from "react";
import type { CanvasBounds } from "./canvas-viewport";
import { coordinateLimit } from "@archie/model/schema";
import type {
  DepictionIcon,
  Diagram,
  Element,
  NotationKey,
  Point,
  RelationshipLineStyle,
} from "@archie/model/context";
import { depictionIconCatalogue } from "./depiction-icons";
import { DepictionGlyph } from "./DepictionGlyph";
import { CodeGlyph, type CodeGlyphKind } from "./CodeGlyph";
import { lineStyleDash, relationshipStyle } from "./relationship-appearance";
import { cardGeometry, wrap, type buildScene } from "./scene";

// Miniature samples derived from the same geometry constants Drawing.tsx
// renders with (scene.ts cardGeometry) and the same CSS variables, so the key
// recolours with the theme and cannot drift from the canvas symbols.
export type NotationSample = { key: NotationKey; label: string; svg: ReactNode };

function box(kind: "system" | "container" | "component" | "node" | "infrastructure") {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      {kind === "component" && (
        <>
          <rect
            x={8}
            y={2}
            width={cardGeometry.tabWidth * 0.6}
            height={cardGeometry.tabHeight * 0.75}
            rx={cardGeometry.tabRadius}
            className="key-card"
          />
          <rect
            x={26}
            y={2}
            width={cardGeometry.tabWidth * 0.6}
            height={cardGeometry.tabHeight * 0.75}
            rx={cardGeometry.tabRadius}
            className="key-card"
          />
        </>
      )}
      <rect
        x={8}
        y={kind === "component" ? 12 : 8}
        width={48}
        height={kind === "component" ? 24 : 24}
        rx={cardGeometry.radius}
        className={"key-card key-" + kind}
      />
      {(kind === "node" || kind === "infrastructure") && (
        // Deployment node silhouette (archie #16): the same cube glyph the
        // canvas draws in the card's top-left corner, so the key and palette
        // samples cannot drift from the drawing.
        <path
          className="key-chrome"
          d={`M 14 20 L 20 15 L 28 18 L 28 26 L 20 29 L 14 26 Z M 14 20 L 20 23 L 28 18 M 20 23 L 20 29`}
          fill="none"
        />
      )}
    </svg>
  );
}

function codeBox() {
  // Code constructs (archie #10) render as generic cards on the canvas —
  // the kind label (Class, Interface, …) identifies the construct. The key
  // and navigator match the plain box used in the drawing.
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect x={8} y={8} width={48} height={24} rx={cardGeometry.radius} className="key-card" />
    </svg>
  );
}

function person() {
  // Same vocabulary as the canvas person card: rounded body with a circular
  // head seated on its top edge (C4 silhouette).
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect
        x={16}
        y={16}
        width={32}
        height={18}
        rx={Math.min(cardGeometry.personRadius, 8)}
        className="key-card key-person"
      />
      <circle cx={32} cy={14} r={7} className="key-card key-person" />
    </svg>
  );
}

function cylinder() {
  const cap = cardGeometry.cylinderCap * 0.5;
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <path
        d={`M 16 ${8 + cap} A 16 ${cap} 0 0 1 48 ${8 + cap} L 48 ${32 - cap} A 16 ${cap} 0 0 1 16 ${32 - cap} Z`}
        className="key-card key-container"
      />
      <path
        d={`M 16 ${8 + cap} A 16 ${cap} 0 0 0 48 ${8 + cap}`}
        className="key-seam"
        fill="none"
      />
    </svg>
  );
}

// Container role silhouettes (ticket #54): browser frame, shell window,
// folder and bucket, drawn at key scale from the same vocabulary as the
// canvas symbols.
function browser() {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect
        x={8}
        y={8}
        width={48}
        height={24}
        rx={cardGeometry.radius}
        className="key-card key-container"
      />
      <line x1={8} y1={16} x2={56} y2={16} className="key-seam" />
      <g fill="currentColor">
        <circle cx={14} cy={12} r={2} />
        <circle cx={21} cy={12} r={2} />
        <circle cx={28} cy={12} r={2} />
      </g>
    </svg>
  );
}

function shell() {
  // Same ">_" prompt glyph the canvas shell silhouette carries.
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect
        x={8}
        y={8}
        width={48}
        height={24}
        rx={cardGeometry.radius}
        className="key-card key-container"
      />
      <path d="M 14 13 L 20 18 L 14 23 M 23 23 L 31 23" className="key-seam" fill="none" />
    </svg>
  );
}

function folder() {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect
        x={8}
        y={12}
        width={48}
        height={20}
        rx={cardGeometry.radius}
        className="key-card key-container"
      />
      <path
        d="M 12 12 L 12 8 Q 12 6 14 6 L 24 6 Q 26 6 27 8 L 29 12 Z"
        className="key-card key-container"
      />
    </svg>
  );
}

function bucket() {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <path d="M 12 10 L 52 10 L 46 32 L 18 32 Z" className="key-card key-container" />
      <ellipse cx={32} cy={10} rx={20} ry={4} className="key-card key-container" />
      <path d="M 12 10 A 20 4 0 0 0 52 10" className="key-seam" fill="none" />
    </svg>
  );
}

function arrow(style: RelationshipLineStyle = "solid") {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <line
        x1={8}
        y1={20}
        x2={48}
        y2={20}
        className="key-arrow"
        strokeDasharray={lineStyleDash[style]}
      />
      <polygon points="48,15 58,20 48,25" className="key-arrow-head" />
    </svg>
  );
}

function lifeline() {
  // Sequence lifeline (archie #15): the same dashed vertical stem the canvas
  // draws under each participant of a sequence-style dynamic diagram.
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <line x1={32} y1={4} x2={32} y2={36} className="key-lifeline" />
    </svg>
  );
}

function boundary() {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect
        x={8}
        y={8}
        width={48}
        height={24}
        rx={cardGeometry.boundaryRadius}
        className="key-boundary"
      />
    </svg>
  );
}

function techNote() {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect x={8} y={8} width={48} height={24} rx={cardGeometry.radius} className="key-card" />
      <line x1={16} y1={26} x2={48} y2={26} className="key-tech-line" />
    </svg>
  );
}

const shapeRows = {
  person: ["Person", person],
  system: ["Software system", () => box("system")],
  container: ["Container", () => box("container")],
  browser: ["Browser", browser],
  shell: ["Server application", shell],
  database: ["Database", cylinder],
  folder: ["Static files", folder],
  bucket: ["Object store", bucket],
  component: ["Component", () => box("component")],
  node: ["Deployment node", () => box("node")],
  infrastructure: ["Infrastructure node", () => box("infrastructure")],
  class: ["Class", codeBox],
  interface: ["Interface", codeBox],
  function: ["Function", codeBox],
  type: ["Type", codeBox],
  table: ["Table", codeBox],
  "scope-boundary": ["Scope boundary", boundary],
  technology: ["Technology", techNote],
  lifeline: ["Lifeline", lifeline],
} as const;
const containerSymbol = {
  box: "container",
  browser: "browser",
  shell: "shell",
  cylinder: "database",
  folder: "folder",
  bucket: "bucket",
} as const;

function entitySymbol({ kind, shape }: Pick<Element, "kind" | "shape">) {
  // Match the canvas precedence: component tabs, an explicit silhouette,
  // then the default for the entity kind.
  if (kind === "component") return kind;
  if (shape && shape !== "box") return containerSymbol[shape];
  return kind;
}

export function EntitySilhouette({ entity }: { entity: Pick<Element, "kind" | "shape"> }) {
  const symbol = entitySymbol(entity);
  return (
    <span className="nav-row-icon" data-entity-symbol={symbol} aria-hidden="true">
      {shapeRows[symbol][1]()}
    </span>
  );
}

function borderSample(style: RelationshipLineStyle) {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect
        className="key-card"
        x={8}
        y={8}
        width={48}
        height={24}
        rx={6}
        strokeDasharray={lineStyleDash[style]}
      />
    </svg>
  );
}
function fillSample(colour: string) {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <rect
        x={8}
        y={8}
        width={48}
        height={24}
        rx={6}
        className="key-card"
        style={{ fill: colour }}
      />
    </svg>
  );
}
function iconSample(icon: DepictionIcon) {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">
      <g transform="translate(20 8)">
        <DepictionGlyph icon={icon} stroke="var(--archie-ink)" />
      </g>
    </svg>
  );
}
const styleTitle: Record<RelationshipLineStyle, string> = {
  solid: "Solid",
  dashed: "Dashed",
  dotted: "Dotted",
};

export function getNotationSamples(
  drawing: Diagram,
  scene: ReturnType<typeof buildScene>,
  defaultLine: RelationshipLineStyle,
): NotationSample[] {
  const result = new Map<NotationKey, NotationSample>();
  const add = (key: NotationKey, label: string, glyph: () => ReactNode) => {
    if (!result.has(key)) result.set(key, { key, label, svg: glyph() });
  };
  const shape = (key: keyof typeof shapeRows) => {
    const [label, glyph] = shapeRows[key];
    add(key, label, glyph);
  };
  for (const card of [...scene.cards, ...scene.instanceCards, ...scene.ghosts]) {
    shape(entitySymbol(card));
    if (card.technology.length) shape("technology");
    if ("fill" in card && card.fill) {
      const colour = card.fill.toLowerCase();
      add(`fill-${colour.slice(1)}`, "Fill " + colour, () => fillSample(colour));
    }
    if ("border" in card && card.border) {
      const style = card.border;
      add(`border-${style}`, styleTitle[style] + " border", () => borderSample(style));
    }
    if ("icon" in card && card.icon) {
      const icon = card.icon;
      add(`icon-${icon}`, depictionIconCatalogue[icon][1] + " icon", () => iconSample(icon));
    }
  }
  if (scene.boundary || scene.parentBoundary) shape("scope-boundary");
  if (scene.lifelines.length) shape("lifeline");
  const layouts = new Map((drawing.arrowLayouts ?? []).map((layout) => [layout.arrow, layout]));
  const relationship = (line: RelationshipLineStyle) =>
    add(
      `relationship-${line}`,
      line === "solid" ? "Relationship" : styleTitle[line] + " relationship",
      () => arrow(line),
    );
  for (const edge of scene.edges)
    relationship(relationshipStyle(defaultLine, layouts.get(edge.arrow.id)));
  // Hidden parent summaries are indexed by the scene but are not drawn.
  if (scene.stepEdges.length) {
    add(
      `interaction-${defaultLine}`,
      styleTitle[defaultLine] +
        (drawing.style === "sequence" ? " sequence message" : " interaction step"),
      () => arrow(defaultLine),
    );
  }
  return [...result.values()];
}

// Architecture shapes share their canvas silhouettes. Code tools use
// the same kind badges as the canvas cards.
const sequenceGlyphPaths = {
  actor: "M12 2a3 3 0 1 0 0 6 3 3 0 1 0 0-6zm0 6v7m-6-4h12m-6 4-5 7m5-7 5 7",
  lifeline: "M4 3h16v6H4z M12 11v2m0 2v2m0 2v2",
  activation: "M12 2v4m0 12v4M9 6h6v12H9z",
  termination: "M12 3v2m0 2v2m-5 3 10 10m0-10L7 22",
  gate: "M12 8V3h9v18h-9v-5M3 12h6m0-3h6v6H9z",
  fragment: "M2 9V3h20v18H2V9h6l3-6M3 14h3m2 0h3m2 0h3m2 0h3",
  reference: "M2 8V3h20v18H2V8h6l3-5m-2 13 6-6m-4 0h4v4",
  duration: "M5 4h14M5 20h14M12 4v16m-3-13 3-3 3 3m-6 10 3 3 3-3",
  time: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zm0 4v5l4 2",
  "sequence-note": "M4 3h11l5 5v13H4z M15 3v5h5M8 12h8m-8 4h6",
  "sequence-frame": "M2 9V3h20v18H2V9h6l3-6",
  "message-self": "M6 3v18m1-14h14v9H7m4-4-4 4 4 4",
} as const;

type SequencePaletteGlyphKind = keyof typeof sequenceGlyphPaths | "message-found" | "message-lost";

function SequencePaletteGlyph({ kind }: { kind: SequencePaletteGlyphKind }) {
  const isBoundaryMessage = kind === "message-found" || kind === "message-lost";
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {isBoundaryMessage ? (
        <>
          <circle
            cx={kind === "message-found" ? 4 : 20}
            cy="12"
            r="2.5"
            fill="currentColor"
            stroke="none"
          />
          <path d={kind === "message-found" ? "M7 12h14m-4-4 4 4-4 4" : "M2 12h15m-4-4 4 4-4 4"} />
        </>
      ) : (
        <path d={sequenceGlyphPaths[kind]} />
      )}
    </svg>
  );
}

export type PaletteGlyphKind =
  | "person"
  | "system"
  | "container"
  | "database"
  | "component"
  // Deployment kinds (archie #16): the node silhouettes the canvas draws.
  | "node"
  | "infrastructure"
  | "arrow"
  | "note"
  | "title"
  | "key"
  | CodeGlyphKind
  | SequencePaletteGlyphKind;

export function PaletteGlyph({ kind }: { kind: PaletteGlyphKind }) {
  const glyphs: Record<Exclude<PaletteGlyphKind, SequencePaletteGlyphKind>, ReactNode> = {
    person: person(),
    system: box("system"),
    container: box("container"),
    database: cylinder(),
    component: box("component"),
    node: box("node"),
    infrastructure: box("infrastructure"),
    arrow: arrow(),
    key: (
      <svg viewBox="0 0 24 24">
        <rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" />
        <path d="M7 8h2m2 0h6M7 12h2m2 0h6M7 16h2m2 0h6" fill="none" stroke="currentColor" />
      </svg>
    ),
    title: (
      <svg viewBox="0 0 24 24">
        <path
          d="M5 5h14M12 5v8m-3 0h6M5 17h14M5 20h9"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    ),
    note: (
      <svg viewBox="0 0 24 24">
        <path d="M4 3h16v12l-6 6H4Z" fill="#fff3b0" stroke="#a47823" />
        <path d="M14 21v-6h6" fill="none" stroke="#a47823" />
      </svg>
    ),
    class: <CodeGlyph kind="class" />,
    interface: <CodeGlyph kind="interface" />,
    function: <CodeGlyph kind="function" />,
    type: <CodeGlyph kind="type" />,
    table: <CodeGlyph kind="table" />,
  };
  return (
    <span className="palette-glyph" aria-hidden="true">
      {kind in glyphs ? (
        glyphs[kind as keyof typeof glyphs]
      ) : (
        <SequencePaletteGlyph kind={kind as SequencePaletteGlyphKind} />
      )}
    </span>
  );
}

const keyWidth = 300;
const keyPadding = 12;
const keyGap = 16;
// Samples have a 40-unit viewport. Use its centre as the row baseline guide.
const keyGlyphTop = -10;
const keyGlyphCentre = keyGlyphTop + 20;
const keyDescriptionBaseline = 37;
const keyDescriptionLineHeight = 19;

export function layoutDiagramKey(
  drawing: Diagram,
  scene: ReturnType<typeof buildScene>,
  pattern: RelationshipLineStyle,
) {
  const notes = (drawing.key?.notes ?? []).map((note) => wrap(note, 32));
  let rowY = 38;
  const rows = getNotationSamples(drawing, scene, pattern).map((symbol) => {
    const explanation = drawing.key?.explanations[symbol.key];
    const lines = explanation ? wrap(explanation, 26) : [];
    const row = { symbol, lines, y: rowY };
    rowY += lines.length ? keyDescriptionBaseline + lines.length * keyDescriptionLineHeight : 36;
    return row;
  });
  const empty = !rows.length && !notes.length;
  if (empty) rowY += 20;
  const noteRows = notes.map((lines) => {
    const note = { lines, y: rowY };
    rowY += lines.length * 17 + 2;
    return note;
  });
  const width = keyWidth * scene.fontScale;
  const height = (rowY + 8) * scene.fontScale;
  const content = scene.contentBounds;
  return {
    x:
      drawing.keyPosition?.x ??
      (content
        ? Math.max(content.left, content.right - width)
        : scene.left + scene.width - width - keyGap),
    y:
      drawing.keyPosition?.y ??
      (content ? content.bottom + keyGap : scene.top + scene.height - height - keyGap),
    width,
    height,
    scale: scene.fontScale,
    rows,
    notes: noteRows,
    empty,
    renderBudget:
      8 +
      noteRows.reduce((n, row) => n + row.lines.length, 0) +
      rows.reduce((n, row) => n + row.lines.length + 16, 0),
  };
}

export type DiagramKeyLayout = ReturnType<typeof layoutDiagramKey>;
export function clampDiagramKeyPosition({ x, y }: Point): Point {
  const coordinate = (value: number) =>
    Math.max(-coordinateLimit, Math.min(coordinateLimit, value));
  return { x: coordinate(x), y: coordinate(y) };
}
export function includeDiagramKey(frame: CanvasBounds, key: DiagramKeyLayout | null) {
  if (!key) return frame;
  return {
    left: Math.min(frame.left, key.x - keyGap),
    top: Math.min(frame.top, key.y - keyGap),
    right: Math.max(frame.right, key.x + key.width + keyGap),
    bottom: Math.max(frame.bottom, key.y + key.height + keyGap),
  };
}

type DiagramKeyDrag = {
  start: PointerEventHandler<SVGGElement>;
  cancel: PointerEventHandler<SVGGElement>;
  consumeClick: MouseEventHandler<SVGGElement>;
};
export type DiagramKeyMenu = {
  open?: (anchor: Point, trigger: SVGGElement) => void;
  select: () => void;
  selected: boolean;
  target: RefObject<SVGGElement | null>;
};

export function DiagramKey({
  layout,
  menu,
  drag,
}: {
  layout: DiagramKeyLayout;
  menu?: DiagramKeyMenu;
  drag?: DiagramKeyDrag;
}) {
  return (
    <g
      ref={menu?.target}
      role="region"
      aria-label="Diagram key"
      aria-haspopup={menu?.open ? "menu" : undefined}
      aria-keyshortcuts={menu?.open ? "Enter Space Shift+F10" : menu ? "Enter Space" : undefined}
      tabIndex={menu ? 0 : undefined}
      className={menu ? "drawing-key-interactive" : undefined}
      data-key-selected={menu?.selected ? "true" : undefined}
      data-export-part="key"
      data-key-draggable={drag ? "true" : undefined}
      onPointerDown={drag?.start}
      onPointerCancel={drag?.cancel}
      onLostPointerCapture={drag?.cancel}
      onClickCapture={drag?.consumeClick}
      fill="var(--archie-ink)"
      transform={`translate(${layout.x} ${layout.y})${layout.scale === 1 ? "" : ` scale(${layout.scale})`}`}
      onClick={(event) => {
        event.stopPropagation();
        if (!event.defaultPrevented) menu?.select();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        menu?.open?.({ x: event.clientX, y: event.clientY }, event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (!menu) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          menu.select();
          return;
        }
        if (!menu.open || (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")))
          return;
        event.preventDefault();
        event.stopPropagation();
        const trigger = event.currentTarget;
        const bounds = trigger.getBoundingClientRect();
        menu.open({ x: bounds.left + 12, y: bounds.top + 12 }, trigger);
      }}
    >
      <rect
        data-key-background
        width={layout.width / layout.scale}
        height={layout.height / layout.scale}
        rx={6}
        fill="var(--archie-panel)"
        stroke="var(--archie-line)"
      />
      <text x={keyPadding} y={23} fontSize={16} fontWeight={700}>
        Diagram key
      </text>
      {layout.empty && (
        <text x={keyPadding} y={49} fontSize={13} fill="var(--archie-muted)">
          No symbols on this diagram yet.
        </text>
      )}
      {layout.rows.map(({ symbol, lines, y }) => (
        <g key={symbol.key} data-notation-key={symbol.key} data-key-row>
          <g transform={`translate(${keyPadding} ${y + keyGlyphTop})`}>{symbol.svg}</g>
          {/* SVG uses the dominant baseline; the PDF renderer reads alignment-baseline. */}
          <text
            x={keyPadding + 68}
            y={y + keyGlyphCentre}
            style={{ fontSize: 14 }}
            dominantBaseline="central"
            alignmentBaseline="central"
          >
            {symbol.label}
          </text>
          {lines.map((line, index) => (
            <text
              key={index}
              x={keyPadding + 68}
              y={y + keyDescriptionBaseline + index * keyDescriptionLineHeight}
              style={{ fontSize: 13 }}
            >
              {line}
            </text>
          ))}
        </g>
      ))}
      {layout.notes.map(({ lines, y }, row) => (
        <g key={row} data-key-row>
          {lines.map((line, index) => (
            <text key={index} x={keyPadding} y={y + 10 + index * 17} fontSize={13}>
              {line}
            </text>
          ))}
        </g>
      ))}
    </g>
  );
}
