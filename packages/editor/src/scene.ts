import { linePath, pathPoints, type ArrowPath } from "./arrow-path";
import { resolveArrowPath } from "./resolve-arrow-path";
import { layoutDiagramNote } from "./diagram-note";
import { coordinateLimit } from "@archie/model/schema";
import { cardGeometry } from "./card-geometry";
import { elementCaption } from "./diagram-presentation";
import { parentContext } from "./parent-context";
import {
  defaultDepictionWidth,
  depictionMetrics,
  type DepictionBaselines,
  drawingFontScale,
  wrap,
} from "@archie/model/depiction-geometry";
import {
  deploymentRepresentatives,
  modelDrawingPresentation,
  ownedChildDiagramId,
  placementHomeId,
  projectArrowLayout,
} from "@archie/model/context";
import type {
  ArrowLayout,
  ArrowLayoutPatch,
  DepictionAppearance,
  DepictionSize,
  Diagram,
  Element,
  Model,
  Point,
  Relationship,
  Step,
  SequenceItem,
  TextAlignment,
} from "@archie/model/context";
export const cardWidth = defaultDepictionWidth;
export const dynamicParticipantPitch = cardWidth + 48;
export { cardGeometry } from "./card-geometry";
// Default geometry for an empty scoped view's boundary (R5 D6): a scoped
// diagram with no owned parts yet still renders a labelled boundary, centred
// on the scope element's parent-view position, so the expansion visually
// replaces the card in place.
export const emptyBoundary = { width: 560, height: 340 } as const;
export { wrap };
export type Card = Point & {
  item: Element;
  name: string[];
  description: string[];
  role: string;
  baselines: DepictionBaselines;
  width: number;
  height: number;
  kind: Element["kind"];
  shape: NonNullable<Element["shape"]>;
  technology: string[];
  fill?: string;
  border?: DepictionAppearance["border"];
  icon?: DepictionAppearance["icon"];
  alignment?: TextAlignment;
  childDiagramId: string | null;
  /** True when the card's element kind owns a child diagram (system, container
   * or component), so a double-click drills into it — or, for a legacy element
   * whose view was removed (childDiagramId null), creates it on the spot. The
   * model re-validates the intent on apply. */
  expandable: boolean;
  /** True for a read-only parent-context ghost (R5 D5): a card from the
   * diagram one level up, shown for context outside the scope boundary. Ghosts
   * are inert — not selectable, movable or connectable — and carry no badge. */
  ghost: boolean;
  fixedSize?: boolean;
};
/** One placed instance of a shared element on a deployment diagram (archie
 * #17): the card's identity is the INSTANCE, not the element — several
 * instances of one element coexist on one view, each with its own id and
 * replica count. The render mirrors the shared element's card; the count
 * badge distinguishes a multi-replica placement (feature :52/:57). */
export type InstanceCard = Point & {
  fill?: string;
  alignment?: TextAlignment;
  /** The diagram-local instance this card renders. */
  instance: NonNullable<Diagram["instances"]>[number];
  /** The shared element the instance refers to. */
  item: Element;
  name: string[];
  description: string[];
  role: string;
  baselines: DepictionBaselines;
  width: number;
  height: number;
  kind: Element["kind"];
  shape: NonNullable<Element["shape"]>;
  technology: string[];
};
/** One rendered interaction step of a dynamic diagram (archie #14): the same
 * edge shape as a structural arrow plus its authored order — the number shown
 * on the arrow is its position in the diagram's steps array, never stored. */
export type StepEdge = {
  step: NonNullable<Diagram["steps"]>[number];
  number: number;
  points: Point[];
  path: ArrowPath;
  centre: Point;
  label: string[];
  labelWidth: number;
  labelHeight: number;
  description: string;
};
/** One rendered lifeline of a sequence-style dynamic diagram (archie #15): the
 * participant's card plus the dashed vertical stem that carries its messages. */
export type Lifeline = {
  card: Card;
  /** The x the dashed stem runs down, and its top/bottom ends in world coords. */
  x: number;
  top: number;
  bottom: number;
};
function roleFor(item: Element, model: Model): string {
  switch (item.kind) {
    case "person":
      return "Person";
    case "container":
      switch (item.shape ?? "box") {
        case "cylinder":
          return "Database";
        case "browser":
          return "Single-page application";
        case "shell":
          return "Server application";
        case "folder":
          return "Static files";
        case "bucket":
          return "Object store";
        default:
          return "Container";
      }
    case "component":
      return "Component";
    // Deployment kinds (archie #16): the card's kind label identifies the node.
    case "node":
      return "Deployment node";
    case "infrastructure":
      return "Infrastructure node";
    // Code constructs (archie #10): the card's kind label identifies the
    // construct; its detail (signature, attributes, columns) rides the
    // description lines below.
    case "class":
      return "Class";
    case "interface":
      return "Interface";
    case "function":
      return "Function";
    case "type":
      return "Type";
    case "table":
      return "Table";
    default:
      // The C4 system context naming (c4model.com): the software system in
      // scope is a "System"; the others are "External System".
      return item.id === model.focalSystem ? "System" : "External System";
  }
}
type EdgeAnchor = Card | InstanceCard;

// Sequence diagrams read left to right across a single participant row.
// Authored X establishes the order; close or matching columns are projected
// apart without editing the model's placements.
function alignSequenceCards(cards: Card[]) {
  let nextX = -Infinity;
  for (const card of [...cards].sort((a, b) => a.x - b.x)) {
    card.x = Math.max(card.x, nextX);
    card.y = 60 + card.height / 2;
    nextX = card.x + dynamicParticipantPitch;
  }
}
export function buildScene(
  model: Model,
  drawing: Diagram,
  ghostPreview?: { id: string; position: Point },
  followLabels?: ReadonlyMap<string, Point>,
) {
  const defs = new Map(model.elements.map((e) => [e.id, e]));
  const inked = modelDrawingPresentation(model).style === "hand-drawn";
  const fontScale = drawingFontScale(model);
  const measureLabel = (label: string[]) => {
    const widths = label.map((line) =>
      Array.from(line).reduce((width, c) => width + (c.codePointAt(0)! > 255 ? 16 : 8), 0),
    );
    return {
      labelWidth: label.length
        ? Math.max(56, Math.min(230, Math.max(...widths) * fontScale + 14))
        : 0,
      labelHeight: label.length ? label.length * 18 * fontScale + 6 : 0,
    };
  };
  const labelColumns = Math.floor(23 / fontScale);
  const sequence = drawing.kind === "dynamic" && drawing.style === "sequence";
  const expandableKinds = new Set<Element["kind"]>(["system", "container", "component", "node"]);
  // One card factory shared by the drawing's own placements and the read-only
  // parent-context ghosts (R5 D5), so a ghost renders exactly like the card it
  // mirrors — minus interactivity, which the ghost flag switches off.
  const cardFor = (
    item: Element,
    x: number,
    y: number,
    ghost: boolean,
    appearance: DepictionAppearance & { alignment?: TextAlignment },
    size?: DepictionSize,
  ): Card => {
    const { width, height, name, description, technology, baselines, fixed } = depictionMetrics(
      item,
      drawing.kind,
      size,
      fontScale,
    );
    return {
      x,
      y,
      item,
      name,
      description,
      role: roleFor(item, model),
      baselines,
      width,
      ...(fixed ? { fixedSize: true } : {}),
      height,
      kind: item.kind,
      shape: item.shape ?? "box",
      technology,
      ...(appearance.fill ? { fill: appearance.fill } : {}),
      ...(appearance.border ? { border: appearance.border } : {}),
      ...(appearance.icon ? { icon: appearance.icon } : {}),
      ...(appearance.alignment ? { alignment: appearance.alignment } : {}),
      childDiagramId: ghost ? null : ownedChildDiagramId(model, item.id),
      expandable:
        expandableKinds.has(item.kind) &&
        (drawing.kind !== "dynamic" ||
          item.kind !== "system" ||
          model.diagrams.some(
            (view) => view.kind === "context" && view.placements.some((p) => p.element === item.id),
          )),
      ghost,
    };
  };
  const cards = drawing.placements.map((p) =>
    cardFor(
      defs.get(p.element)!,
      p.x,
      p.y,
      false,
      p,
      drawing.kind === "dynamic" ? undefined : p.size,
    ),
  );
  if (sequence) alignSequenceCards(cards);
  // Deployment instances (archie #17): each instance is its own card — the
  // shared element's geometry, but keyed by the instance so several replicas
  // of one element coexist and move independently.
  const instanceCards: InstanceCard[] = (drawing.instances ?? []).flatMap((inst) => {
    const item = defs.get(inst.element);
    if (!item) return [];
    const { name, description, technology, width, height, baselines } = depictionMetrics(
      item,
      drawing.kind,
      undefined,
      fontScale,
    );
    return [
      {
        instance: inst,
        x: inst.x,
        y: inst.y,
        item,
        name,
        description,
        role: roleFor(item, model),
        baselines,
        width,
        height,
        kind: item.kind,
        shape: item.shape ?? "box",
        technology,
        ...(inst.fill ? { fill: inst.fill } : {}),
        ...(inst.alignment ? { alignment: inst.alignment } : {}),
      },
    ];
  });
  const arrows = new Map(model.relationships.map((arrow) => [arrow.id, arrow]));
  const {
    parent: parentDiagram,
    scopeElement,
    scopePlacement,
    ghostPlacements,
  } = parentContext(model, drawing, arrows);
  const scoped = Boolean(scopeElement);
  const ghosts = ghostPlacements.map((placement) => {
    const position = ghostPreview?.id === placement.element ? ghostPreview.position : placement;
    return cardFor(
      defs.get(placement.element)!,
      position.x,
      position.y,
      true,
      placement,
      placement.size,
    );
  });
  const byId = new Map(cards.map((c) => [c.item.id, c]));
  // Resolve edge geometry after the scoped boundary and ghost displacement;
  // visible child arrows use the same anchor positions as the painted shapes.
  const localAnchors = [...cards, ...instanceCards];
  const cardRoof = Math.min(0, ...localAnchors.map((c) => c.y - c.height / 2)) - 32;
  const relationshipLabel = (arrow: Relationship, columns: number) => {
    // Technology gets brackets only in the drawing; Properties and the model
    // keep the authored value. Preserve brackets if the author already supplied them.
    const protocol = arrow.protocol?.trim();
    const technology =
      protocol?.startsWith("[") && protocol.endsWith("]") ? protocol : protocol && `[${protocol}]`;
    return [
      ...(arrow.label ? wrap(arrow.label, columns) : []),
      ...(technology ? wrap(technology, columns) : []),
    ];
  };
  const edgeGeom = (
    arrow: Relationship,
    a: EdgeAnchor,
    b: EdgeAnchor,
    detour: boolean,
    lane?: number,
    layout?: ArrowLayout,
  ) => {
    const label = relationshipLabel(arrow, labelColumns);
    const { labelWidth, labelHeight } = measureLabel(label);
    const route = resolveArrowPath({
      from: a,
      to: b,
      layout,
      obstacles: localAnchors,
      labelSize: { width: labelWidth, height: labelHeight },
      roof: cardRoof,
      lane,
      avoidObstacles: detour,
      self: arrow.source === arrow.target,
      inked,
    });
    const points = pathPoints(route.path);
    const { labelOrigin } = route;
    const savedLabel = layout?.label;
    const follow = followLabels?.get(arrow.id);
    const clamp = (value: number) => Math.max(-coordinateLimit, Math.min(coordinateLimit, value));
    const centre =
      savedLabel && follow
        ? {
            x: clamp(savedLabel.x + (labelOrigin.x - follow.x)),
            y: clamp(savedLabel.y + (labelOrigin.y - follow.y)),
          }
        : (savedLabel ?? labelOrigin);
    return {
      arrow,
      points,
      start: points[0],
      end: points.at(-1)!,
      startCard: a,
      endCard: b,
      ...route,
      centre,
      authoredLabel: !!layout?.label,
      label,
      labelWidth,
      labelHeight,
      description: describeArrow(arrow, a.item, b.item),
    };
  };
  // The scope boundary groups the scoped element's owned parts (containers,
  // or components inside a component diagram). Other appearances are
  // references, independent of their shape kind. An empty scoped
  // view renders a labelled default-geometry boundary centred on the scope
  // element's parent-view position instead (R5 D6), so the expansion visually
  // replaces the card in place.
  type Box = { left: number; top: number; width: number; height: number };
  const fit = (boxes: Box[]): Box => ({
    left: Math.min(...boxes.map((b) => b.left)) - 40,
    top: Math.min(...boxes.map((b) => b.top)) - 40,
    width:
      Math.max(...boxes.map((b) => b.left + b.width)) - Math.min(...boxes.map((b) => b.left)) + 80,
    height:
      Math.max(...boxes.map((b) => b.top + b.height)) - Math.min(...boxes.map((b) => b.top)) + 80,
  });
  // Both the placed cards and the deployment instance cards (archie #17) carry
  // the same geometry fields, so one box helper serves both.
  const box = (c: Card | InstanceCard): Box => ({
    left: c.x - c.width / 2,
    top: c.y - c.height / 2,
    width: c.width,
    height: c.height,
  });
  const rectsOverlap = (a: Box, b: Box): boolean =>
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height;
  const notes = (drawing.notes ?? []).map((note) => layoutDiagramNote(note, fontScale));
  const architecturalScope =
    drawing.kind === "container" || drawing.kind === "component" || drawing.kind === "code";
  const isBounded = (card: Card | InstanceCard) =>
    architecturalScope
      ? placementHomeId(model, card.item.id, card.kind) === drawing.id
      : card.kind === "container" || card.kind === "component" || card.kind === "node";
  const depictions = [...cards, ...instanceCards];
  const content = depictions.filter(isBounded).map(box);
  if (drawing.kind === "code") content.push(...notes.map((note) => note.bounds));
  const outOfScope = depictions.filter((card) => !isBounded(card));
  let boundary: Box | null = null;
  if (scoped) {
    // The empty boundary's footprint is a floor, not a hard anchor (archie #8
    // bug fix): once a scoped view has owned parts, its boundary keeps the
    // empty box's anchor and grows to fit its content instead of collapsing to
    // a tight box — so adding the first shape never visually shrinks the
    // boundary (R5 D6).
    const emptyBox: Box = scopePlacement
      ? {
          left: scopePlacement.x - emptyBoundary.width / 2,
          top: scopePlacement.y - emptyBoundary.height / 2,
          width: emptyBoundary.width,
          height: emptyBoundary.height,
        }
      : { left: 0, top: 0, width: emptyBoundary.width, height: emptyBoundary.height };
    if (!content.length) {
      boundary = emptyBox;
    } else {
      const anchored = fit([...content, emptyBox]);
      // The anchor yields when it would drag the boundary over a person or
      // external system: those stay outside it (ticket #54), so the boundary
      // falls back to the tight fit around the owned parts instead.
      boundary = outOfScope.some((c) => rectsOverlap(anchored, box(c))) ? fit(content) : anchored;
    }
  }
  // Both linked ghosts and interactive references remain outside the owning
  // scope. Keep authored coordinates untouched so a reference can still be
  // saved, moved or removed independently of its home depiction.
  const clearance = 24;
  if (boundary) {
    for (const reference of [...ghosts, ...(architecturalScope ? outOfScope : [])]) {
      if (reference.item.id === ghostPreview?.id || !rectsOverlap(box(reference), boundary))
        continue;
      // The smallest push that clears the boundary, with horizontal tie-break.
      const { left, top, width, height } = box(reference);
      const pushLeft = left + width - (boundary.left - clearance),
        pushRight = boundary.left + boundary.width + clearance - left,
        pushUp = top + height - (boundary.top - clearance),
        pushDown = boundary.top + boundary.height + clearance - top;
      if (Math.min(pushLeft, pushRight) <= Math.min(pushUp, pushDown))
        reference.x += pushLeft <= pushRight ? -pushLeft : pushRight;
      else reference.y += pushUp <= pushDown ? -pushUp : pushDown;
    }
  }
  // Edge anchors (archie #12): placed cards, the ghosts at their displaced
  // positions, and — on a scoped view — the scope element itself, which owns the
  // boundary and carries no card of its own here. Edges resolve after the ghost
  // displacement so a traced summary arrow and a cross-boundary child both draw
  // against the rendered context (features structural-relationships :3/:17,
  // c4-hierarchy :70/:98).
  const ghostById = new Map(ghosts.map((g) => [g.item.id, g]));
  const scopeAnchor: Card | null =
    scoped && scopePlacement && scopeElement
      ? cardFor(
          scopeElement,
          scopePlacement.x,
          scopePlacement.y,
          false,
          scopePlacement,
          scopePlacement.size,
        )
      : null;
  const representatives =
    drawing.kind === "deployment" ? deploymentRepresentatives(drawing) : undefined;
  const instancesById = new Map(instanceCards.map((card) => [card.instance.id, card]));
  function localAnchor(id: string) {
    if (!representatives) return byId.get(id);
    const representative = representatives.get(id);
    if (representative?.kind === "instance") return instancesById.get(representative.instanceId);
    if (representative?.kind === "placement") return byId.get(representative.elementId);
    return undefined;
  }
  const anchorFor = (id: string): EdgeAnchor | null =>
    localAnchor(id) ?? ghostById.get(id) ?? (id === scopeElement?.id ? scopeAnchor : null);
  const arrowAnchors = new Map<string, EdgeAnchor>();
  for (const card of [...localAnchors, ...ghosts]) {
    const id = card.item.id;
    if (arrowAnchors.has(id)) continue;
    const anchor = localAnchor(id) ?? ghostById.get(id);
    if (anchor) arrowAnchors.set(id, anchor);
  }
  const layouts = new Map(drawing.arrowLayouts?.map((layout) => [layout.arrow, layout]));
  const candidates = drawing.relationships.flatMap((id) => {
    const arrow = arrows.get(id);
    if (!arrow) return [];
    const a = anchorFor(arrow.source),
      b = anchorFor(arrow.target);
    if (!a || !b) return [];
    const layout = drawing.kind === "dynamic" ? undefined : layouts.get(id);
    return [{ a, b, layout, edge: edgeGeom(arrow, a, b, true, undefined, layout) }];
  });
  const labelBox = ({ centre, labelWidth, labelHeight }: ReturnType<typeof edgeGeom>): Box => ({
    left: centre.x - labelWidth / 2 - 5,
    top: centre.y - labelHeight / 2 - 4,
    width: labelWidth + 10,
    height: labelHeight + 8,
  });
  const isAutomatic = (edge: ReturnType<typeof edgeGeom>) =>
    !edge.authoredLabel && !edge.authoredRoute;
  // An explicitly straight connector can still have an automatic label.
  // Reserve authored label positions and other custom routes as-is.
  const movesStraightLabel = (edge: ReturnType<typeof edgeGeom>, layout?: ArrowLayout) =>
    !edge.authoredLabel && layout?.route === "straight";
  const reserved = candidates
    .filter(
      ({ edge, layout }) =>
        edge.label.length && !isAutomatic(edge) && !movesStraightLabel(edge, layout),
    )
    .map(({ edge }) => labelBox(edge));
  const occupiedCards = [...localAnchors, ...ghosts].map(box);
  const clearLabel = (candidate: ReturnType<typeof edgeGeom>) => {
    const label = labelBox(candidate);
    return (
      !occupiedCards.some((card) => rectsOverlap(label, card)) &&
      !reserved.some((other) => rectsOverlap(label, other))
    );
  };
  // Search in both directions along the straight shaft before trying a
  // nearby label lane. The connector and the authored geometry never move.
  function placeStraightLabel(
    edge: ReturnType<typeof edgeGeom>,
    clears: (candidate: ReturnType<typeof edgeGeom>) => boolean,
  ) {
    const { start, end } = edge;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const offsets = [0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36];
    function tryLane(labelled: typeof edge, lane: number) {
      const { labelHeight } = labelled;
      for (const shift of offsets) {
        const candidate = {
          ...labelled,
          centre: {
            x: midpoint.x + dx * shift,
            y: midpoint.y + dy * shift - labelHeight / 2 - 5 + lane * (labelHeight + 10),
          },
        };
        if (clears(candidate)) return candidate;
      }
    }
    const normal = tryLane(edge, 0);
    if (normal) return normal;
    // A narrow space between cards can still fit a wrapped label close to its
    // connector. Use the same measurement as all other relationship labels.
    const compact = relationshipLabel(edge.arrow, Math.max(8, Math.floor(labelColumns * 0.72)));
    const wrapped = tryLane({ ...edge, label: compact, ...measureLabel(compact) }, 0);
    if (wrapped) return wrapped;
    for (const lane of [-1, 1, -2, 2, -3, 3, -4, 4]) {
      const clear = tryLane(edge, lane);
      if (clear) return clear;
    }
    return edge;
  }
  const edges = candidates.map(({ a, b, edge, layout }) => {
    if (!edge.label.length) return edge;
    if (movesStraightLabel(edge, layout)) {
      const resolved = clearLabel(edge) ? edge : placeStraightLabel(edge, clearLabel);
      reserved.push(labelBox(resolved));
      return resolved;
    }
    if (!isAutomatic(edge)) return edge;
    let resolved = edge;
    if (!clearLabel(edge)) {
      // Try a bounded number of lanes around these endpoints. A global roof
      // makes independent rows collide and creates unnecessarily long routes.
      const roof = Math.min(a.y - a.height / 2, b.y - b.height / 2);
      const floor = Math.max(a.y + a.height / 2, b.y + b.height / 2);
      const pitch = edge.labelHeight + 12;
      for (let offset = 0; offset < 8; offset++) {
        const detour = 24 + offset * pitch;
        const lane = offset % 2 ? floor + detour + edge.labelHeight : roof - detour;
        const candidate = edgeGeom(edge.arrow, a, b, true, lane, layout);
        if (clearLabel(candidate)) {
          resolved = candidate;
          break;
        }
      }
    }
    reserved.push(labelBox(resolved));
    return resolved;
  });
  // The inherited-arrow index (archie #59, ADR 0016): on a scoped view, the
  // model arrows that touch the scope element but are not placed on it — the
  // parent summaries this boundary inherits. They render with NO trace at all:
  // the drill-down shows only the parent shapes, and the author recreates the
  // connections to child shapes through mouse gestures. The index stays so a
  // committed child can name its parent without re-deriving it.
  const subduedEdges = scoped
    ? model.relationships.flatMap((arrow) => {
        if (drawing.relationships.includes(arrow.id)) return [];
        if (arrow.source !== scopeElement?.id && arrow.target !== scopeElement?.id) return [];
        const a = anchorFor(arrow.source),
          b = anchorFor(arrow.target);
        if (!a || !b) return [];
        return [edgeGeom(arrow, a, b, false)];
      })
    : [];
  // Numbered interaction steps (archie #14, ADR 0010): the dynamic diagram's own
  // ordered steps, drawn between its placed participants. The number is the step's
  // position in the array — reordering changes the numbers, never the placements.
  // In sequence style (archie #15) the same steps render as horizontal messages
  // between lifelines: each message sits at a vertical slot below the participant
  // heads, ordered by its position in the steps array.
  // Sequence message slots (archie #15): every message sits on its own horizontal
  // band below the participant cards, ordered by its position in the steps array.
  const sequenceHeadroom = cards.length ? Math.max(...cards.map((c) => c.y + c.height / 2)) : 0;
  const frameXParts = [
    ...cards.map(box),
    ...(drawing.sequenceItems ?? [])
      .filter((item) => item.kind !== "gate" && !item.participant)
      .map((item) => ({ left: item.x, width: item.width ?? 220 })),
  ];
  const frameLeft =
    Math.min(
      0,
      ...frameXParts.map((item) => item.left),
      ...(drawing.steps ?? [])
        .filter((step) => step.messageKind === "found" && !step.gateId)
        .map((step) => (byId.get(step.from)?.x ?? 0) - 110),
    ) - 28;
  const frameRight =
    Math.max(
      240,
      ...frameXParts.map((item) => item.left + item.width),
      ...(drawing.steps ?? [])
        .filter((step) => step.messageKind === "lost" && !step.gateId)
        .map((step) => (byId.get(step.to)?.x ?? 0) + 110),
    ) + 28;
  const gatePoint = (item: SequenceItem) => ({
    x: drawing.sequenceFrame
      ? item.x < (frameLeft + frameRight) / 2
        ? frameLeft
        : frameRight
      : item.x,
    y: item.y,
  });
  let sequenceY = sequenceHeadroom + 56;
  let sequenceLabelFloor = sequenceHeadroom + 14;
  // Labels for horizontal messages sit above the stroke; taller captions
  // get extra vertical room rather than colliding with the previous message.
  const sequenceGeom = (a: Card, b: Card, step: Step) => {
    const text = [step.guard && `[${step.guard}]`, step.label].filter(Boolean).join(" ");
    const label = text ? wrap(text, labelColumns) : [];
    const loop = a === b && step.messageKind !== "found" && step.messageKind !== "lost";
    const { labelWidth, labelHeight } = measureLabel(label);
    const labelClearance = loop ? Math.max(0, labelHeight / 2 - 14) : labelHeight + 7;
    const y = Math.max(sequenceY, sequenceLabelFloor + labelClearance);
    sequenceY = y + 72 * Math.max(fontScale, 1);
    sequenceLabelFloor = Math.max(y + (loop ? 28 : 0), y + 14 + (loop ? labelHeight / 2 : 0)) + 10;
    const gate = drawing.sequenceItems?.find((item) => item.id === step.gateId);
    const start =
      step.messageKind === "found" && gate
        ? gatePoint(gate)
        : {
            x: a.x - (step.messageKind === "found" ? 110 : 0),
            y,
          };
    const end =
      step.messageKind === "lost" && gate
        ? gatePoint(gate)
        : {
            x: b.x + (step.messageKind === "lost" ? 110 : 0),
            y,
          };
    const points = loop
      ? [
          { x: a.x, y },
          { x: a.x + 48, y },
          { x: a.x + 48, y: y + 28 },
          { x: a.x, y: y + 28 },
        ]
      : gate
        ? step.messageKind === "found"
          ? [start, { x: start.x, y }, end]
          : [start, { x: end.x, y }, end]
        : [start, end];
    const centre = loop
      ? { x: a.x + 48 + labelWidth / 2 + 12, y: y + 14 }
      : { x: (start.x + end.x) / 2, y: y - labelHeight / 2 - 7 };
    return {
      points,
      path: linePath(points),
      centre,
      label,
      labelWidth,
      labelHeight,
    };
  };
  const steps = drawing.steps ?? [];
  const pair = (step: Step) => JSON.stringify([step.from, step.to].sort());
  const pairCounts = new Map<string, number>();
  for (const step of steps) {
    const key = pair(step);
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }
  // Opposing or repeated interactions would otherwise share a line and
  // obscure each other's label and step badge. Give them separate lanes.
  let laneRoof = cardRoof;
  const creation = new Map<string, number>();
  const stepEdges: StepEdge[] = steps.flatMap((step, index) => {
    const a = byId.get(step.from),
      b = byId.get(step.to);
    if (!a || !b) return [];
    const lane = !sequence && (pairCounts.get(pair(step)) ?? 0) > 1 ? laneRoof : undefined;
    const geom = sequence
      ? sequenceGeom(a, b, step)
      : edgeGeom(
          { id: step.id, source: step.from, target: step.to, label: step.label },
          a,
          b,
          true,
          lane,
        );
    if (sequence && step.messageKind === "create" && a !== b) {
      creation.set(b.item.id, geom.points.at(-1)!.y);
      const end = geom.points.at(-1)!;
      end.x += (Math.sign(a.x - b.x) * b.width) / 2;
      geom.path = linePath(geom.points);
    }
    if (lane !== undefined) laneRoof -= Math.max(26, geom.labelHeight) + 18;
    return [
      {
        step,
        number: index + 1,
        points: geom.points,
        path: geom.path,
        centre: geom.centre,
        label: geom.label,
        labelWidth: geom.labelWidth,
        labelHeight: geom.labelHeight,
        description: describeArrow(
          { id: step.id, source: step.from, target: step.to, label: step.label },
          a.item,
          b.item,
        ),
      },
    ];
  });
  for (const card of cards) {
    const y = creation.get(card.item.id);
    if (y !== undefined) card.y = y;
  }
  // Sequence lifelines (archie #15): one dashed stem per placed participant of
  // a sequence-style dynamic diagram, running from under the card down past the
  // last message slot. Render-only: the model keeps plain placements.
  const lifelineBottom = Math.max(0, ...stepEdges.flatMap((e) => e.points.map((p) => p.y))) + 72;
  const lifelines: Lifeline[] = sequence
    ? cards.map((c) => {
        const top = c.y + c.height / 2;
        const termination = drawing.sequenceItems?.find(
          (item) => item.kind === "termination" && item.participant === c.item.id,
        );
        const anchored = termination?.startStep
          ? stepEdges.find((edge) => edge.step.id === termination.startStep)?.points[0]?.y
          : undefined;
        const destroyed = stepEdges
          .find((edge) => edge.step.messageKind === "destroy" && edge.step.to === c.item.id)
          ?.points.at(-1)?.y;
        return {
          card: c,
          x: c.x,
          top,
          bottom: Math.max(
            top,
            Math.min(
              anchored ?? termination?.y ?? Infinity,
              destroyed ?? Infinity,
              Math.max(lifelineBottom, top + 120),
            ),
          ),
        };
      })
    : [];
  // Sequence frames (archie #15): each lifeline contributes a thin frame box so
  // the auto-fit maths below covers the stems' full extent without special cases.
  const sequenceFrames = sequence
    ? lifelines.map((l) => ({ left: l.x - 8, top: l.top, width: 16, height: l.bottom - l.top }))
    : [];
  const sequenceItems = sequence
    ? (drawing.sequenceItems ?? []).map((item) => {
        const participant = item.participant ? byId.get(item.participant) : undefined;
        const start = stepEdges.find((edge) => edge.step.id === item.startStep)?.points[0]?.y;
        const end = stepEdges.find((edge) => edge.step.id === item.endStep)?.points.at(-1)?.y;
        const thin =
          item.kind === "activation" || item.kind === "termination" || item.kind === "gate";
        const width = item.width ?? (thin ? 14 : 220);
        const height =
          start !== undefined && end !== undefined
            ? Math.max(14, end - start)
            : (item.height ?? (item.kind === "termination" || item.kind === "gate" ? 14 : 70));
        const title = item.reference
          ? model.diagrams.find((d) => d.id === item.reference)?.title
          : undefined;
        return {
          item: item as SequenceItem,
          title,
          bounds: {
            left:
              item.kind === "gate"
                ? gatePoint(item).x - width / 2
                : participant
                  ? participant.x - width / 2
                  : item.x,
            top:
              item.kind === "gate"
                ? item.y - height / 2
                : item.kind === "termination" && participant
                  ? (lifelines.find((line) => line.card === participant)?.bottom ?? item.y)
                  : (start ?? item.y),
            width,
            height,
          },
        };
      })
    : [];
  const frameParts = [
    ...cards.map(box),
    ...sequenceFrames,
    ...sequenceItems.map(({ bounds }) => bounds),
    ...stepEdges.flatMap(({ points }) =>
      points.map(({ x, y }) => ({ left: x, top: y, width: 0, height: 0 })),
    ),
  ];
  const sequenceFrame =
    sequence && drawing.sequenceFrame
      ? {
          left: frameLeft,
          top: Math.min(0, ...frameParts.map((box) => box.top)) - 54,
          width: frameRight - frameLeft,
          height:
            Math.max(140, ...frameParts.map((box) => box.top + box.height)) -
            Math.min(0, ...frameParts.map((box) => box.top)) +
            80,
        }
      : null;
  // Nest this drawing within its immediate parent scope. Hidden shapes and
  // ancestors' placements must not enlarge the visible frame.
  let parentBoundary: Box | null = null;
  let parentScopeLabel: string | null = null;
  if (parentDiagram?.scope && boundary) {
    parentScopeLabel = elementCaption(defs.get(parentDiagram.scope.element)!);
    const boundedGhosts = ghosts
      .filter(
        (card) => card.kind === "container" || card.kind === "component" || card.kind === "node",
      )
      .map(box);
    parentBoundary = fit([...boundedGhosts, boundary]);
  }

  // Ghosts render at their parent positions or their displaced clearances
  // (above); the model's authored placements are never touched (R5 D7).
  // The frame includes the ghosts, both boundaries and the edge labels so
  // auto-fit never crops the surrounding context (R5 D5). Instance cards join
  // the same frame maths (archie #17) so a placed replica is never cropped.
  const all = [...cards, ...instanceCards, ...ghosts];
  // Inherited arrows are indexed for authoring but never participate in fitting.
  const routedPoints = edges.filter((edge) => edge.authoredRoute).flatMap((edge) => edge.points);
  const stepFrames = stepEdges.map((e) => {
    const badge = sequence ? 0 : 27;
    const left = Math.min(e.centre.x - e.labelWidth / 2 - badge, ...e.points.map((p) => p.x));
    const right = Math.max(e.centre.x + e.labelWidth / 2, ...e.points.map((p) => p.x));
    const radius = Math.max(11, e.labelHeight / 2);
    const top = Math.min(e.centre.y - radius, ...e.points.map((p) => p.y));
    const bottom = Math.max(e.centre.y + radius, ...e.points.map((p) => p.y));
    return { left, top, width: right - left, height: bottom - top };
  });
  const groups = (drawing.visualGroups ?? []).flatMap((group) => {
    const members = group.members.flatMap((id) => {
      const card = byId.get(id);
      return card ? [box(card)] : [];
    });
    if (members.length < 2) return [];
    const left = Math.min(...members.map((member) => member.left)) - 16;
    const top = Math.min(...members.map((member) => member.top)) - 27;
    const right = Math.max(...members.map((member) => member.left + member.width)) + 16;
    const bottom = Math.max(...members.map((member) => member.top + member.height)) + 16;
    return [
      {
        group,
        bounds: { left, top, width: right - left, height: bottom - top },
        header: {
          left: left + 8,
          top: top - 13,
          width: Math.min(230, Math.max(82, group.label.length * 8 + 22)) * Math.max(1, fontScale),
          height: 25 * Math.max(1, fontScale),
        },
      },
    ];
  });
  for (let i = 0; i < groups.length; i++) {
    const header = groups[i].header;
    while (groups.slice(0, i).some((previous) => rectsOverlap(previous.header, header))) {
      header.top -= header.height + 5;
    }
  }
  const frames = [
    ...(boundary ? [boundary] : []),
    ...(parentBoundary ? [parentBoundary] : []),
    // Sequence lifelines widen the frame sideways so a stem never crops (archie #15).
    ...groups.flatMap((group) => [group.bounds, group.header]),
    ...notes.map((note) => note.bounds),
    ...sequenceFrames,
    ...sequenceItems.map(({ bounds }) => bounds),
    ...(sequenceFrame ? [sequenceFrame] : []),
    ...stepFrames,
  ];
  // The automatic legend follows the actual drawing, not the minimum canvas
  // size, camera, or previous viewport extent.
  const legendContent = [
    ...all.map(box),
    ...frames,
    ...edges.flatMap((edge) => [
      ...edge.points.map(({ x, y }) => ({ left: x, top: y, width: 0, height: 0 })),
      ...(edge.label.length
        ? [
            {
              left: edge.centre.x - edge.labelWidth / 2,
              top: edge.centre.y - edge.labelHeight / 2,
              width: edge.labelWidth,
              height: edge.labelHeight,
            },
          ]
        : []),
    ]),
  ];
  const contentBounds = legendContent.length
    ? {
        left: Math.min(...legendContent.map((item) => item.left)),
        top: Math.min(...legendContent.map((item) => item.top)),
        right: Math.max(...legendContent.map((item) => item.left + item.width)),
        bottom: Math.max(...legendContent.map((item) => item.top + item.height)),
      }
    : null;
  const left = Math.min(
    0,
    ...all.map((c) => c.x - c.width / 2 - 56),
    ...edges.map((e) => e.centre.x - e.labelWidth / 2 - 20),
    ...frames.map((f) => f.left - 40),
    ...routedPoints.map((point) => point.x - 24),
  );
  const top = Math.min(
    0,
    ...all.map((c) => c.y - c.height / 2 - 56),
    ...edges.map((e) => e.centre.y - e.labelHeight / 2 - 32),
    ...frames.map((f) => f.top - 40),
    ...routedPoints.map((point) => point.y - 24),
  );
  const width =
    Math.max(
      820,
      ...all.map((c) => c.x + c.width / 2 + 56),
      ...edges.map((e) => e.centre.x + e.labelWidth / 2 + 24),
      ...frames.map((f) => f.left + f.width + 40),
      ...routedPoints.map((point) => point.x + 24),
    ) - left;
  const height =
    Math.max(
      490,
      ...all.map((c) => c.y + c.height / 2 + 56),
      ...frames.map((f) => f.top + f.height + 40),
      ...routedPoints.map((point) => point.y + 24),
      ...edges
        .filter((edge) => edge.authoredLabel && edge.labelHeight > 0)
        .map((edge) => edge.centre.y + edge.labelHeight / 2 + 24),
    ) - top;
  return {
    cards,
    instanceCards,
    ghosts,
    arrowAnchors,
    groups,
    notes,
    edges,
    subduedEdges,
    stepEdges,
    lifelines,
    sequenceItems,
    sequenceFrame,
    left,
    top,
    width,
    height,
    boundary,
    parentBoundary,
    scopeLabel: scopeElement ? elementCaption(scopeElement) : null,
    parentScopeLabel,
    contentBounds,
    fontScale,
  };
}
/** Project the same route and label for pointer preview and the eventual one-command write. */
export function projectConnectorEdit(
  model: Model,
  drawing: Diagram,
  before: ReturnType<typeof buildScene>,
  arrowId: string,
  layout: Pick<ArrowLayoutPatch, "bends" | "curve" | "anchors">,
) {
  const edge = before.edges.find((candidate) => candidate.arrow.id === arrowId);
  const scene = buildScene(
    model,
    { ...drawing, arrowLayouts: projectArrowLayout(drawing, arrowId, layout) },
    undefined,
    edge?.authoredLabel ? new Map([[arrowId, edge.labelOrigin]]) : undefined,
  );
  const after = scene.edges.find((candidate) => candidate.arrow.id === arrowId);
  const label =
    edge?.authoredLabel &&
    after &&
    (edge.centre.x !== after.centre.x || edge.centre.y !== after.centre.y)
      ? after.centre
      : undefined;
  return { scene, layout: label ? { ...layout, label } : layout };
}

function describeArrow(a: Relationship, s: Element, t: Element) {
  const endpoints = elementCaption(s) + " to " + elementCaption(t);
  const base = a.label ? endpoints + ", " + a.label : endpoints;
  return a.protocol ? base + ", protocol " + a.protocol : base;
}
