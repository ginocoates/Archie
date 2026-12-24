import {
  placementOwnerId,
  suggestedId,
  type Diagram,
  type Element,
  type Intent,
  type Model,
} from "@archie/model/context";
import { depictionSize, step as stepSchema } from "@archie/model/schema";
import { extraDrawingIntent } from "./authoring-gaps";
import { boundedText, containerShapes, requireKeys } from "./tools";

import type { DrawingToolRoute } from "./tool-catalog";

const base = ["modelId", "diagramId", "revision", "navigationGeneration"];
const position = ({ x, y }: Record<string, unknown>) => {
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    Math.abs(x) > 200000 ||
    Math.abs(y) > 200000
  )
    throw Error("Choose valid drawing coordinates.");
  return { x, y };
};
type Planned = { intent: Intent; details: object };
const structuralCards = {
  "drawing.add_system": ["system", "context"],
  "drawing.add_person": ["person", "context"],
  "drawing.add_container": ["container", "container"],
  "drawing.add_component": ["component", "component"],
  "drawing.add_class": ["class", "code"],
  "drawing.add_deployment_node": ["node", "deployment"],
} as const;
const placed = (diagram: Diagram, id: unknown): id is string =>
  typeof id === "string" && diagram.placements.some((item) => item.element === id);

export function drawingIntent(
  name: DrawingToolRoute,
  args: Record<string, unknown>,
  model: Model,
  diagram: Diagram,
): Planned {
  const diagramId = diagram.id;
  switch (name) {
    case "drawing.add_system":
    case "drawing.add_person":
    case "drawing.add_container":
    case "drawing.add_component":
    case "drawing.add_class":
    case "drawing.add_deployment_node": {
      const [kind, view] = structuralCards[name];
      const dimensionKeys = kind === "container" ? ["width", "height"] : [];
      const technologyKeys = kind === "container" || kind === "component" ? ["technology"] : [];
      requireKeys(args, [
        ...base,
        "name",
        "responsibility",
        "x",
        "y",
        ...dimensionKeys,
        ...technologyKeys,
        ...(kind === "system" ? ["focal"] : []),
        ...(kind === "container" ? ["shape"] : []),
      ]);
      if (args.focal !== undefined && typeof args.focal !== "boolean")
        throw Error("Focal must be true or false.");
      const shape = containerShapes.find((candidate) => candidate === args.shape);
      if (args.shape !== undefined && !shape) throw Error("Choose a supported container shape.");
      const technology =
        args.technology === undefined ? "" : boundedText(args.technology, 160, true);
      if (diagram.kind !== view)
        throw Error("Select the corresponding structural drawing before placing this card.");
      const title = boundedText(args.name, 140);
      const element: Element = {
        id: suggestedId(model, title),
        name: title,
        kind,
        responsibility: boundedText(args.responsibility ?? "", 800, true),
        ...(shape ? { shape } : {}),
        ...(technology ? { technology } : {}),
      };
      const { width, height } = args;
      let size;
      if (width !== undefined || height !== undefined) {
        const parsed = depictionSize.safeParse({ width, height });
        if (!parsed.success)
          throw Error("Supply a width and height within the container depiction limits.");
        size = parsed.data;
      }
      return {
        intent: {
          type: "addElement",
          diagramId,
          element,
          position: position(args),
          size,
          focal: args.focal === true,
        },
        details: { elementId: element.id, ...(kind === "system" ? { systemId: element.id } : {}) },
      };
    }
    case "drawing.add_arrow": {
      requireKeys(args, [...base, "source", "target", "label", "protocol"]);
      const { source, target } = args;
      if (
        !["context", "container", "component", "code", "landscape", "deployment"].includes(
          diagram.kind,
        ) ||
        !placed(diagram, source) ||
        !placed(diagram, target) ||
        source === target
      )
        throw Error("Choose two different cards on the active structural drawing.");
      let label = boundedText(args.label, 160);
      if (diagram.kind === "component" || diagram.kind === "code") {
        const from = model.elements.find((item) => item.id === source)?.kind;
        const to = model.elements.find((item) => item.id === target)?.kind;
        if (diagram.kind === "component" && (from !== "component" || to !== "component"))
          throw Error("Connect two components on the active component drawing.");
        if (diagram.kind === "code") {
          if (from !== "class" || to !== "interface" || label.toLowerCase() !== "implements")
            throw Error(
              "On a code drawing, connect a class to an interface with an Implements arrow.",
            );
          label = "Implements";
        }
      }
      const protocol = args.protocol === undefined ? "" : boundedText(args.protocol, 160, true);
      const arrow = {
        id: suggestedId(model, label),
        source,
        target,
        label,
        ...(protocol ? { protocol } : {}),
      };
      return { intent: { type: "addArrow", diagramId, arrow }, details: { arrowId: arrow.id } };
    }
    case "drawing.place_landscape_system": {
      requireKeys(args, [...base, "elementId", "x", "y"]);
      const system = model.elements.find(
        (element) => element.id === args.elementId && element.kind === "system",
      );
      if (diagram.kind !== "landscape" || !system || placed(diagram, system.id))
        throw Error("Choose a shared system not already on the active landscape.");
      return {
        intent: {
          type: "placeExisting",
          diagramId,
          elementId: system.id,
          position: position(args),
        },
        details: { elementId: system.id },
      };
    }
    case "drawing.place_sequence_participant": {
      requireKeys(args, [...base, "elementId", "x", "y"]);
      const participant = model.elements.find(
        (element) =>
          element.id === args.elementId &&
          (element.kind === "person" ||
            element.kind === "system" ||
            element.kind === "container" ||
            element.kind === "component"),
      );
      if (
        diagram.kind !== "dynamic" ||
        diagram.style !== "sequence" ||
        !participant ||
        placed(diagram, participant.id)
      )
        throw Error("Choose a shared participant not already placed on the active sequence.");
      return {
        intent: {
          type: "placeExisting",
          diagramId,
          elementId: participant.id,
          position: position(args),
        },
        details: { elementId: participant.id },
      };
    }
    case "drawing.add_sequence_message": {
      requireKeys(args, [...base, "source", "target", "label", "messageKind", "guard", "gateId"]);
      const { source, target, messageKind, guard, gateId } = args;
      if (
        diagram.kind !== "dynamic" ||
        diagram.style !== "sequence" ||
        !placed(diagram, source) ||
        !placed(diagram, target) ||
        (source === target) !==
          (messageKind === "self" || messageKind === "found" || messageKind === "lost")
      )
        throw Error("Choose valid placed lifelines for this message kind on the active sequence.");
      const label = boundedText(args.label, 160);
      const step = stepSchema.parse({
        id: suggestedId(model, label),
        from: source,
        to: target,
        label,
        messageKind,
        guard,
        gateId,
      });
      return { intent: { type: "addStep", diagramId, step }, details: { stepId: step.id } };
    }
    case "drawing.place_deployment_instance": {
      requireKeys(args, [...base, "hostElementId", "elementId", "count", "x", "y"]);
      const { hostElementId, count } = args;
      if (
        diagram.kind !== "deployment" ||
        typeof hostElementId !== "string" ||
        placementOwnerId(model, diagram) !== hostElementId ||
        !model.elements.some((element) => element.id === hostElementId && element.kind === "node")
      )
        throw Error("Open the deployment drawing for the named host.");
      const application = model.elements.find(
        (element) => element.id === args.elementId && element.kind === "container",
      );
      if (!application) throw Error("Choose an application container from this model.");
      if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 1000)
        throw Error("Choose a whole replica count from 1 to 1000.");
      const instance = {
        id: suggestedId(model, application.name + " instance"),
        element: application.id,
        count,
        ...position(args),
      };
      return {
        intent: { type: "addInstance", diagramId, instance },
        details: { instanceId: instance.id },
      };
    }
    case "drawing.set_arrow_layout": {
      requireKeys(args, [...base, "arrowId", "route", "labelX", "labelY"]);
      const route = args.route;
      const arrow = model.relationships.find((item) => item.id === args.arrowId);
      if (
        !arrow ||
        !diagram.relationships.includes(arrow.id) ||
        (route !== "straight" && route !== "angled" && route !== "curved")
      )
        throw Error("Choose a visible relationship and a supported route.");
      const label = position({ x: args.labelX, y: args.labelY });
      return {
        intent: { type: "editArrow", diagramId, arrow, layout: { route, label } },
        details: { arrowId: arrow.id },
      };
    }
    case "drawing.add_note": {
      requireKeys(args, [...base, "text", "x", "y"]);
      const text = boundedText(args.text, 1024);
      const note = { id: suggestedId(model, "note " + text), text, ...position(args) };
      return { intent: { type: "addDiagramNote", diagramId, note }, details: { noteId: note.id } };
    }
    case "drawing.move_visual_group": {
      requireKeys(args, [...base, "groupId", "dx", "dy"]);
      const group = diagram.visualGroups?.find((item) => item.id === args.groupId);
      if (!group) throw Error("Choose a visual group on the active drawing.");
      const delta = position({ x: args.dx, y: args.dy });
      return {
        intent: { type: "moveVisualGroup", diagramId, groupId: group.id, delta },
        details: { groupId: group.id },
      };
    }
    case "drawing.align_top": {
      requireKeys(args, [...base, "elementIds"]);
      const ids = args.elementIds;
      if (
        !Array.isArray(ids) ||
        ids.length < 2 ||
        ids.length > 64 ||
        new Set(ids).size !== ids.length ||
        !ids.every(
          (id): id is string =>
            placed(diagram, id) &&
            model.elements.some((element) => element.id === id && element.kind === "container"),
        )
      )
        throw Error("Choose 2–64 different containers on the active drawing.");
      return {
        intent: {
          type: "layoutSelection",
          diagramId,
          elements: ids,
          layout: { type: "align-top" },
        },
        details: { elementIds: ids },
      };
    }
    case "drawing.rename_element": {
      requireKeys(args, [...base, "elementId", "name"]);
      const placement = diagram.placements.find((item) => item.element === args.elementId);
      const element = model.elements.find((item) => item.id === args.elementId);
      if (!placement || !element) throw Error("That element is not placed on the active drawing.");
      const title = boundedText(args.name, 140);
      if (title === element.name.trim()) throw Error("The element already has that name.");
      return {
        intent: {
          type: "editElement",
          diagramId,
          previousId: element.id,
          element: { ...element, name: title },
          position: { x: placement.x, y: placement.y },
          focal: model.focalSystem === element.id,
        },
        details: { elementId: element.id },
      };
    }
    case "drawing.move_element": {
      requireKeys(args, [...base, "elementId", "x", "y"]);
      if (!placed(diagram, args.elementId))
        throw Error("That element is not placed on the active drawing.");
      return {
        intent: {
          type: "moveElement",
          diagramId,
          elementId: args.elementId,
          position: position(args),
        },
        details: { elementId: args.elementId },
      };
    }
    default:
      return extraDrawingIntent(name.slice("drawing.".length), args, model, diagram);
  }
}
