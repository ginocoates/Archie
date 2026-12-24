export const relationshipLineStyles = ["solid", "dashed", "dotted"] as const;
export type RelationshipLineStyle = (typeof relationshipLineStyles)[number];
export const depictionIcons = [
  "external-link",
  "app-window",
  "panels-top-left",
  "layout-dashboard",
  "monitor",
  "smartphone",
  "laptop",
  "tablet",
  "globe",
  "cloud",
  "server",
  "cloud-upload",
  "cloud-download",
  "container",
  "box",
  "cpu",
  "hard-drive",
  "memory-stick",
  "layers",
  "boxes",
  "microchip",
  "database",
  "database-backup",
  "table",
  "cylinder",
  "warehouse",
  "archive",
  "folder",
  "file-text",
  "chart-column",
  "chart-line",
  "network",
  "router",
  "ethernet-port",
  "radio-tower",
  "wifi",
  "waypoints",
  "cable",
  "unplug",
  "plug",
  "webhook",
  "shield",
  "shield-check",
  "lock",
  "key-round",
  "fingerprint",
  "scan-face",
  "eye",
  "triangle-alert",
  "activity",
  "user",
  "users",
  "contact",
  "building-2",
  "headphones",
  "message-square",
  "bell",
  "code",
  "terminal",
  "git-branch",
  "git-merge",
  "git-pull-request",
  "package",
  "workflow",
  "list-checks",
  "timer",
] as const;
export const notationKeys = [
  "person",
  "system",
  "container",
  "browser",
  "shell",
  "database",
  "folder",
  "bucket",
  "component",
  "node",
  "infrastructure",
  "class",
  "interface",
  "function",
  "type",
  "table",
  "scope-boundary",
  "technology",
  "lifeline",
  "relationship-solid",
  "relationship-dashed",
  "relationship-dotted",
  "interaction-solid",
  "interaction-dashed",
  "interaction-dotted",
  "border-solid",
  "border-dashed",
  "border-dotted",
  ...depictionIcons.map((icon) => `icon-${icon}` as const),
] as const;
export type NotationKey = (typeof notationKeys)[number] | `fill-${string}`;
export type DiagramKeyContent = {
  explanations: Partial<Record<NotationKey, string>>;
  notes: string[];
};

export type Point = { x: number; y: number };
export type DepictionSize = { width: number; height: number };
export type ArrowRoute = "straight" | "angled" | "curved";
export const suppliedThemes = [
  "archie-charcoal-amber-1",
  "archie-slate-blue-1",
  "archie-paper-plum-1",
] as const;
export const depictionBorders = ["solid", "dashed", "dotted"] as const;
export const textAlignments = ["left", "center", "right"] as const;
export type SuppliedTheme = (typeof suppliedThemes)[number];
export type DepictionBorder = (typeof depictionBorders)[number];
export type DepictionIcon = (typeof depictionIcons)[number];
export type DepictionAppearance = { fill?: string; border?: DepictionBorder; icon?: DepictionIcon };
export type DepictionAppearancePatch = {
  [K in keyof DepictionAppearance]?: DepictionAppearance[K] | null;
};
export type TextAlignment = (typeof textAlignments)[number];
export type Placement = Point & {
  element: string;
  reference?: true;
  size?: DepictionSize;
  alignment?: TextAlignment;
} & DepictionAppearance;
export type ElbowSlot = "first" | "second";
// Legacy axis-only controls do not have the free marker.
export type ArrowBend = Point & { free: true };
export type ArrowBends = Partial<Record<ElbowSlot, ArrowBend>>;
export type ArrowEndpointSlot = "start" | "end";
export type ArrowAnchor = { side: "top" | "right" | "bottom" | "left"; offset: number };
export type ArrowAnchors = Partial<Record<ArrowEndpointSlot, ArrowAnchor>>;
export type ArrowLayout = {
  arrow: string;
  route?: ArrowRoute;
  elbowBase?: "straight" | "curved";
  label?: Point;
  curve?: Point;
  bends?: ArrowBends;
  anchors?: ArrowAnchors;
  colour?: string;
  lineStyle?: RelationshipLineStyle;
};
export type ArrowLayoutPatch = {
  route?: ArrowRoute | null;
  label?: Point | null;
  curve?: Point | null;
  bends?: Partial<Record<ElbowSlot, ArrowBend | null>> | null;
  anchors?: Partial<Record<ArrowEndpointSlot, ArrowAnchor | null>> | null;
  colour?: string | null;
  lineStyle?: RelationshipLineStyle | null;
};
export type SelectionLayout =
  | { type: "move"; delta: Point }
  | { type: "align-left" }
  | { type: "align-top" }
  | { type: "distribute-x" };
export type Element = {
  id: string;
  // The C4 hierarchy kinds plus the code constructs a component's code view
  // draws (archie #10): classes, interfaces, functions, types and tables. A
  // code construct's detail — an operation signature, attributes, a column —
  // rides the same responsibility field the architecture kinds use.
  kind:
    | "person"
    | "system"
    | "container"
    | "component"
    | "node"
    | "infrastructure"
    | "class"
    | "interface"
    | "function"
    | "type"
    | "table";
  name: string;
  responsibility: string;
  shape?: "box" | "cylinder" | "browser" | "shell" | "folder" | "bucket";
  technology?: string;
};
export type Relationship = {
  id: string;
  source: string;
  target: string;
  label: string;
  protocol?: string;
  /** The explicit parent arrow this detail belongs to (ADR 0004): a system-to-system
   * relationship can own several container connections, and the grouping is recorded on
   * each child rather than inferred from endpoints or labels. The parent may live on
   * another diagram (the context summary of a container child); deleting the parent
   * clears the grouping but never the children. */
  parent?: { arrow: string };
};
/** One ordered interaction step of a dynamic diagram (archie #14, ADR 0010): the
 * diagram owns its steps outright — participants reference shared elements, but the
 * step itself lives here, so labelling, ordering or removing it never touches an
 * arrow on a higher-level diagram. Repeated endpoints are ordinary: the same two
 * participants can carry several numbered steps. */
export const sequenceMessageKinds = [
  "sync",
  "async",
  "reply",
  "self",
  "create",
  "destroy",
  "found",
  "lost",
] as const;
export type SequenceMessageKind = (typeof sequenceMessageKinds)[number];
export const sequenceItemKinds = [
  "activation",
  "termination",
  "gate",
  "fragment",
  "reference",
  "duration",
  "time",
  "note",
] as const;
export const sequenceOperators = ["alt", "opt", "loop", "par", "break", "neg", "region"] as const;
export type SequenceItem = Point & {
  id: string;
  kind: (typeof sequenceItemKinds)[number];
  width?: number;
  height?: number;
  label: string;
  operator?: (typeof sequenceOperators)[number];
  participant?: string;
  startStep?: string;
  endStep?: string;
  reference?: string;
  guards?: string[];
};
export type Step = {
  id: string;
  from: string;
  to: string;
  label: string;
  messageKind?: SequenceMessageKind;
  guard?: string;
  gateId?: string;
};
/** One placed instance of a shared element on a deployment diagram (archie
 * #17): the diagram owns its instances outright — they reference a model
 * element, but the instance itself lives here, so its position, count and
 * removal never touch another environment's drawing or the element. Several
 * instances may refer to one element on one view; each carries its own
 * identity (`id`) and replica count (`count`), so four Application B replicas
 * on Host A are four instances of the same container (features
 * deployment-diagrams :52/:59/:65). */
export type Instance = {
  id: string;
  element: string;
  /** How many replicas this instance shows. At least one; a count above one
   * renders as a stacked card with its count (feature :52). */
  count: number;
  fill?: string;
  alignment?: TextAlignment;
} & Point;
export type VisualGroup = { id: string; label: string; members: string[] };
type DiagramNoteFormat = { alignment?: TextAlignment; fill?: string; icon?: DepictionIcon };
export type DiagramNote = Point & { id: string; text: string } & DiagramNoteFormat;
export type DiagramNoteFormatPatch = {
  [K in keyof DiagramNoteFormat]?: DiagramNoteFormat[K] | null;
};
export const drawingStyles = ["clean", "hand-drawn"] as const;
export const drawingFonts = ["sans", "serif", "mono", "draw"] as const;
export const drawingFontSizes = [12, 14, 16, 18, 20] as const;
/** Legacy files without a size were authored at this scale. */
export const legacyDrawingFontSize = 16;
export const defaultDrawingPresentation = {
  style: "hand-drawn",
  font: "draw",
  fontSize: 14,
} as const satisfies Required<DrawingPresentation>;
export type DrawingFontSize = (typeof drawingFontSizes)[number];
export type DrawingPresentation = {
  fontSize?: DrawingFontSize;
  style?: (typeof drawingStyles)[number];
  font?: (typeof drawingFonts)[number];
};
export type Diagram = {
  id: string;
  kind: "context" | "landscape" | "container" | "component" | "code" | "dynamic" | "deployment";
  title: string;
  customTitle?: true;
  scopeText?: string;
  key?: DiagramKeyContent;
  /** When omitted, legacy diagrams use the shared presentation default. */
  keyVisible?: boolean;
  /** Top-left of the legend in drawing coordinates; omitted for automatic placement. */
  keyPosition?: Point;
  titleBlockPosition?: Point;
  titleBlockVisible?: boolean;
  /** Legacy settings retained for migration and round-trip compatibility. */
  presentation?: DrawingPresentation;
  scope?: { element: string } | null;
  /** Dynamic diagrams only: the drawing style, fixed at creation and never
   * converted afterwards (feature dynamic-diagrams :8). */
  style?: "numbered" | "sequence";
  placements: Placement[];
  relationships: string[];
  arrowLayouts?: ArrowLayout[];
  visualGroups?: VisualGroup[];
  notes?: DiagramNote[];
  /** Dynamic diagrams only: the ordered interaction steps, owned by this diagram. */
  steps?: Step[];
  sequenceItems?: SequenceItem[];
  sequenceFrame?: boolean;
  /** Deployment diagrams only (archie #17): the placed instances of shared
   * elements, owned by this diagram. */
  instances?: Instance[];
};
export type Model = {
  format: "archie-model";
  version: 1;
  name: string;
  theme: "archie-light-1" | SuppliedTheme;
  presentation?: DrawingPresentation;
  focalSystem: string | null;
  elements: Element[];
  relationships: Relationship[];
  diagrams: Diagram[];
};
export type AttachedArrowLabelMove = { arrowId: string; position: Point };
type AttachedArrowLabelMoves = { labelMoves?: AttachedArrowLabelMove[] };
export type Intent =
  | { type: "setDiagramDetails"; diagramId: string; title: string; scopeText: string }
  | { type: "setDiagramKey"; diagramId: string; key: DiagramKeyContent | null }
  | { type: "setDiagramKeyVisibility"; diagramId: string; visible: boolean }
  | { type: "setDiagramKeyPosition"; diagramId: string; position: Point | null }
  | { type: "setDiagramTitleBlock"; diagramId: string; position?: Point | null; visible?: boolean }
  | {
      type: "setArrowAppearance";
      diagramId: string;
      arrowId: string;
      colour?: string | null;
      lineStyle?: RelationshipLineStyle | null;
    }
  | { type: "setModelTheme"; theme: SuppliedTheme }
  | { type: "setModelName"; name: string }
  | { type: "setModelPresentation"; presentation: DrawingPresentation }
  | {
      type: "setDepictionAppearance";
      diagramId: string;
      elementId: string;
      appearance: DepictionAppearancePatch;
    }
  | { type: "setArrowColour"; diagramId: string; arrowId: string; colour: string | null }
  | {
      type: "addElement";
      diagramId: string;
      element: Element;
      position: Point;
      size?: DepictionSize;
      alignment?: TextAlignment;
      focal: boolean;
    }
  | (AttachedArrowLabelMoves & {
      type: "editElement";
      diagramId: string;
      previousId: string;
      element: Element;
      position: Point;
      size?: DepictionSize;
      alignment?: TextAlignment;
      focal: boolean;
    })
  | {
      type: "renameElement";
      diagramId: string;
      target: { elementId: string } | { instanceId: string };
      name: string;
    }
  | { type: "placeExisting"; diagramId: string; elementId: string; position: Point }
  | { type: "removeDepiction"; diagramId: string; elementId: string }
  // Deployment instances (archie #17): an instance is a diagram-local placement
  // of a shared element with its own identity and replica count. Adding one
  // carries the element it refers to plus the initial count; editing changes
  // the count only (the reference is fixed at placement, feature :29); moving
  // repositions one instance without touching its siblings (:65); deleting
  // retires the instance and leaves the shared element intact (:77).
  | { type: "addInstance"; diagramId: string; instance: Instance }
  | { type: "editInstance"; diagramId: string; instance: Instance }
  | { type: "setInstanceFill"; diagramId: string; instanceId: string; fill: string | null }
  | (AttachedArrowLabelMoves & {
      type: "moveInstance";
      diagramId: string;
      instanceId: string;
      position: Point;
    })
  | { type: "deleteInstance"; diagramId: string; instanceId: string }
  | (AttachedArrowLabelMoves & {
      type: "moveElement";
      diagramId: string;
      elementId: string;
      position: Point;
      inheritedLabelMoves?: { diagramId: string; moves: AttachedArrowLabelMove[] };
    })
  | { type: "addVisualGroup"; diagramId: string; group: VisualGroup }
  | { type: "editVisualGroup"; diagramId: string; group: VisualGroup }
  | (AttachedArrowLabelMoves & {
      type: "moveVisualGroup";
      diagramId: string;
      groupId: string;
      delta: Point;
    })
  | { type: "removeVisualGroup"; diagramId: string; groupId: string }
  | { type: "addDiagramNote"; diagramId: string; note: DiagramNote }
  | { type: "deleteDiagramNote"; diagramId: string; noteId: string }
  | { type: "moveDiagramNote"; diagramId: string; noteId: string; position: Point }
  | { type: "editDiagramNote"; diagramId: string; noteId: string; text: string }
  | { type: "formatDiagramNote"; diagramId: string; noteId: string; format: DiagramNoteFormatPatch }
  | (AttachedArrowLabelMoves & {
      type: "layoutSelection";
      diagramId: string;
      elements: string[];
      layout: SelectionLayout;
    })
  | { type: "moveSequenceParticipant"; diagramId: string; elementId: string; before: string | null }
  | { type: "relocateComponent"; diagramId: string; componentId: string; targetContainerId: string }
  | { type: "addArrow"; diagramId: string; arrow: Relationship }
  | { type: "editArrow"; diagramId: string; arrow: Relationship; layout?: ArrowLayoutPatch }
  // Deleting one summary arrow (archie #12, feature :36): the arrow leaves the model
  // and every diagram's relationship list; its children keep their endpoints and keep
  // any grouping of their own below them — only the parent pointer is cleared.
  | { type: "deleteArrow"; diagramId: string; arrowId: string }
  | { type: "expandElement"; diagramId: string; elementId: string }
  // Named landscapes (archie #13): the author chooses the scope, participants
  // and layout of each landscape. A landscape is an unscoped diagram of kind
  // "landscape"; its participants are placed on it with the ordinary
  // placeExisting intent, so creation carries only the title. Renaming and
  // deletion apply to landscape diagrams only — the context and the scoped
  // hierarchy views are model-owned and keep their derived titles.
  | { type: "addLandscape"; title: string }
  // Dynamic diagrams (archie #14, ADR 0010): creation fixes the drawing style —
  // numbered arrows for now; sequence arrives with #15. Steps are diagram-local:
  // add/edit/move/delete never touch the global relationship list.
  | { type: "addDynamic"; title: string; style: "numbered" | "sequence" }
  // Deployment diagrams (archie #16): an environment's drawing of its nodes
  // and placements. Like a landscape it is unscoped and author-titled — the
  // environment name IS the diagram title — so creation carries only the
  // title. A node hosts its own child deployment view, so nesting reuses the
  // scoped-view machinery (hostDiagramKind.node = "deployment").
  | { type: "addDeployment"; title: string }
  | { type: "addSequenceItem" | "editSequenceItem"; diagramId: string; item: SequenceItem }
  | { type: "deleteSequenceItem"; diagramId: string; itemId: string }
  | { type: "setSequenceFrame"; diagramId: string; visible: boolean }
  | { type: "addStep"; diagramId: string; step: Step }
  | { type: "editStep"; diagramId: string; step: Step }
  // Reorder one step within the diagram's interaction order. `before` names the
  // step it lands ahead of; null appends to the end. Participants never move.
  | { type: "moveStep"; diagramId: string; stepId: string; before: string | null }
  | { type: "deleteStep"; diagramId: string; stepId: string }
  | { type: "renameDiagram"; diagramId: string; title: string }
  | { type: "deleteDiagram"; diagramId: string };
