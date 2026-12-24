import { z } from "zod";
import {
  id,
  name,
  point,
  depictionSize,
  visualGroup,
  diagramNote,
  noteFormatPatch,
  element,
  arrow,
  arrowLayoutPatch,
  appearancePatch,
  appearanceColour,
  suppliedTheme,
  textAlignment,
  diagramScopeText,
  draftName,
  diagramKeyContent,
  drawingPresentation,
  relationshipLineStyle,
  step,
  sequenceItem,
  instance,
  validateModel,
} from "./schema";
import {
  childView,
  isReferencePlacement,
  legacyDeploymentOwner,
  ownedChildDiagramId,
  parentDiagramId,
  placementHomeId,
  placementOwnerId,
  relationshipParentPlacements,
  resolveDrawingScope,
} from "./hierarchy";
import { defaultDrawingPresentation, legacyDrawingFontSize } from "./types";
import type { Model, Intent, Element, Diagram, DrawingPresentation } from "./types";
export { drawingFontSizes } from "./types";
import { prepareComponentRelocation, type RelocateComponent } from "./component-relocation";
import { previewSharedArrowRetarget } from "./shared-arrow";
import { pruneArrowLayouts, updateArrowLayout } from "./arrow-layout";
export { projectArrowLayout } from "./arrow-layout";
import { deploymentRepresentatives } from "./deployment-representatives";
export { deploymentRepresentatives } from "./deployment-representatives";
import { applySelectionLayout } from "./selection-layout";
import { pruneVisualGroups } from "./visual-annotations";
export {
  childDiagramId,
  ownedChildDiagramId,
  parentDiagramId,
  placementHomeId,
  placementOwnerId,
  resolveDrawingScope,
} from "./hierarchy";
export { defaultDepictionWidth, depictsAtCustomWidth } from "./depiction-geometry";
export { isSharedLandscapeArrow, previewSharedArrowRetarget } from "./shared-arrow";
export { canRelocateComponent, type RelocationImpact } from "./component-relocation";
export type * from "./types";
export {
  depictionBorders,
  depictionIcons,
  notationKeys,
  relationshipLineStyles,
  suppliedThemes,
} from "./types";
export { depictionSizeLimits } from "./schema";
const base = { diagramId: id };
const labelMoveList = z.array(z.object({ arrowId: id, position: point }).strict());
const labelMoves = labelMoveList.optional();
const editFields = {
  element,
  position: point,
  focal: z.boolean(),
  alignment: textAlignment.optional(),
};
const intents = z.discriminatedUnion("type", [
  z
    .object({
      ...base,
      type: z.literal("setDiagramDetails"),
      title: draftName,
      scopeText: diagramScopeText,
    })
    .strict(),
  z
    .object({ ...base, type: z.literal("setDiagramKey"), key: diagramKeyContent.nullable() })
    .strict(),
  z.object({ ...base, type: z.literal("setDiagramKeyVisibility"), visible: z.boolean() }).strict(),
  z
    .object({
      ...base,
      type: z.literal("setDiagramTitleBlock"),
      position: point.nullable().optional(),
      visible: z.boolean().optional(),
    })
    .strict(),
  z
    .object({ ...base, type: z.literal("setDiagramKeyPosition"), position: point.nullable() })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("setArrowAppearance"),
      arrowId: id,
      colour: appearanceColour.nullable().optional(),
      lineStyle: relationshipLineStyle.nullable().optional(),
    })
    .strict(),
  z.object({ type: z.literal("setModelTheme"), theme: suppliedTheme }).strict(),
  z.object({ type: z.literal("setModelName"), name: draftName.min(1) }).strict(),
  z
    .object({
      type: z.literal("setModelPresentation"),
      presentation: drawingPresentation,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("setDepictionAppearance"),
      elementId: id,
      appearance: appearancePatch,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("setArrowColour"),
      arrowId: id,
      colour: appearanceColour.nullable(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("addElement"),
      size: depictionSize.optional(),
      ...editFields,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("editElement"),
      previousId: id,
      labelMoves,
      size: depictionSize.optional(),
      ...editFields,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("renameElement"),
      target: z.union([
        z.object({ elementId: id }).strict(),
        z.object({ instanceId: id }).strict(),
      ]),
      name: draftName.min(1),
    })
    .strict(),
  z.object({ ...base, type: z.literal("placeExisting"), elementId: id, position: point }).strict(),
  z.object({ ...base, type: z.literal("removeDepiction"), elementId: id }).strict(),
  // Deployment instances (archie #17): diagram-local placements of shared
  // elements. addInstance carries the whole instance object; editInstance
  // replaces it (the reference is fixed at placement); moveInstance repositions
  // one; deleteInstance retires it.
  z.object({ ...base, type: z.literal("addInstance"), instance }).strict(),
  z.object({ ...base, type: z.literal("editInstance"), instance }).strict(),
  z
    .object({
      ...base,
      type: z.literal("setInstanceFill"),
      instanceId: id,
      fill: appearanceColour.nullable(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("moveInstance"),
      labelMoves,
      instanceId: id,
      position: point,
    })
    .strict(),
  z.object({ ...base, type: z.literal("deleteInstance"), instanceId: id }).strict(),
  z.object({ ...base, type: z.literal("addVisualGroup"), group: visualGroup }).strict(),
  z.object({ ...base, type: z.literal("editVisualGroup"), group: visualGroup }).strict(),
  z
    .object({ ...base, type: z.literal("moveVisualGroup"), labelMoves, groupId: id, delta: point })
    .strict(),
  z.object({ ...base, type: z.literal("removeVisualGroup"), groupId: id }).strict(),
  z.object({ ...base, type: z.literal("addDiagramNote"), note: diagramNote }).strict(),
  z.object({ ...base, type: z.literal("deleteDiagramNote"), noteId: id }).strict(),
  z
    .object({ ...base, type: z.literal("formatDiagramNote"), noteId: id, format: noteFormatPatch })
    .strict(),
  z.object({ ...base, type: z.literal("moveDiagramNote"), noteId: id, position: point }).strict(),
  z
    .object({
      ...base,
      type: z.literal("editDiagramNote"),
      noteId: id,
      text: diagramNote.shape.text,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("moveElement"),
      labelMoves,
      elementId: id,
      position: point,
      inheritedLabelMoves: z
        .object({ diagramId: id, moves: labelMoveList.nonempty() })
        .strict()
        .optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("layoutSelection"),
      labelMoves,
      elements: z.array(id).min(2),
      layout: z.discriminatedUnion("type", [
        z.object({ type: z.literal("move"), delta: point }).strict(),
        z.object({ type: z.literal("align-left") }).strict(),
        z.object({ type: z.literal("align-top") }).strict(),
        z.object({ type: z.literal("distribute-x") }).strict(),
      ]),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("moveSequenceParticipant"),
      elementId: id,
      before: id.nullable(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("relocateComponent"),
      componentId: id,
      targetContainerId: id,
    })
    .strict(),
  z.object({ ...base, type: z.literal("addArrow"), arrow }).strict(),
  z
    .object({ ...base, type: z.literal("editArrow"), arrow, layout: arrowLayoutPatch.optional() })
    .strict(),
  z.object({ ...base, type: z.literal("deleteArrow"), arrowId: id }).strict(),
  z.object({ ...base, type: z.literal("expandElement"), elementId: id }).strict(),
  z.object({ type: z.literal("addLandscape"), title: name }).strict(),
  z
    .object({ type: z.literal("addDynamic"), title: name, style: z.enum(["numbered", "sequence"]) })
    .strict(),
  z.object({ type: z.literal("addDeployment"), title: name }).strict(),
  z.object({ ...base, type: z.literal("addSequenceItem"), item: sequenceItem }).strict(),
  z.object({ ...base, type: z.literal("editSequenceItem"), item: sequenceItem }).strict(),
  z.object({ ...base, type: z.literal("deleteSequenceItem"), itemId: id }).strict(),
  z.object({ ...base, type: z.literal("setSequenceFrame"), visible: z.boolean() }).strict(),
  z.object({ ...base, type: z.literal("addStep"), step }).strict(),
  z.object({ ...base, type: z.literal("editStep"), step }).strict(),
  z.object({ ...base, type: z.literal("moveStep"), stepId: id, before: id.nullish() }).strict(),
  z.object({ ...base, type: z.literal("deleteStep"), stepId: id }).strict(),
  z.object({ ...base, type: z.literal("renameDiagram"), title: name }).strict(),
  z.object({ ...base, type: z.literal("deleteDiagram") }).strict(),
]);
export function newModel(name: string, theme: Model["theme"] = "archie-light-1"): Model {
  return validateModel({
    format: "archie-model",
    version: 1,
    theme,
    name,
    presentation: defaultDrawingPresentation,
    focalSystem: null,
    elements: [],
    relationships: [],
    diagrams: [
      {
        id: "context",
        kind: "context",
        title: "System context",
        placements: [],
        relationships: [],
      },
    ],
  });
}
export function availableSystems(model: Model): Element[] {
  return model.elements.filter((element) => element.kind === "system");
}
export function suggestedId(model: Model, label: string): string {
  const prefix =
    label
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 112) || "item";
  // Step ids (archie #14) are diagram-local, so the free-id scan also covers
  // every dynamic diagram's steps — two diagrams may each own a "step". The same
  // goes for deployment instances (archie #17): several instances of one element
  // coexist on one view, so the scan must never suggest an id another instance
  // already holds.
  const taken = new Set(
    [
      ...model.elements,
      ...model.diagrams,
      ...model.relationships,
      ...model.diagrams.flatMap((d) => d.steps ?? []),
      ...model.diagrams.flatMap((d) => d.instances ?? []),
      ...model.diagrams.flatMap((d) => d.visualGroups ?? []),
      ...model.diagrams.flatMap((d) => d.notes ?? []),
    ].map((i) => i.id),
  );
  let candidate = prefix;
  for (let suffix = 2; taken.has(candidate); suffix++) candidate = prefix + "-" + suffix;
  return candidate;
}
/** Move a participant between sequence columns while retaining the existing
 * slot coordinates and each participant's own Y. Stable array order breaks
 * ties when an older drawing stores more than one participant at the same X. */
export function moveSequenceParticipant(
  drawing: Diagram,
  elementId: string,
  before: string | null,
): Diagram["placements"] {
  if (drawing.kind !== "dynamic" || drawing.style !== "sequence")
    throw Error("Sequence participants can only be reordered in a sequence diagram.");
  const sorted = [...drawing.placements].sort((a, b) => a.x - b.x);
  const participant = sorted.find((p) => p.element === elementId);
  if (!participant) throw Error("Unknown sequence participant.");
  if (before === elementId) return drawing.placements;
  const reordered = sorted.filter((p) => p !== participant);
  const index =
    before === null ? reordered.length : reordered.findIndex((p) => p.element === before);
  if (index < 0) throw Error("Unknown sequence destination.");
  reordered.splice(index, 0, participant);
  return reordered.map((p, i) => ({ ...p, x: sorted[i].x }));
}

export function previewComponentRelocation(model: Model, intent: RelocateComponent) {
  return prepareComponentRelocation(
    model,
    intent,
    expandDiagramId(model, intent.targetContainerId),
  );
}

/** Supporting drawings own these placements without owning the element itself. */
export function canRemoveDepiction(drawing: Diagram, elementId: string, model?: Model): boolean {
  const placement = drawing.placements.find((item) => item.element === elementId);
  if (!placement) return false;
  if (drawing.kind === "dynamic" || drawing.kind === "landscape" || placement.reference)
    return true;
  // Before references were tagged in the portable format, an element could
  // already be placed outside its home. Keep the canonical placement safe.
  const element = drawing.scope && model?.elements.find((item) => item.id === elementId);
  return !!model && !!element && isReferencePlacement(model, drawing, element);
}

function dropLocalRelationshipsWithoutAnchor(model: Model, view: Diagram, elementId: string) {
  const stillAnchored =
    view.placements.some((placement) => placement.element === elementId) ||
    view.instances?.some((instance) => instance.element === elementId) ||
    relationshipParentPlacements(model, view).some((placement) => placement.element === elementId);
  if (stillAnchored) return;
  const incident = new Set(
    model.relationships
      .filter((rel) => rel.source === elementId || rel.target === elementId)
      .map((rel) => rel.id),
  );
  view.relationships = view.relationships.filter((id) => !incident.has(id));
}

function renameDrawing(before: Model, drawing: Diagram, title: string) {
  if (drawing.title === title) return;
  // A proven legacy child needs an explicit owner before changing the title
  // the old ownership heuristic used. A deliberate root stays a root.
  const legacyOwner = legacyDeploymentOwner(before, drawing);
  if (legacyOwner) drawing.scope = { element: legacyOwner };
  drawing.title = title;
  drawing.customTitle = true;
}

/** Resolve each setting independently. Legacy records are kept unchanged: the
 * context wins if configured, otherwise use the first configured drawing in
 * portable model order. Explicit Clean/Sans choices override legacy values. */
export function modelDrawingPresentation(model: Model): Required<DrawingPresentation> {
  const chosen = model.presentation;
  const fontSize = chosen?.fontSize ?? legacyDrawingFontSize;
  if (chosen?.style !== undefined && chosen.font !== undefined)
    return { style: chosen.style, font: chosen.font, fontSize };
  const legacyContext = model.diagrams.find((diagram) => diagram.kind === "context")?.presentation;
  return {
    fontSize,
    style:
      chosen?.style ??
      legacyContext?.style ??
      model.diagrams.find((diagram) => diagram.presentation?.style !== undefined)?.presentation
        ?.style ??
      "clean",
    font:
      chosen?.font ??
      legacyContext?.font ??
      model.diagrams.find((diagram) => diagram.presentation?.font !== undefined)?.presentation
        ?.font ??
      "sans",
  };
}

/** Look up ownership before changing the name/ID, including legacy deployment titles. */
function syncOwnedDiagram(before: Model, model: Model, previousId: string, item: Element) {
  const spec = childView[item.kind as keyof typeof childView];
  const ownedId = ownedChildDiagramId(before, previousId);
  const owned = model.diagrams.find((drawing) => drawing.id === ownedId);
  if (!spec || !owned) return;
  if (!owned.customTitle) owned.title = item.name + spec.suffix;
  if (item.kind === "node" && !owned.scope) owned.scope = { element: item.id };
}

/** Element identities of the depictions moved by this intent, before the edit. */
export function attachedLabelElements(model: Model, intent: Intent): ReadonlySet<string> {
  switch (intent.type) {
    case "moveElement":
      return new Set([intent.elementId]);
    case "editElement":
      return new Set([intent.previousId]);
    case "layoutSelection":
      return new Set(intent.elements);
    case "moveVisualGroup": {
      const drawing = model.diagrams.find((item) => item.id === intent.diagramId);
      return new Set(drawing?.visualGroups?.find((group) => group.id === intent.groupId)?.members);
    }
    case "moveInstance": {
      const drawing = model.diagrams.find((item) => item.id === intent.diagramId);
      const element = drawing?.instances?.find(
        (instance) => instance.id === intent.instanceId,
      )?.element;
      if (!drawing || !element) return new Set();
      const representative = deploymentRepresentatives(drawing).get(element);
      return representative?.kind === "instance" && representative.instanceId === intent.instanceId
        ? new Set([element])
        : new Set();
    }
    default:
      return new Set();
  }
}

export function applyIntent(before: Model, input: Intent): Model {
  const intent = intents.parse(input);
  if (intent.type === "relocateComponent") return previewComponentRelocation(before, intent).model;
  const model = structuredClone(before);
  if (intent.type === "setModelTheme") return validateModel({ ...model, theme: intent.theme });
  if (intent.type === "setModelName") return validateModel({ ...model, name: intent.name });
  if (intent.type === "setModelPresentation") {
    const { style, font, fontSize } = intent.presentation;
    if (style === undefined && font === undefined && fontSize === undefined)
      return validateModel(model);
    model.presentation = {
      ...model.presentation,
      ...(style !== undefined ? { style } : {}),
      ...(font !== undefined ? { font } : {}),
      ...(fontSize !== undefined ? { fontSize } : {}),
    };
    return validateModel(model);
  }
  if (intent.type === "addLandscape") {
    // A landscape is an unscoped, author-titled diagram; its participants
    // arrive later through the ordinary placeExisting intent, one undoable
    // edit each. It carries no diagramId, so it settles before the view
    // lookup below.
    model.diagrams.push({
      id: suggestedId(model, intent.title),
      kind: "landscape",
      title: intent.title,
      placements: [],
      relationships: [],
    });
    return validateModel(model);
  }
  if (intent.type === "addDynamic") {
    // A dynamic diagram (archie #14) is likewise unscoped and author-titled;
    // its style is fixed here and never converted afterwards. Participants and
    // steps arrive through the ordinary placeExisting / addStep intents.
    model.diagrams.push({
      id: suggestedId(model, intent.title),
      kind: "dynamic",
      title: intent.title,
      style: intent.style,
      ...(intent.style === "sequence" ? { sequenceFrame: true } : {}),
      placements: [],
      relationships: [],
      steps: [],
    });
    return validateModel(model);
  }
  if (intent.type === "addDeployment") {
    // A deployment diagram (archie #16) is likewise unscoped and author-titled;
    // its nodes and placements arrive later through the ordinary addElement /
    // placeExisting intents. Nesting reuses the scoped-view machinery: a node
    // placed on it hosts its own child deployment view.
    model.diagrams.push({
      id: suggestedId(model, intent.title),
      kind: "deployment",
      title: intent.title,
      placements: [],
      relationships: [],
    });
    return validateModel(model);
  }
  const view = model.diagrams.find((d) => d.id === intent.diagramId);
  if (!view) throw Error("Unknown drawing.");
  if (intent.type === "addArrow" || intent.type === "editArrow") {
    if (intent.type === "addArrow") {
      model.relationships.push(intent.arrow);
      view.relationships.push(intent.arrow.id);
      updateArrowLayout(view, intent.arrow.id, { route: "straight" });
    } else {
      const index = model.relationships.findIndex((r) => r.id === intent.arrow.id);
      if (index < 0 || !view.relationships.includes(intent.arrow.id)) throw Error("Unknown arrow.");
      const additions = previewSharedArrowRetarget(before, intent.diagramId, intent.arrow);
      for (const { diagramId, elementId, position } of additions) {
        model.diagrams
          .find((drawing) => drawing.id === diagramId)!
          .placements.push({
            element: elementId,
            ...position,
          });
      }
      model.relationships[index] = intent.arrow;
      if (intent.layout) updateArrowLayout(view, intent.arrow.id, intent.layout);
    }
  } else if (intent.type === "deleteArrow") {
    // Deleting one summary arrow (archie #12, feature :36): the arrow leaves the
    // model and every view's relationship list; its children keep their endpoints
    // and any grouping below them — only the parent pointer is cleared.
    const index = model.relationships.findIndex((r) => r.id === intent.arrowId);
    if (index < 0) throw Error("Unknown arrow.");
    model.relationships.splice(index, 1);
    for (const d of model.diagrams)
      d.relationships = d.relationships.filter((id) => id !== intent.arrowId);
    for (const a of model.relationships) if (a.parent?.arrow === intent.arrowId) delete a.parent;
  } else if (intent.type === "setSequenceFrame") {
    view.sequenceFrame = intent.visible;
  } else if (intent.type === "addSequenceItem" || intent.type === "editSequenceItem") {
    const items = (view.sequenceItems ??= []);
    const index = items.findIndex((item) => item.id === intent.item.id);
    if (intent.type === "addSequenceItem") {
      if (index >= 0) throw Error("A sequence item with that id exists.");
      items.push(intent.item);
    } else {
      if (index < 0) throw Error("Unknown sequence item.");
      items[index] = intent.item;
    }
  } else if (intent.type === "deleteSequenceItem") {
    if (!view.sequenceItems?.some((item) => item.id === intent.itemId))
      throw Error("Unknown sequence item.");
    view.sequenceItems = view.sequenceItems.filter((item) => item.id !== intent.itemId);
    for (const step of view.steps ?? []) if (step.gateId === intent.itemId) delete step.gateId;
  } else if (intent.type === "addStep" || intent.type === "editStep") {
    // Dynamic steps are diagram-local (ADR 0010): they never enter the global
    // relationship list, so no higher-level diagram can see or inherit them.
    const steps = (view.steps ??= []);
    if (intent.type === "addStep") {
      if (steps.some((s) => s.id === intent.step.id)) throw Error("A step with that id exists.");
      steps.push(intent.step);
    } else {
      const index = steps.findIndex((s) => s.id === intent.step.id);
      if (index < 0) throw Error("Unknown step.");
      steps[index] = intent.step;
    }
  } else if (intent.type === "moveStep") {
    // Reorder one step within the interaction order (feature :43): the participants
    // and their placements never move — only the steps array changes.
    const steps = view.steps ?? [];
    const from = steps.findIndex((s) => s.id === intent.stepId);
    if (from < 0) throw Error("Unknown step.");
    const [moved] = steps.splice(from, 1);
    const to =
      intent.before == null ? steps.length : steps.findIndex((s) => s.id === intent.before);
    if (intent.before != null && to < 0) throw Error("Unknown step.");
    steps.splice(to, 0, moved);
  } else if (intent.type === "deleteStep") {
    // Removing one step of several between the same participants (feature :62):
    // the step leaves this diagram only; its participants remain placements and
    // model elements.
    const steps = view.steps ?? [];
    const index = steps.findIndex((s) => s.id === intent.stepId);
    if (index < 0) throw Error("Unknown step.");
    steps.splice(index, 1);
  } else if (intent.type === "placeExisting") {
    const owner = placementOwnerId(model, view);
    if (intent.elementId === owner) {
      throw Error("You cannot place an element on its own child drawing.");
    }
    const element = before.elements.find((item) => item.id === intent.elementId);
    const reference = !!owner && element && isReferencePlacement(before, view, element);
    view.placements.push({
      element: intent.elementId,
      ...intent.position,
      ...(reference ? { reference: true } : {}),
    });
    // A confirmed legacy empty child gains explicit scope on its first edit.
    if (!view.scope && owner) view.scope = { element: owner };
  } else if (intent.type === "removeDepiction") {
    const { elementId } = intent;
    if (!canRemoveDepiction(view, elementId, model))
      throw Error("Choose a removable depiction on the current drawing.");
    view.placements = view.placements.filter((placement) => placement.element !== elementId);
    if (view.steps)
      view.steps = view.steps.filter((step) => step.from !== elementId && step.to !== elementId);
    dropLocalRelationshipsWithoutAnchor(model, view, elementId);
  } else if (intent.type === "renameElement") {
    const target = intent.target;
    const elementId =
      "instanceId" in target
        ? view.instances?.find((instance) => instance.id === target.instanceId)?.element
        : view.placements.find((placement) => placement.element === target.elementId)?.element;
    const item = model.elements.find((element) => element.id === elementId);
    if (!item) throw Error("Choose a shape or instance on the current drawing to rename.");
    item.name = intent.name;
    syncOwnedDiagram(before, model, item.id, item);
  } else if (intent.type === "addInstance") {
    // Deployment instances (archie #17): the instance is diagram-local — it
    // references a shared element but lives on this drawing alone, so several
    // instances of one element coexist and each environment keeps its own
    // counts. Placing an instance inside a node's child view claims the scope
    // exactly like placeExisting does for elements.
    if (view.kind !== "deployment") throw Error("Only a deployment diagram carries instances.");
    const existing = model.elements.find((e) => e.id === intent.instance.element);
    if (!existing) throw Error("Unknown element reference.");
    const owner = placementOwnerId(model, view);
    if (existing.id === owner) {
      throw Error("You cannot place an element on its own child drawing.");
    }
    view.instances = [...(view.instances ?? []), intent.instance];
    if (!view.scope && owner) view.scope = { element: owner };
  } else if (intent.type === "editInstance") {
    // The reference is fixed at placement: an edit changes the count only, so
    // the stored instance's element wins over the intent's.
    const instances = view.instances ?? [];
    const index = instances.findIndex((i) => i.id === intent.instance.id);
    if (index < 0) throw Error("Unknown instance on this drawing.");
    instances[index] = { ...intent.instance, element: instances[index].element };
  } else if (intent.type === "setInstanceFill") {
    const instance = view.instances?.find((candidate) => candidate.id === intent.instanceId);
    if (!instance) throw Error("Unknown instance on this drawing.");
    if (intent.fill === null) delete instance.fill;
    else instance.fill = intent.fill.toLowerCase();
  } else if (intent.type === "moveInstance") {
    const instances = view.instances ?? [];
    const index = instances.findIndex((i) => i.id === intent.instanceId);
    if (index < 0) throw Error("Unknown instance on this drawing.");
    Object.assign(instances[index], intent.position);
  } else if (intent.type === "deleteInstance") {
    // Retiring one instance leaves the shared element and every other
    // placement intact (feature :77): only this diagram's list loses it.
    const instances = view.instances ?? [];
    const index = instances.findIndex((i) => i.id === intent.instanceId);
    if (index < 0) throw Error("Unknown instance on this drawing.");
    const [removed] = instances.splice(index, 1);
    dropLocalRelationshipsWithoutAnchor(model, view, removed.element);
  } else if (intent.type === "moveElement") {
    const placement = view.placements.find((p) => p.element === intent.elementId);
    if (!placement) throw Error("Unknown element on this drawing.");
    Object.assign(placement, intent.position);
  } else if (intent.type === "setDepictionAppearance") {
    const placement = view.placements.find((p) => p.element === intent.elementId);
    if (!placement) throw Error("Unknown depiction on this drawing.");
    const { fill, border, icon } = intent.appearance;
    if (fill === null) delete placement.fill;
    else if (fill !== undefined) placement.fill = fill.toLowerCase();
    if (border === null) delete placement.border;
    else if (border !== undefined) placement.border = border;
    if (icon === null) delete placement.icon;
    else if (icon !== undefined) placement.icon = icon;
  } else if (intent.type === "setDiagramDetails") {
    renameDrawing(before, view, intent.title);
    if (intent.scopeText) view.scopeText = intent.scopeText;
    else delete view.scopeText;
  } else if (intent.type === "setDiagramTitleBlock") {
    if (intent.visible !== undefined) view.titleBlockVisible = intent.visible;
    if (intent.position === null) delete view.titleBlockPosition;
    else if (intent.position) view.titleBlockPosition = intent.position;
  } else if (intent.type === "setDiagramKey") {
    if (intent.key && (Object.keys(intent.key.explanations).length || intent.key.notes.length))
      view.key = intent.key;
    else delete view.key;
  } else if (intent.type === "setDiagramKeyVisibility") {
    view.keyVisible = intent.visible;
  } else if (intent.type === "setDiagramKeyPosition") {
    if (intent.position) view.keyPosition = intent.position;
    else delete view.keyPosition;
  } else if (intent.type === "setArrowAppearance") {
    if (!view.relationships.includes(intent.arrowId))
      throw Error("Unknown relationship on this drawing.");
    updateArrowLayout(view, intent.arrowId, {
      colour: typeof intent.colour === "string" ? intent.colour.toLowerCase() : intent.colour,
      lineStyle: intent.lineStyle,
    });
  } else if (intent.type === "setArrowColour") {
    if (!view.relationships.includes(intent.arrowId))
      throw Error("Unknown relationship on this drawing.");
    updateArrowLayout(view, intent.arrowId, { colour: intent.colour?.toLowerCase() ?? null });
  } else if (intent.type === "addVisualGroup") {
    const placed = new Set(view.placements.map((placement) => placement.element));
    if (intent.group.members.some((member) => !placed.has(member)))
      throw Error("Visual groups require placed cards.");
    (view.visualGroups ??= []).push(intent.group);
  } else if (intent.type === "editVisualGroup") {
    const groups = view.visualGroups ?? [];
    const index = groups.findIndex((group) => group.id === intent.group.id);
    const placed = new Set(view.placements.map((placement) => placement.element));
    if (index < 0 || intent.group.members.some((member) => !placed.has(member)))
      throw Error("Choose a visual group and placed cards on this drawing.");
    groups[index] = intent.group;
  } else if (intent.type === "moveVisualGroup") {
    const group = view.visualGroups?.find((entry) => entry.id === intent.groupId);
    if (!group) throw Error("Unknown visual group on this drawing.");
    applySelectionLayout(model, view, group.members, { type: "move", delta: intent.delta });
  } else if (intent.type === "removeVisualGroup") {
    if (!view.visualGroups?.some((entry) => entry.id === intent.groupId))
      throw Error("Unknown visual group on this drawing.");
    view.visualGroups = view.visualGroups.filter((entry) => entry.id !== intent.groupId);
  } else if (intent.type === "addDiagramNote") {
    (view.notes ??= []).push(intent.note);
  } else if (intent.type === "deleteDiagramNote") {
    if (!view.notes?.some((note) => note.id === intent.noteId))
      throw Error("Unknown sticky note on this drawing.");
    view.notes = view.notes.filter((note) => note.id !== intent.noteId);
    if (!view.notes.length) delete view.notes;
  } else if (
    intent.type === "moveDiagramNote" ||
    intent.type === "editDiagramNote" ||
    intent.type === "formatDiagramNote"
  ) {
    const note = view.notes?.find((entry) => entry.id === intent.noteId);
    if (!note) throw Error("Unknown sticky note on this drawing.");
    if (intent.type === "moveDiagramNote") Object.assign(note, intent.position);
    else if (intent.type === "editDiagramNote") note.text = intent.text;
    else {
      const { alignment, fill, icon } = intent.format;
      if (alignment === null) delete note.alignment;
      else if (alignment !== undefined) note.alignment = alignment;
      if (fill === null) delete note.fill;
      else if (fill !== undefined) note.fill = fill;
      if (icon === null) delete note.icon;
      else if (icon !== undefined) note.icon = icon;
    }
  } else if (intent.type === "layoutSelection") {
    applySelectionLayout(model, view, intent.elements, intent.layout);
  } else if (intent.type === "moveSequenceParticipant") {
    view.placements = moveSequenceParticipant(view, intent.elementId, intent.before);
  } else if (intent.type === "expandElement") {
    const element = model.elements.find((e) => e.id === intent.elementId);
    if (!element) throw Error("Unknown element.");
    const spec = childView[element.kind as keyof typeof childView];
    if (!spec) throw Error("Only a software system, container, component or node can be expanded.");
    // Deployment nesting (archie #16): the scope lookup is by element id, so a
    // re-expansion of any expandable kind resolves its existing child view. A
    // Recognize confirmed legacy children as well as explicitly scoped ones.
    if (ownedChildDiagramId(model, element.id))
      throw Error(element.name + " already has a " + spec.noun + " diagram.");
    // The placement tie (invariant 6): the element must be placed on the view that hosts
    // its kind, checked regardless of the originating view, so the specific tie error
    // fires before validateModel's generic one.
    if (!placementHomeId(model, element.id, element.kind)) throw Error(spec.tie);
    model.diagrams.push({
      id: expandDiagramId(model, element.id),
      kind: spec.kind,
      title: element.name + spec.suffix,
      scope: { element: element.id },
      placements: [],
      relationships: [],
    });
  } else if (intent.type === "renameDiagram") {
    // Navigator Rename is available for these named drawings. The canvas
    // Details command can also describe a structural drawing.
    if (view.kind !== "landscape" && view.kind !== "dynamic" && view.kind !== "deployment")
      throw Error("Only a landscape or dynamic diagram can be renamed.");
    renameDrawing(before, view, intent.title);
  } else if (intent.type === "deleteDiagram") {
    // Removing an author-created view retires it, never its elements (features
    // :31 and dynamic-diagrams :83). Arrows that no remaining view references go
    // with it; referenced arrows stay, since another drawing still shows them.
    if (view.kind !== "landscape" && view.kind !== "dynamic" && view.kind !== "deployment")
      throw Error("Only a landscape or dynamic diagram can be deleted.");
    model.diagrams = model.diagrams.filter((d) => d.id !== intent.diagramId);
    // Retain empty child drawings when deleting their last hosting view,
    // but detach the now-missing boundary. Authored child contents are never
    // silently detached or removed (normal model validation still applies).
    if (view.kind === "deployment") {
      for (const child of model.diagrams) {
        const owner = child.scope?.element;
        if (
          child.kind === "deployment" &&
          owner &&
          resolveDrawingScope(before, child)?.parent.id === view.id &&
          !child.placements.length &&
          !child.instances?.length &&
          !child.relationships.length &&
          !resolveDrawingScope(model, child)
        ) {
          delete child.scope;
        }
      }
    }
    const removedDepictions = new Set(view.relationships);
    const referenced = new Set(model.diagrams.flatMap((d) => d.relationships));
    const retained = new Set(
      model.relationships
        .filter((relation) => !removedDepictions.has(relation.id) || referenced.has(relation.id))
        .map((relation) => relation.id),
    );
    // A drawing deletion must not sweep relationships left temporarily
    // undrawn by a component move, or remove a retained detail's parent.
    const relationships = new Map(model.relationships.map((relation) => [relation.id, relation]));
    for (const relationId of retained) {
      const parent = relationships.get(relationId)?.parent?.arrow;
      if (parent) retained.add(parent);
    }
    model.relationships = model.relationships.filter((relation) => retained.has(relation.id));
  } else {
    const item = intent.element;
    const previous = intent.type === "editElement" ? intent.previousId : null;
    if (
      intent.focal &&
      (item.kind !== "system" || (model.focalSystem !== null && model.focalSystem !== previous))
    )
      throw Error("Only one software system can be focal.");
    if (intent.type === "addElement") {
      if (intent.size && (item.kind !== "container" || view.kind !== "container"))
        throw Error(
          "Choose a container on its system container drawing to set placement dimensions.",
        );
      model.elements.push(item);
      view.placements.push({
        element: item.id,
        ...intent.position,
        ...(intent.size ? { size: intent.size } : {}),
        ...(intent.alignment && intent.alignment !== "center"
          ? { alignment: intent.alignment }
          : {}),
      });
      const legacyOwner = legacyDeploymentOwner(before, view);
      if (legacyOwner) view.scope = { element: legacyOwner };
      // Expandable kinds get their scoped child view at add time (N2): one undoable
      // changeset with the element — empty, deterministic id, scope {element}. The add
      // does not navigate; double-click is the navigation.
      const spec = childView[item.kind as keyof typeof childView];
      // A new interaction participant is shared model data; it is not
      // placed in the system context until the author chooses to put it there.
      if (spec && !(view.kind === "dynamic" && item.kind === "system"))
        model.diagrams.push({
          id: expandDiagramId(model, item.id),
          kind: spec.kind,
          title: item.name + spec.suffix,
          scope: { element: item.id },
          placements: [],
          relationships: [],
        });
    } else {
      const index = model.elements.findIndex((e) => e.id === previous);
      const placement = view.placements.find((p) => p.element === previous);
      if (index < 0 || !placement) throw Error("Unknown element on this drawing.");
      if (intent.size) {
        if (item.kind !== "container" || view.kind === "dynamic")
          throw Error("Choose a container depiction on a structural drawing to resize.");
        placement.size = intent.size;
      }
      if (intent.alignment === "center") delete placement.alignment;
      else if (intent.alignment !== undefined) placement.alignment = intent.alignment;
      model.elements[index] = item;
      Object.assign(placement, intent.position);
      if (previous !== item.id) {
        for (const drawing of model.diagrams) {
          for (const placement of drawing.placements) {
            if (placement.element === previous) placement.element = item.id;
          }
          for (const group of drawing.visualGroups ?? [])
            group.members = group.members.map((member) => (member === previous ? item.id : member));
          if (drawing.scope?.element === previous) drawing.scope = { element: item.id };
          for (const step of drawing.steps ?? []) {
            if (step.from === previous) step.from = item.id;
            if (step.to === previous) step.to = item.id;
          }
          for (const instance of drawing.instances ?? []) {
            if (instance.element === previous) instance.element = item.id;
          }
        }
      }
      if (previous) syncOwnedDiagram(before, model, previous, item);
      for (const a of model.relationships) {
        if (a.source === previous) a.source = item.id;
        if (a.target === previous) a.target = item.id;
      }
    }
    if (intent.focal) model.focalSystem = item.id;
    else if (previous !== null && model.focalSystem === previous) model.focalSystem = null;
  }
  if ("labelMoves" in intent && intent.labelMoves?.length)
    moveAttachedLabels(before, view, intent.labelMoves, attachedLabelElements(before, intent));
  if (intent.type === "moveElement" && intent.inheritedLabelMoves) {
    const { diagramId, moves } = intent.inheritedLabelMoves;
    const child = model.diagrams.find((item) => item.id === diagramId);
    const scope = child && resolveDrawingScope(before, child);
    if (
      !child ||
      !scope ||
      scope.parent.id !== view.id ||
      scope.owner.id === intent.elementId ||
      child.placements.some((item) => item.element === intent.elementId) ||
      child.instances?.some((item) => item.element === intent.elementId)
    )
      throw Error("Only the active child drawing’s inherited labels can move with a parent shape.");
    moveAttachedLabels(before, child, moves, new Set([intent.elementId]));
  }
  pruneArrowLayouts(model.diagrams);
  pruneVisualGroups(model.diagrams);
  for (const drawing of model.diagrams) {
    const steps = new Set((drawing.steps ?? []).map((step) => step.id));
    const participants = new Set(drawing.placements.map((placement) => placement.element));
    for (const item of drawing.sequenceItems ?? []) {
      if (item.participant && !participants.has(item.participant)) delete item.participant;
      if (item.startStep && !steps.has(item.startStep)) delete item.startStep;
      if (item.endStep && !steps.has(item.endStep)) delete item.endStep;
      if (item.reference && !model.diagrams.some((target) => target.id === item.reference))
        delete item.reference;
    }
  }
  return validateModel(model);
}
function moveAttachedLabels(
  before: Model,
  view: Diagram,
  moves: readonly { arrowId: string; position: { x: number; y: number } }[],
  elements: ReadonlySet<string>,
) {
  const labels = new Set(
    (view.arrowLayouts ?? []).filter((item) => item.label).map((item) => item.arrow),
  );
  for (const { arrowId, position } of moves) {
    const arrow = before.relationships.find((item) => item.id === arrowId);
    if (
      !arrow ||
      !view.relationships.includes(arrowId) ||
      !labels.delete(arrowId) ||
      (!elements.has(arrow.source) && !elements.has(arrow.target))
    )
      throw Error("Only a moved shape’s manually placed arrow labels can move with it.");
    updateArrowLayout(view, arrowId, { label: position });
  }
}
/** The deterministic id of an expandable element's child view: <prefix><elementId> when
 * that id is free, else a suggested id from the diagram title. Creation-time only —
 * resolve an existing view by scope with childDiagramId, never by recomputing this
 * (on a post-expansion model the deterministic id is already taken). */
export function expandDiagramId(model: Model, elementId: string): string {
  const element = model.elements.find((e) => e.id === elementId);
  // The cast mirrors the expandElement guard above: code constructs (#10) are
  // rejected there before an id is ever computed, so only the three
  // architecture kinds reach this lookup.
  const spec =
    element && element.kind !== "person"
      ? childView[element.kind as keyof typeof childView]
      : undefined;
  const candidate = (spec ? spec.prefix : "containers-") + elementId;
  const taken = new Set(
    [...model.elements, ...model.diagrams, ...model.relationships].map((i) => i.id),
  );
  if (!taken.has(candidate)) return candidate;
  const name = element?.name ?? elementId;
  return suggestedId(model, name + (spec ? spec.suffix : " containers"));
}
/** Return the resolved ancestors followed by the active drawing. Stop at
 * missing drawings or repeated IDs instead of looping on a cyclic model. */
export function breadcrumbTrail(model: Model, diagramId: string): Diagram[] {
  const trail: Diagram[] = [];
  const visited = new Set<string>();
  let cursor: string | null = diagramId;
  while (cursor && !visited.has(cursor)) {
    const view = model.diagrams.find((d) => d.id === cursor);
    if (!view) break;
    visited.add(cursor);
    trail.unshift(view);
    cursor = parentDiagramId(model, cursor);
  }
  return trail;
}
