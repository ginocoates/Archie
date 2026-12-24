import type { Diagram, Element, Model } from "./types";

/** The child view an expandable element kind owns (R5 D3): its diagram kind, deterministic
 * id prefix, title suffix, the noun in the "already has a … diagram" error, and the
 * placement-tie error. A person owns no child view. */
export const childView = {
  system: {
    kind: "container",
    prefix: "containers-",
    suffix: " containers",
    noun: "containers",
    tie: "Place the software system on the system context before expanding it.",
  },
  container: {
    kind: "component",
    prefix: "components-",
    suffix: " components",
    noun: "component",
    tie: "Place the container on its system's container diagram before expanding it.",
  },
  component: {
    kind: "code",
    prefix: "code-",
    suffix: " code",
    noun: "code",
    tie: "Place the component on its container's component diagram before expanding it.",
  },
  // Deployment nesting (archie #16): a node hosts its own child deployment
  // view, so "Runtime A inside Host A" reuses the scoped-view machinery.
  node: {
    kind: "deployment",
    prefix: "deployment-",
    suffix: " deployment",
    noun: "deployment",
    tie: "Place the deployment node on a deployment diagram before expanding it.",
  },
} as const;
/** The element kind a scoped diagram must be owned by (R5 D4). */
const scopedOwnerKind: Partial<Record<Diagram["kind"], Element["kind"]>> = {
  container: "system",
  component: "container",
  code: "component",
};

/** A deployment environment is a root unless it explicitly identifies its node. */
export function requiredScopeKind(drawing: Diagram): Element["kind"] | undefined {
  return drawing.kind === "deployment" && drawing.scope ? "node" : scopedOwnerKind[drawing.kind];
}

/** For an element kind, the diagram kind that hosts it — the parent view of the child
 * diagram its elements own. The placement tie and parentDiagramId both resolve through
 * this map, so a code view's scoped component resolves to its container's component view. */
const hostDiagramKind: Record<string, string | undefined> = {
  system: "context",
  container: "container",
  component: "component",
  // A node is placed on a deployment diagram (archie #16).
  node: "deployment",
};

function elementHostKind(kind: string): string {
  return (
    hostDiagramKind[kind] ??
    (kind === "person" ? "context" : kind === "infrastructure" ? "deployment" : "code")
  );
}

/** Eligible legacy homes, in portable document order. Tagged references never own an element. */
export function placementHomeCandidates(model: Model, elementId: string, kind: string) {
  const homeKind = elementHostKind(kind);
  return model.diagrams.filter(
    (drawing) =>
      drawing.kind === homeKind &&
      drawing.scope?.element !== elementId &&
      drawing.placements.some((item) => item.element === elementId && !item.reference),
  );
}

/** Canonical architectural membership. Legacy files use the first matching depiction. */
export function placementHomeId(model: Model, elementId: string, kind: string): string | undefined {
  return placementHomeCandidates(model, elementId, kind)[0]?.id;
}

/** A mismatched depiction is a reference even if the model has no home for it yet. */
export function isReferencePlacement(
  model: Model,
  drawing: Diagram,
  element: Model["elements"][number],
) {
  if (drawing.kind !== elementHostKind(element.kind)) return true;
  const home = placementHomeId(model, element.id, element.kind);
  return home !== undefined && home !== drawing.id;
}

/** The scoped diagram an element owns, resolved by scope, never by element kind. */
export function childDiagramId(model: Model, elementId: string): string | null {
  const found = model.diagrams.find((d) => d.scope?.element === elementId);
  return found ? found.id : null;
}
/** Explicit scope wins. Old canonical deployment children are recognized only
 * when the id, generated title, and host placement all agree. A genuine root
 * with a colliding id is not a child; ambiguous legacy drawings remain intact. */
export function ownedChildDiagramId(model: Model, elementId: string): string | null {
  const scoped = childDiagramId(model, elementId);
  if (scoped) return scoped;
  const host = model.elements.find(
    (element) => element.id === elementId && element.kind === "node",
  );
  if (!host) return null;
  const legacy = model.diagrams.find((candidate) => candidate.id === "deployment-" + host.id);
  return legacy && legacyDeploymentOwner(model, legacy) === host.id ? legacy.id : null;
}

export function placementOwnerId(model: Model, drawing: Diagram): string | undefined {
  return drawing.scope?.element ?? legacyDeploymentOwner(model, drawing);
}

export function legacyDeploymentOwner(model: Model, drawing: Diagram): string | undefined {
  const prefix = "deployment-";
  if (
    drawing.kind !== "deployment" ||
    drawing.scope ||
    drawing.customTitle ||
    !drawing.id.startsWith(prefix)
  ) {
    return undefined;
  }
  const hostId = drawing.id.slice(prefix.length);
  const host = model.elements.find((element) => element.id === hostId && element.kind === "node");
  if (
    !host ||
    drawing.title !== host.name + childView.node.suffix ||
    childDiagramId(model, host.id) ||
    model.diagrams.some(
      (candidate) =>
        candidate.id !== drawing.id &&
        candidate.kind === "deployment" &&
        !candidate.scope &&
        !candidate.customTitle &&
        candidate.title === drawing.title,
    )
  ) {
    return undefined;
  }
  // A root with that ID and its namesake placed locally is not a legacy child.
  if (drawing.placements.some(({ element }) => element === host.id)) return undefined;
  return placementHomeId(model, host.id, host.kind) ? host.id : undefined;
}

/** The one ownership edge used anywhere the model needs a drawing's parent or owner geometry.
 * Cyclic legacy edges are preserved; tree consumers guard traversal separately. */
export function resolveDrawingScope(model: Model, drawing: Diagram) {
  const ownerId = placementOwnerId(model, drawing);
  const owner = model.elements.find((element) => element.id === ownerId);
  if (!owner) return undefined;
  const parentId = placementHomeId(model, owner.id, owner.kind);
  const parent = parentId !== drawing.id && model.diagrams.find(({ id }) => id === parentId);
  const placement = parent && parent.placements.find(({ element }) => element === owner.id);
  return parent && placement ? { owner, parent, placement } : undefined;
}

export function parentDiagramId(model: Model, diagramId: string): string | null {
  const drawing = model.diagrams.find(({ id }) => id === diagramId);
  return (drawing && resolveDrawingScope(model, drawing)?.parent.id) ?? null;
}

/** Parent placements may be read-only contextual relationship endpoints. */
export function relationshipParentPlacements(
  model: Model,
  drawing: Diagram,
): Diagram["placements"] {
  return resolveDrawingScope(model, drawing)?.parent.placements ?? [];
}
