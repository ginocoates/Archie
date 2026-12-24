import type { Diagram, Element, Model, RelationshipLineStyle } from "@archie/model/context";
import type { buildScene } from "./scene";

export type LintRule =
  | "diagram-title"
  | "diagram-scope"
  | "element-name"
  | "element-responsibility"
  | "element-technology"
  | "relationship-label"
  | "relationship-protocol"
  | "interaction-label"
  | "line-convention";

export type LintFinding = {
  diagramId: string;
  rule: LintRule;
  targetId: string;
  target: string;
  message: string;
};

type LintScene = Pick<
  ReturnType<typeof buildScene>,
  "cards" | "instanceCards" | "edges" | "stepEdges"
>;
const blank = (value: string | undefined) => !value?.trim();
const label = (item: Element | undefined, id: string) => item?.name.trim() || id;

export function lintDiagram(model: Model, drawing: Diagram, scene: LintScene): LintFinding[] {
  const result: LintFinding[] = [];
  const add = (rule: LintRule, targetId: string, target: string, message: string) =>
    result.push({ diagramId: drawing.id, rule, targetId, target, message });
  const elements = new Map(model.elements.map((item) => [item.id, item]));
  const owner = drawing.scope && elements.get(drawing.scope.element);
  const ownerName = owner ? label(owner, owner.id) : "";
  const drawingName = drawing.title.trim() || ownerName || drawing.id;
  const drawingTarget =
    ownerName && !drawingName.includes(ownerName) ? `${drawingName} (${ownerName})` : drawingName;
  if (blank(drawing.title)) add("diagram-title", drawing.id, drawingTarget, "Add a diagram title.");
  if (blank(drawing.scopeText))
    add("diagram-scope", drawing.id, drawingTarget, "Describe the diagram’s scope.");

  const depicted = new Map(
    [...scene.cards, ...scene.instanceCards].map(({ item }) => [item.id, item]),
  );
  for (const [id, item] of depicted) {
    const name = item.name.trim();
    const target = name ? `${name} (${id})` : id;
    if (!name) add("element-name", id, target, "Add an element name.");
    if (blank(item.responsibility))
      add("element-responsibility", id, target, "Describe its responsibility.");
    if ((item.kind === "container" || item.kind === "component") && blank(item.technology))
      add("element-technology", id, target, "Describe its technology or mark it undecided.");
  }

  const endpoint = (id: string) => label(elements.get(id), id);
  const styles = new Set<RelationshipLineStyle>();
  const layouts = new Map((drawing.arrowLayouts ?? []).map((layout) => [layout.arrow, layout]));
  for (const { arrow } of scene.edges) {
    const target = `${endpoint(arrow.source)} to ${endpoint(arrow.target)} (${arrow.id})`;
    if (blank(arrow.label))
      add("relationship-label", arrow.id, target, "Add a relationship label.");
    if (
      drawing.kind === "container" &&
      arrow.source !== arrow.target &&
      elements.get(arrow.source)?.kind === "container" &&
      elements.get(arrow.target)?.kind === "container" &&
      blank(arrow.protocol)
    )
      add(
        "relationship-protocol",
        arrow.id,
        target,
        "Describe the communication mechanism or mark it undecided.",
      );
    const explicit = layouts.get(arrow.id)?.lineStyle;
    if (explicit) styles.add(explicit);
  }
  for (const { step, number } of scene.stepEdges) {
    if (blank(step.label)) {
      add(
        "interaction-label",
        step.id,
        `Step ${number}: ${endpoint(step.from)} to ${endpoint(step.to)} (${step.id})`,
        "Add an interaction label.",
      );
    }
  }

  for (const style of styles) {
    const notationKey = `relationship-${style}` as const;
    if (blank(drawing.key?.explanations[notationKey]))
      add(
        "line-convention",
        notationKey,
        drawingName + " diagram key",
        `Explain the ${style} relationship line.`,
      );
  }
  return result;
}
