import { breadcrumbTrail, placementOwnerId } from "@archie/model/context";
import type { DeletionImpact } from "@archie/model/deletion";

import type { Diagram, Model } from "@archie/model/context";

export const containerShapes = ["box", "cylinder", "browser", "shell", "folder", "bucket"] as const;

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

export function boundedText(value: unknown, max: number, allowEmpty = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!allowEmpty && !value.trim()) ||
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    throw Error("Enter valid text.");
  return value.trim();
}

export function requireKeys(args: Record<string, unknown>, keys: string[]) {
  if (Object.keys(args).some((key) => !keys.includes(key)))
    throw Error("Unexpected tool argument.");
}

export function diagramBrief(diagram: Diagram) {
  return { id: diagram.id, kind: diagram.kind, title: diagram.title, scope: diagram.scope ?? null };
}

export function describeDiagram(model: Model, diagram: Diagram) {
  const ids = new Set(diagram.placements.map((placement) => placement.element));
  const relationships = model.relationships.filter((item) =>
    diagram.relationships.includes(item.id),
  );
  for (const { source, target } of relationships) {
    ids.add(source);
    ids.add(target);
  }
  for (const instance of diagram.instances ?? []) ids.add(instance.element);
  const ownership = model.elements.find((element) => element.id === diagram.scope?.element) ?? null;
  return {
    diagram,
    owner: ownership,
    elements: model.elements.filter((element) => ids.has(element.id)),
    relationships,
  };
}

/** Presentation context only. The review authority still signs the unmodified impact. */
export function deploymentImpactPaths(model: Model, impact: DeletionImpact) {
  return impact.views.flatMap((view) => {
    if (!view.instances.length) return [];
    const drawing = model.diagrams.find((item) => item.id === view.id);
    if (drawing?.kind !== "deployment") return [];
    const trail = breadcrumbTrail(model, view.id);
    const environment = trail[0];
    if (!environment || placementOwnerId(model, environment)) return [];
    return [{ drawingId: view.id, path: trail.map(({ id, title }) => ({ id, title })) }];
  });
}
