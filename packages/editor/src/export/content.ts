import type { Diagram } from "@archie/model/context";

/** Authoring scaffolds, inherited parent context and metadata alone are not drawings. */
export function hasExportContent(drawing: Diagram): boolean {
  return Boolean(
    drawing.placements.length ||
    drawing.relationships.length ||
    drawing.instances?.length ||
    drawing.steps?.length ||
    drawing.notes?.length ||
    drawing.visualGroups?.length,
  );
}
