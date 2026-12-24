import {
  placementOwnerId,
  resolveDrawingScope,
  suggestedId,
  type Diagram,
  type Element,
  type Intent,
  type Model,
} from "@archie/model/context";
import { point } from "@archie/model/schema";
import { boundedText, requireKeys } from "./tools";
import { parentArrow } from "./parent-arrow";

import { isSequenceAuthoringTool, sequenceAuthoringTools, sequenceIntent } from "./sequence-intent";

const id = { type: "string", minLength: 1, maxLength: 128 } as const;
const name = { type: "string", minLength: 1, maxLength: 140 } as const;
const detail = { type: "string", maxLength: 16384 } as const;
const coordinate = { type: "number", minimum: -1000000, maximum: 1000000 } as const;
const positionFields = { x: coordinate, y: coordinate };
const codeKinds = ["class", "interface", "function", "type", "table"] as const;
const cardFields = { name, responsibility: detail, ...positionFields };
const endpoints = { source: id, target: id, label: detail };
const endpointFields = ["source", "target", "label"];

export const newAuthoringTools = [
  ...sequenceAuthoringTools,
  {
    action: "add_code_construct",
    description: "Add a class, interface, function, type or table to the active code drawing.",
    properties: { kind: { type: "string", enum: codeKinds }, ...cardFields },
    required: ["kind", "name", "x", "y"],
  },
  {
    action: "add_infrastructure_node",
    description: "Add infrastructure to the active deployment drawing, without a child drawing.",
    properties: { ...cardFields, technology: { type: "string", maxLength: 4096 } },
    required: ["name", "x", "y"],
  },
  {
    action: "place_element",
    description:
      "Place an existing element without changing its home. Deployment creates an instance; count defaults to one.",
    properties: {
      elementId: id,
      ...positionFields,
      count: { type: "integer", minimum: 1, maximum: 1000 },
    },
    required: ["elementId", "x", "y"],
  },
  {
    action: "add_relationship",
    description:
      "Author a new arrow on the active structural drawing. Use element IDs of local cards, local deployment instances, or immediate-parent context. Optionally link it to a matching parent summary with parentArrowId. This does not change the parent drawing.",
    properties: { ...endpoints, protocol: { type: "string", maxLength: 4096 }, parentArrowId: id },
    required: endpointFields,
  },
  {
    action: "add_interaction",
    description:
      "Append an interaction between two placed participants on a sequence or numbered diagram.",
    properties: endpoints,
    required: endpointFields,
  },
  {
    action: "add_visual_group",
    description: "Group two or more ungrouped local cards on a structural drawing.",
    properties: {
      label: { type: "string", minLength: 1, maxLength: 96 },
      elementIds: { type: "array", items: id, minItems: 2, maxItems: 64, uniqueItems: true },
    },
    required: ["label", "elementIds"],
  },
] as const satisfies readonly {
  action: string;
  description: string;
  properties: object;
  required: readonly string[];
}[];

const scope = ["modelId", "diagramId", "revision", "navigationGeneration"];
type Plan = { intent: Intent; details: object };
const position = ({ x, y }: Record<string, unknown>) => point.parse({ x, y });
function diagramText(value: unknown, max: number) {
  // Preserve authored code signatures, column lists, and other multiline details.
  if (typeof value !== "string" || value.length > max || value.includes("\u0000"))
    throw Error("Enter valid diagram text.");
  return value.trim();
}
const placed = (diagram: Diagram, id: unknown): id is string =>
  typeof id === "string" && diagram.placements.some((placement) => placement.element === id);

function addCard(
  model: Model,
  diagram: Diagram,
  args: Record<string, unknown>,
  kind: Element["kind"],
): Plan {
  const title = boundedText(args.name, 140);
  const elementId = suggestedId(model, title);
  const element: Element = {
    id: elementId,
    kind,
    name: title,
    responsibility: diagramText(args.responsibility ?? "", 16384),
    ...(args.technology === undefined ? {} : { technology: diagramText(args.technology, 4096) }),
  };
  return {
    intent: {
      type: "addElement",
      diagramId: diagram.id,
      element,
      position: position(args),
      focal: false,
    },
    details: { elementId },
  };
}

export function extraDrawingIntent(
  action: string,
  args: Record<string, unknown>,
  model: Model,
  diagram: Diagram,
): Plan {
  const diagramId = diagram.id;
  if (isSequenceAuthoringTool(action)) return sequenceIntent(action, args, diagram);
  switch (action) {
    case "add_code_construct": {
      requireKeys(args, [...scope, "kind", "name", "responsibility", "x", "y"]);
      const kind = codeKinds.find((candidate) => candidate === args.kind);
      if (diagram.kind !== "code" || !kind)
        throw Error("Choose a code construct on the active code drawing.");
      return addCard(model, diagram, args, kind);
    }
    case "add_infrastructure_node": {
      requireKeys(args, [...scope, "name", "responsibility", "technology", "x", "y"]);
      if (diagram.kind !== "deployment") throw Error("Open a deployment drawing first.");
      return addCard(model, diagram, args, "infrastructure");
    }
    case "place_element": {
      requireKeys(args, [...scope, "elementId", "x", "y", "count"]);
      const element = model.elements.find((item) => item.id === args.elementId);
      if (!element || diagram.kind === "context" || element.id === placementOwnerId(model, diagram))
        throw Error("Choose an existing model element that can be placed on this drawing.");
      const coordinates = position(args);
      if (diagram.kind === "deployment") {
        const count = args.count ?? 1;
        if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 1000)
          throw Error("Choose a whole replica count from 1 to 1000.");
        const instance = {
          id: suggestedId(model, element.name + " instance"),
          element: element.id,
          count,
          ...coordinates,
        };
        return {
          intent: { type: "addInstance", diagramId, instance },
          details: { instanceId: instance.id, elementId: element.id },
        };
      }
      if (args.count !== undefined) throw Error("Replica count is only for deployment instances.");
      if (placed(diagram, element.id))
        throw Error("The element is already placed on this drawing.");
      return {
        intent: { type: "placeExisting", diagramId, elementId: element.id, position: coordinates },
        details: { elementId: element.id },
      };
    }
    case "add_relationship": {
      requireKeys(args, [...scope, ...endpointFields, "protocol", "parentArrowId"]);
      const drawingScope = resolveDrawingScope(model, diagram);
      const local = new Set([
        ...diagram.placements.map(({ element }) => element),
        ...(diagram.instances ?? []).map(({ element }) => element),
      ]);
      // An independently authored child relationship makes its immediate-parent
      // counterpart visible without inventing another model element or parent arrow.
      const parent = new Set(
        drawingScope?.parent.placements
          .map(({ element }) => element)
          .filter((element) => element !== drawingScope.owner.id),
      );
      const anchor = (value: unknown): value is string =>
        typeof value === "string" && (local.has(value) || parent.has(value));
      const { source, target } = args;
      if (diagram.kind === "dynamic" || !anchor(source) || !anchor(target) || source === target)
        throw Error("Choose two different endpoints on this or its immediate parent drawing.");
      const label = diagramText(args.label, 16384);
      const protocol = args.protocol === undefined ? "" : diagramText(args.protocol, 4096);
      const arrow = {
        id: suggestedId(model, label || "arrow"),
        source,
        target,
        label,
        ...(protocol ? { protocol } : {}),
      };
      return {
        intent: {
          type: "addArrow",
          diagramId,
          arrow:
            args.parentArrowId === undefined
              ? arrow
              : {
                  ...arrow,
                  parent: parentArrow(model, diagram, arrow, args.parentArrowId),
                },
        },
        details: { arrowId: arrow.id },
      };
    }
    case "add_interaction": {
      requireKeys(args, [...scope, ...endpointFields]);
      const { source, target } = args;
      if (
        diagram.kind !== "dynamic" ||
        !placed(diagram, source) ||
        !placed(diagram, target) ||
        source === target
      )
        throw Error("Choose two different participants placed on the active dynamic drawing.");
      const label = diagramText(args.label, 16384);
      const step = { id: suggestedId(model, label || "step"), from: source, to: target, label };
      return { intent: { type: "addStep", diagramId, step }, details: { stepId: step.id } };
    }
    case "add_visual_group": {
      requireKeys(args, [...scope, "label", "elementIds"]);
      const { elementIds } = args;
      const grouped = new Set(diagram.visualGroups?.flatMap(({ members }) => members));
      if (
        diagram.kind === "dynamic" ||
        !Array.isArray(elementIds) ||
        elementIds.length < 2 ||
        elementIds.length > 64 ||
        new Set(elementIds).size !== elementIds.length ||
        !elementIds.every((item): item is string => placed(diagram, item) && !grouped.has(item))
      )
        throw Error("Choose 2–64 different ungrouped cards on the active structural drawing.");
      const label = boundedText(args.label, 96);
      const group = { id: suggestedId(model, label), label, members: elementIds };
      return {
        intent: { type: "addVisualGroup", diagramId, group },
        details: { groupId: group.id },
      };
    }
    default:
      throw Error("Unknown Archie authoring tool.");
  }
}
