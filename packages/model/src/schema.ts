import { z } from "zod";
import {
  depictionBorders,
  depictionIcons,
  drawingStyles,
  drawingFonts,
  drawingFontSizes,
  notationKeys,
  relationshipLineStyles,
  sequenceMessageKinds,
  sequenceItemKinds,
  sequenceOperators,
  suppliedThemes,
  textAlignments,
} from "./types";
import type { Diagram, Model } from "./types";
import { relationshipParentPlacements, requiredScopeKind, resolveDrawingScope } from "./hierarchy";

export const id = z
  .string()
  .min(1)
  .max(128)
  .refine(
    (v) => v === v.trim() && !/[\u0000-\u001f\u007f]/u.test(v),
    "Use a non-blank identifier without control characters.",
  );
export const draftName = z.string().trim().max(4096);
export const name = draftName.min(1);
export const coordinateLimit = 1_000_000;
export const point = z
  .object({
    x: z.number().finite().min(-coordinateLimit).max(coordinateLimit),
    y: z.number().finite().min(-coordinateLimit).max(coordinateLimit),
  })
  .strict();
export const depictionSizeLimits = {
  width: { min: 64, max: 2048 },
  height: { min: 48, max: 2048 },
};
export const depictionSize = z
  .object({
    width: z
      .number()
      .finite()
      .min(depictionSizeLimits.width.min)
      .max(depictionSizeLimits.width.max),
    height: z
      .number()
      .finite()
      .min(depictionSizeLimits.height.min)
      .max(depictionSizeLimits.height.max),
  })
  .strict();
export const visualGroup = z
  .object({
    id,
    label: z.string().trim().min(1).max(96),
    members: z.array(id).min(2),
  })
  .strict();
export const appearanceColour = z.string().regex(/^#[0-9a-f]{6}$/i, "Use a six-digit hex colour.");
export const textAlignment = z.enum(textAlignments);
const noteFormatFields = {
  alignment: textAlignment,
  fill: appearanceColour,
  icon: z.enum(depictionIcons),
};
export const noteFormatPatch = z
  .object({
    alignment: noteFormatFields.alignment.nullish(),
    fill: noteFormatFields.fill.nullish(),
    icon: noteFormatFields.icon.nullish(),
  })
  .strict();
export const diagramNote = point
  .extend({
    id,
    text: z.string().trim().min(1).max(1024),
    ...z.object(noteFormatFields).partial().shape,
  })
  .strict();
export const suppliedTheme = z.enum(suppliedThemes);
const appearance = {
  fill: appearanceColour,
  border: z.enum(depictionBorders),
  icon: z.enum(depictionIcons),
};
export const appearancePatch = z
  .object({
    fill: appearance.fill.nullish(),
    border: appearance.border.nullish(),
    icon: appearance.icon.nullish(),
  })
  .strict();
export const relationshipLineStyle = z.enum(relationshipLineStyles);
export const diagramScopeText = z.string().trim().max(320);
const diagramKeyText = z.string().trim().min(1).max(240);
export const diagramKeyContent = z
  .object({
    explanations: z.record(
      z.union([z.enum(notationKeys), z.string().regex(/^fill-[0-9a-f]{6}$/)]),
      diagramKeyText,
    ),
    notes: z.array(diagramKeyText).max(24),
  })
  .strict();
const arrowRoute = z.enum(["straight", "angled", "curved"]);
const arrowAnchor = z
  .object({ side: z.enum(["top", "right", "bottom", "left"]), offset: z.number().min(0).max(1) })
  .strict();
const arrowBend = point.extend({ free: z.literal(true) });
const arrowLayout = z
  .object({
    arrow: id,
    route: arrowRoute.optional(),
    elbowBase: z.enum(["straight", "curved"]).optional(),
    label: point.optional(),
    curve: point.optional(),
    bends: z
      .object({ first: arrowBend.optional(), second: arrowBend.optional() })
      .strict()
      .optional(),
    anchors: z
      .object({ start: arrowAnchor.optional(), end: arrowAnchor.optional() })
      .strict()
      .optional(),
    colour: appearanceColour.optional(),
    lineStyle: relationshipLineStyle.optional(),
  })
  .strict()
  .refine(
    (layout) =>
      layout.route !== undefined ||
      layout.label !== undefined ||
      layout.curve !== undefined ||
      layout.bends?.first !== undefined ||
      layout.bends?.second !== undefined ||
      layout.anchors?.start !== undefined ||
      layout.anchors?.end !== undefined ||
      layout.colour !== undefined ||
      layout.lineStyle !== undefined,
    "Arrow layout needs a route, label position, bend, anchor, colour, or line style.",
  )
  .refine(
    (layout) => !layout.elbowBase || layout.route === "angled",
    "Elbow base requires an angled route.",
  );
export const arrowLayoutPatch = z
  .object({
    route: arrowRoute.nullable().optional(),
    label: point.nullable().optional(),
    curve: point.nullable().optional(),
    bends: z
      .object({ first: arrowBend.nullable().optional(), second: arrowBend.nullable().optional() })
      .strict()
      .nullable()
      .optional(),
    anchors: z
      .object({ start: arrowAnchor.nullable().optional(), end: arrowAnchor.nullable().optional() })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
/** One placed instance of a shared element (archie #17): the replica count is
 * at least one; the reference to the shared element is fixed at placement. */
export const instance = z
  .object({
    id,
    element: id,
    count: z.number().int().min(1).max(1000),
    fill: appearanceColour.optional(),
    alignment: textAlignment.optional(),
    x: z.number().finite().min(-coordinateLimit).max(coordinateLimit),
    y: z.number().finite().min(-coordinateLimit).max(coordinateLimit),
  })
  .strict();
export const element = z
  .object({
    id,
    // The C4 hierarchy kinds plus the code constructs a code view draws
    // (archie #10). Code constructs own no child view, so hostDiagramKind
    // and childView deliberately carry no entries for them.
    kind: z.enum([
      "person",
      "system",
      "container",
      "component",
      "node",
      "infrastructure",
      "class",
      "interface",
      "function",
      "type",
      "table",
    ]),
    name: draftName,
    responsibility: z.string().max(16384),
    shape: z.enum(["box", "cylinder", "browser", "shell", "folder", "bucket"]).default("box"),
    technology: z.string().max(4096).default(""),
  })
  .strict();
export const arrow = z
  .object({
    id,
    source: id,
    target: id,
    label: z.string().max(16384),
    protocol: z.string().max(4096).optional(),
    // The explicit parent grouping (ADR 0004). The parent arrow may live on another
    // diagram — a context summary owns container children — so the reference is by
    // identifier across the whole model, never scoped to one drawing.
    parent: z.object({ arrow: id }).strict().optional(),
  })
  .strict();
export const sequenceItem = point
  .extend({
    id,
    kind: z.enum(sequenceItemKinds),
    width: z.number().positive().max(coordinateLimit).optional(),
    height: z.number().positive().max(coordinateLimit).optional(),
    label: z.string().max(4096),
    operator: z.enum(sequenceOperators).optional(),
    participant: id.optional(),
    startStep: id.optional(),
    endStep: id.optional(),
    reference: id.optional(),
    guards: z.array(z.string().max(4096)).max(24).optional(),
  })
  .strict();
export const step = z
  .object({
    id,
    from: id,
    to: id,
    label: z.string().max(16384),
    messageKind: z.enum(sequenceMessageKinds).optional(),
    guard: z.string().trim().min(1).max(4096).optional(),
    gateId: id.optional(),
  })
  .strict();
export const drawingPresentation = z
  .object({
    style: z.enum(drawingStyles).optional(),
    font: z.enum(drawingFonts).optional(),
    fontSize: z
      .custom<(typeof drawingFontSizes)[number]>(
        (v) => drawingFontSizes.some((size) => size === v),
        "Choose a supported drawing font size.",
      )
      .optional(),
  })
  .strict();
const diagram = z
  .object({
    id,
    kind: z.enum([
      "context",
      "landscape",
      "container",
      "component",
      "code",
      "dynamic",
      "deployment",
    ]),
    title: draftName,
    customTitle: z.literal(true).optional(),
    scopeText: diagramScopeText.optional(),
    key: diagramKeyContent.optional(),
    keyVisible: z.boolean().optional(),
    keyPosition: point.optional(),
    titleBlockPosition: point.optional(),
    titleBlockVisible: z.boolean().optional(),
    presentation: drawingPresentation.optional(),
    scope: z.object({ element: id }).strict().nullish(),
    // Dynamic diagrams only (archie #14): the drawing style is fixed at creation.
    style: z.enum(["numbered", "sequence"]).optional(),
    placements: z.array(
      point
        .extend({
          element: id,
          reference: z.literal(true).optional(),
          size: depictionSize.optional(),
          alignment: textAlignment.optional(),
          fill: appearance.fill.optional(),
          border: appearance.border.optional(),
          icon: appearance.icon.optional(),
        })
        .strict(),
    ),
    relationships: z.array(id),
    arrowLayouts: z.array(arrowLayout).optional(),
    visualGroups: z.array(visualGroup).optional(),
    notes: z.array(diagramNote).optional(),
    steps: z.array(step).optional(),
    sequenceItems: z.array(sequenceItem).max(1000).optional(),
    sequenceFrame: z.boolean().optional(),
    // Deployment instances (archie #17): diagram-local placements of shared
    // elements, each with its own identity and replica count.
    instances: z.array(instance).optional(),
  })
  .strict();
const document = z
  .object({
    format: z.literal("archie-model"),
    version: z.literal(1),
    name,
    theme: z.union([z.literal("archie-light-1"), suppliedTheme]),
    presentation: drawingPresentation.optional(),
    focalSystem: id.nullable(),
    elements: z.array(element),
    relationships: z.array(arrow),
    diagrams: z.array(diagram),
  })
  .strict();

function unique(ids: string[], path: string) {
  const set = new Set<string>();
  for (const value of ids) {
    if (set.has(value)) throw Error(path + ": duplicate identifier " + value);
    set.add(value);
  }
  return set;
}
export class UnsupportedArrowElbowError extends Error {
  constructor() {
    super(
      "This release cannot open the model because it uses an older arrow elbow format. " +
        "Use the previous release to reset or reposition those elbows, then save a separate copy.",
    );
  }
}
export function validateModel(input: unknown): Model {
  const parsed = document.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (
      issue.path.includes("arrowLayouts") &&
      ((issue.code === "unrecognized_keys" && issue.keys.includes("bend")) ||
        (issue.path.includes("bends") && issue.path.at(-1) === "free"))
    ) {
      throw new UnsupportedArrowElbowError();
    }
    throw Error((issue.path.join(".") || "model") + ": " + issue.message);
  }
  const model = parsed.data;
  const modelIds = unique(
    [...model.elements, ...model.relationships, ...model.diagrams].map((e) => e.id),
    "model",
  );
  if (model.diagrams.filter((d) => d.kind === "context").length !== 1)
    throw Error("diagrams: one system context is required.");
  const elements = new Map(model.elements.map((e) => [e.id, e]));
  if (model.focalSystem !== null && elements.get(model.focalSystem)?.kind !== "system")
    throw Error("focalSystem: expected a software system.");
  const arrows = new Map(model.relationships.map((a) => [a.id, a]));
  for (const relation of arrows.values()) {
    if (!elements.has(relation.source) || !elements.has(relation.target))
      throw Error("relationships." + relation.id + ": unknown endpoint.");
    // The parent grouping (ADR 0004): the named parent must exist, must not be the
    // arrow itself, and the chain of parents must never loop back on itself — a
    // cycle would make the subdued trace and the "Child of" readback unresolvable.
    if (relation.parent) {
      if (relation.parent.arrow === relation.id)
        throw Error("relationships." + relation.id + ": an arrow cannot parent itself.");
      if (!arrows.has(relation.parent.arrow))
        throw Error(
          "relationships." + relation.id + ": unknown parent arrow " + relation.parent.arrow + ".",
        );
      const seen = new Set([relation.id]);
      let cursor: string | undefined = relation.parent.arrow;
      while (cursor) {
        if (seen.has(cursor))
          throw Error("relationships." + relation.id + ": the parent chain forms a cycle.");
        seen.add(cursor);
        cursor = arrows.get(cursor)?.parent?.arrow;
      }
    }
  }
  const annotationIds = new Set(modelIds);
  for (const view of model.diagrams) {
    for (const item of [...(view.steps ?? []), ...(view.instances ?? [])])
      annotationIds.add(item.id);
  }
  for (const view of model.diagrams) {
    const layouts = unique(
      (view.arrowLayouts ?? []).map((layout) => layout.arrow),
      "diagrams." + view.id + ".arrowLayouts",
    );
    if (view.kind === "dynamic" && layouts.size)
      throw Error("Dynamic interactions do not support relationship layouts.");
    const depictedArrows = new Set(view.relationships);
    for (const arrow of layouts)
      if (!depictedArrows.has(arrow))
        throw Error("Arrow layout requires a relationship on this drawing.");
    const placed = unique(
      view.placements.map((p) => p.element),
      "diagrams." + view.id + ".placements",
    );
    if (view.kind === "dynamic" && view.visualGroups?.length)
      throw Error("Dynamic interactions do not support visual groups.");
    for (const annotation of [...(view.visualGroups ?? []), ...(view.notes ?? [])]) {
      if (annotationIds.has(annotation.id))
        throw Error("diagrams." + view.id + ".annotations: duplicate identifier " + annotation.id);
      annotationIds.add(annotation.id);
    }
    const grouped = new Set<string>();
    for (const group of view.visualGroups ?? []) {
      for (const member of group.members) {
        if (!placed.has(member)) throw Error("Visual groups require placed cards.");
        if (grouped.has(member))
          throw Error("A depiction cannot belong to more than one visual group.");
        grouped.add(member);
      }
    }
    // Deployment instances (archie #17): an instance's element is on the
    // drawing too — the shared element it refers to is a valid arrow endpoint,
    // so several replicas of one element can each carry connections. The
    // instance-specific check runs first so a broken reference names the
    // instance, not the generic placement path.
    for (const item of unique(
      (view.instances ?? []).map((i) => i.id),
      "diagrams." + view.id + ".instances",
    )) {
      const inst = (view.instances ?? []).find((i) => i.id === item)!;
      if (!elements.has(inst.element))
        throw Error("diagrams." + view.id + ".instances." + item + ": unknown element reference.");
    }
    for (const inst of view.instances ?? []) placed.add(inst.element);
    for (const key of placed)
      if (!elements.has(key)) throw Error("placements." + key + ": unknown element.");
    // A scoped view's relationships may also anchor on the parent view's placements:
    // those render as read-only ghosts (R5 D5) and are the valid endpoints of
    // cross-boundary and traced arrows (archie #12, features structural-relationships
    // :3/:17 and c4-hierarchy :70/:98). The scope element itself is always placed on
    // its parent view (invariant 6), so a traced summary arrow resolves too.
    const parentPlaced = new Set(
      relationshipParentPlacements(model, view).map((placement) => placement.element),
    );
    for (const key of unique(view.relationships, "diagrams." + view.id + ".relationships")) {
      const relation = arrows.get(key);
      const on = (endpoint: string) => placed.has(endpoint) || parentPlaced.has(endpoint);
      if (!relation || !on(relation.source) || !on(relation.target))
        throw Error(
          "diagrams." + view.id + ".relationships." + key + ": endpoints must be on the drawing.",
        );
    }
    // Dynamic diagrams (archie #14, ADR 0010): the style is fixed by creation and
    // every step is diagram-local — its participants are placements on this very
    // drawing, never ghosts or parent-view context. Repeated endpoints between the
    // same two participants are ordinary; the order lives in `steps`.
    if (view.kind === "dynamic") {
      if (!view.style) throw Error("diagrams." + view.id + ": a dynamic diagram requires a style.");
      const seen = new Set<string>();
      const terminated = new Set<string>();
      for (const item of unique(
        (view.steps ?? []).map((s) => s.id),
        "diagrams." + view.id + ".steps",
      )) {
        const step = (view.steps ?? []).find((s) => s.id === item)!;
        if ((step.messageKind || step.guard) && view.style !== "sequence")
          throw Error("Sequence message properties require a sequence diagram.");
        if (
          ["self", "found", "lost"].some((kind) => kind === step.messageKind) &&
          step.from !== step.to
        )
          throw Error("Self, found and lost messages use one participant for both endpoints.");
        if (
          step.gateId &&
          (!["found", "lost"].some((kind) => kind === step.messageKind) ||
            !view.sequenceItems?.some((item) => item.id === step.gateId && item.kind === "gate"))
        )
          throw Error("Only found and lost messages can connect to a sequence gate.");
        if (terminated.has(step.from) || terminated.has(step.to))
          throw Error("Messages cannot use a terminated participant.");
        if (step.messageKind === "create" && (step.from === step.to || seen.has(step.to)))
          throw Error("A create message must be the target participant’s first message.");
        if (step.messageKind === "destroy") terminated.add(step.to);
        seen.add(step.from);
        seen.add(step.to);
        if (!placed.has(step.from) || !placed.has(step.to))
          throw Error(
            "diagrams." + view.id + ".steps." + item + ": participants must be on the drawing.",
          );
      }
    } else if (view.style || view.steps)
      throw Error("diagrams." + view.id + ": only a dynamic diagram carries a style or steps.");
    if (view.sequenceItems || view.sequenceFrame !== undefined) {
      if (view.kind !== "dynamic" || view.style !== "sequence")
        throw Error("Sequence items require a sequence diagram.");
      unique(
        (view.sequenceItems ?? []).map((item) => item.id),
        "diagrams." + view.id + ".sequenceItems",
      );
      const knownSteps = new Set((view.steps ?? []).map((item) => item.id));
      for (const item of view.sequenceItems ?? []) {
        if (item.participant && !placed.has(item.participant))
          throw Error("Sequence item participant must be placed on its drawing.");
        if ([item.startStep, item.endStep].some((step) => step && !knownSteps.has(step)))
          throw Error("Sequence item must reference existing messages.");
        if (
          item.reference &&
          (item.reference === view.id ||
            !model.diagrams.some(
              (candidate) => candidate.id === item.reference && candidate.style === "sequence",
            ))
        )
          throw Error("Reference must name another sequence diagram.");
      }
    }
    // Deployment instances (archie #17): every instance is diagram-local — its
    // reference resolves to a model element, and several instances may refer to
    // one element on one view. A non-deployment view never carries instances;
    // the reference check itself runs with the placement set above.
    if (view.kind !== "deployment" && view.instances)
      throw Error("diagrams." + view.id + ": only a deployment diagram carries instances.");
  }
  for (const item of model.elements)
    if (item.shape !== "box" && item.kind !== "container")
      throw Error("elements." + item.id + ": only containers can carry a specialised shape.");
  const scoped = new Set<string>();
  for (const view of model.diagrams) {
    // Deployment nesting (archie #16): an environment's deployment diagram is
    // unscoped; a node's child deployment view ("Runtime A inside Host A") is
    // scoped to its host node. The other hierarchy kinds keep their C4 owners.
    const expectedOwner = requiredScopeKind(view);
    if (expectedOwner) {
      if (!view.scope) throw Error("diagrams." + view.id + ": scoped views require a scope.");
      const owner = elements.get(view.scope.element);
      if (!owner) throw Error("diagrams." + view.id + ".scope: unknown element.");
      if (owner.kind !== expectedOwner)
        throw Error(
          "diagrams." +
            view.id +
            ".scope: a " +
            view.kind +
            " diagram must be scoped to a " +
            expectedOwner +
            " element.",
        );
      const key = view.kind + ":" + view.scope.element;
      if (scoped.has(key))
        throw Error(
          "diagrams." + view.id + ": another " + view.kind + " diagram already has this scope.",
        );
      scoped.add(key);
      // Placement tie (invariant 6): the scoped element must be placed on the parent
      // view, making parentDiagramId total. The parent is the diagram of the kind that
      // hosts the scoped element's kind — a container diagram's scoped system sits on
      // the context, a component diagram's scoped container on its system's container
      // diagram, a code diagram's scoped component on its container's component diagram.
      if (!resolveDrawingScope(model, view))
        throw Error(
          "diagrams." + view.id + ": the scoped element must be placed on its parent view.",
        );
      // A legacy imported secondary depiction may coexist with its real
      // parent; it never satisfies this tie or moves the architecture home.
    } else if (view.scope)
      throw Error("diagrams." + view.id + ": unscoped views cannot carry a scope.");
  }
  return model;
}
