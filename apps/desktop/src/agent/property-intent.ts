import { z } from "zod";
import {
  depictionBorders,
  depictionIcons,
  drawingFontSizes,
  relationshipLineStyles,
  suppliedThemes,
  type Diagram,
  type Intent,
  type Model,
} from "@archie/model/context";
import {
  appearanceColour,
  appearancePatch,
  arrow,
  arrowLayoutPatch,
  coordinateLimit,
  depictionSize,
  diagramKeyContent,
  diagramNote,
  diagramScopeText,
  drawingPresentation,
  element,
  id,
  instance,
  name,
  noteFormatPatch,
  point,
  relationshipLineStyle,
  step,
  suppliedTheme,
  textAlignment,
  visualGroup,
} from "@archie/model/schema";
import { containerShapes, requireKeys } from "./tools";
import { parentArrow } from "./parent-arrow";
import { messageKinds } from "./sequence-intent";

const identifier = { type: "string", minLength: 1, maxLength: 128 };
const string = { type: "string" };
const bool = { type: "boolean" };
const coordinate = { type: "number", minimum: -coordinateLimit, maximum: coordinateLimit };
const choices = (values: readonly (string | number)[]) => ({ enum: values });
const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
const object = (properties: object, required: string[] = [], minProperties = 0) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
  minProperties,
});
const coordinatePair = object({ x: coordinate, y: coordinate }, ["x", "y"]);
const colour = nullable({ type: "string", pattern: "^#[0-9A-Fa-f]{6}$" });
const alignment = choices(["left", "center", "right"]);
const appearance = {
  fill: colour,
  border: nullable(choices(depictionBorders)),
  icon: nullable(choices(depictionIcons)),
};
const bend = nullable(
  object({ x: coordinate, y: coordinate, free: { const: true } }, ["x", "y", "free"]),
);
const anchor = nullable(
  object(
    {
      side: choices(["top", "right", "bottom", "left"]),
      offset: { type: "number", minimum: 0, maximum: 1 },
    },
    ["side", "offset"],
  ),
);

const describe = <const Action extends string, const Target extends string | null>(
  action: Action,
  target: Target,
  description: string,
  fields: object,
) => ({
  action,
  target,
  description: description + " Supply non-empty patch; omitted fields are preserved.",
  properties: { ...(target ? { [target]: identifier } : {}), patch: object(fields, [], 1) },
  required: target ? [target, "patch"] : ["patch"],
});

export const propertyTools = [
  describe(
    "set_model_properties",
    null,
    "Edit model-wide name, theme, drawing style, font or font size.",
    {
      name: string,
      theme: choices(suppliedThemes),
      style: choices(["clean", "hand-drawn"]),
      font: choices(["sans", "serif", "mono", "draw"]),
      fontSize: choices(drawingFontSizes),
    },
  ),
  describe(
    "set_diagram_properties",
    null,
    "Edit active diagram details or canvas annotations. A null position restores automatic placement.",
    {
      title: string,
      scopeText: string,
      titleBlockVisible: bool,
      titleBlockPosition: nullable(coordinatePair),
      keyVisible: bool,
      key: nullable(
        object(
          {
            explanations: { type: "object", additionalProperties: string },
            notes: { type: "array", items: string, maxItems: 24 },
          },
          ["explanations", "notes"],
        ),
      ),
      keyPosition: nullable(coordinatePair),
    },
  ),
  describe(
    "set_element_properties",
    "elementId",
    "Edit a placed element and/or its active drawing depiction. Name, responsibility, technology and shape are shared; geometry and appearance are local.",
    {
      name: string,
      responsibility: string,
      technology: string,
      shape: choices(containerShapes),
      focal: bool,
      position: coordinatePair,
      alignment,
      size: object(
        {
          width: { type: "number", minimum: 64, maximum: 2048 },
          height: { type: "number", minimum: 48, maximum: 2048 },
        },
        ["width", "height"],
      ),
      ...appearance,
    },
  ),
  describe(
    "set_relationship_properties",
    "arrowId",
    "Edit a relationship's endpoints, label, protocol or parent summary link, or its local geometry and appearance. Null clears an optional override or parent link.",
    {
      source: identifier,
      target: identifier,
      label: string,
      protocol: nullable(string),
      parentArrowId: nullable(identifier),
      route: nullable(choices(["straight", "angled", "curved"])),
      labelPosition: nullable(coordinatePair),
      curve: nullable(coordinatePair),
      bends: nullable(object({ first: bend, second: bend })),
      anchors: nullable(object({ start: anchor, end: anchor })),
      colour,
      lineStyle: nullable(choices(relationshipLineStyles)),
    },
  ),
  describe(
    "set_step_properties",
    "stepId",
    "Edit a diagram-local interaction. before reorders it; null moves it to the end.",
    {
      from: identifier,
      to: identifier,
      label: string,
      before: nullable(identifier),
      messageKind: nullable(choices(messageKinds)),
      guard: nullable(string),
      gateId: nullable(identifier),
    },
  ),
  describe(
    "set_instance_properties",
    "instanceId",
    "Edit deployment instance position, count and appearance. Name, if supplied, renames its shared element.",
    {
      name: string,
      position: coordinatePair,
      count: { type: "integer", minimum: 1, maximum: 1000 },
      fill: colour,
      alignment: nullable(alignment),
    },
  ),
  describe(
    "set_note_properties",
    "noteId",
    "Edit an active diagram's note text, position or appearance.",
    {
      text: string,
      position: coordinatePair,
      alignment: nullable(alignment),
      fill: colour,
      icon: appearance.icon,
    },
  ),
  describe(
    "set_group_properties",
    "groupId",
    "Edit an active diagram's visual group label or replace its placed members.",
    {
      label: string,
      members: { type: "array", minItems: 2, maxItems: 64, uniqueItems: true, items: identifier },
    },
  ),
] as const;
type Action = (typeof propertyTools)[number]["action"];
export type PropertyRoute = `properties.${Action}`;
const toolByRoute = new Map<string, (typeof propertyTools)[number]>(
  propertyTools.map((tool) => [`properties.${tool.action}`, tool]),
);
export const isPropertyRoute = (route: string): route is PropertyRoute => toolByRoute.has(route);

const schemas = {
  set_model_properties: drawingPresentation.extend({
    name: name.optional(),
    theme: suppliedTheme.optional(),
  }),
  set_diagram_properties: z
    .object({
      title: name.optional(),
      scopeText: diagramScopeText.optional(),
      titleBlockVisible: z.boolean().optional(),
      titleBlockPosition: point.nullable().optional(),
      keyVisible: z.boolean().optional(),
      key: diagramKeyContent.nullable().optional(),
      keyPosition: point.nullable().optional(),
    })
    .strict(),
  set_element_properties: element
    .pick({ responsibility: true, technology: true, shape: true })
    .partial()
    .extend({
      name: name.optional(),
      focal: z.boolean().optional(),
      position: point.optional(),
      size: depictionSize.optional(),
      alignment: textAlignment.optional(),
      ...appearancePatch.shape,
    })
    .strict(),
  set_relationship_properties: arrow
    .pick({ source: true, target: true, label: true })
    .partial()
    .extend({
      protocol: arrow.shape.protocol.nullable(),
      parentArrowId: id.nullable().optional(),
      ...arrowLayoutPatch.omit({ label: true }).shape,
      labelPosition: point.nullable().optional(),
      colour: appearanceColour.nullable().optional(),
      lineStyle: relationshipLineStyle.nullable().optional(),
    })
    .strict(),
  set_step_properties: step.omit({ id: true }).partial().extend({
    before: id.nullable().optional(),
    messageKind: step.shape.messageKind.nullable(),
    guard: step.shape.guard.nullable(),
    gateId: id.nullable().optional(),
  }),
  set_instance_properties: z
    .object({
      name: name.optional(),
      position: point.optional(),
      count: instance.shape.count.optional(),
      fill: appearanceColour.nullable().optional(),
      alignment: textAlignment.nullable().optional(),
    })
    .strict(),
  set_note_properties: noteFormatPatch.extend({
    text: diagramNote.shape.text.optional(),
    position: point.optional(),
  }),
  set_group_properties: visualGroup
    .omit({ id: true })
    .partial()
    .extend({
      members: z
        .array(id)
        .min(2)
        .max(64)
        .refine((ids) => new Set(ids).size === ids.length, "Choose distinct members.")
        .optional(),
    }),
} satisfies Record<Action, z.ZodType>;

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw Error(
    "Invalid property patch: " +
      (issue.path.length ? issue.path.join(".") + ": " : "") +
      issue.message,
  );
}
const has = (value: object) => Object.values(value).some((entry) => entry !== undefined);
const local = <T extends { id: string }>(items: readonly T[] | undefined, target: unknown): T => {
  const value = items?.find(({ id }) => id === target);
  if (!value) throw Error("Choose an object on the active drawing.");
  return value;
};

export function propertyIntents(
  route: PropertyRoute,
  args: Record<string, unknown>,
  model: Model,
  diagram: Diagram,
) {
  const tool = toolByRoute.get(route)!;
  requireKeys(args, ["modelId", "diagramId", "revision", "navigationGeneration", ...tool.required]);
  const diagramId = diagram.id;
  const intents: Intent[] = [];
  const raw = args.patch;
  switch (tool.action) {
    case "set_model_properties": {
      const { name, theme, ...presentation } = parse(schemas[tool.action], raw);
      if (name !== undefined) intents.push({ type: "setModelName", name });
      if (theme !== undefined) intents.push({ type: "setModelTheme", theme });
      if (has(presentation)) intents.push({ type: "setModelPresentation", presentation });
      break;
    }
    case "set_diagram_properties": {
      const {
        title,
        scopeText,
        key,
        keyVisible,
        keyPosition,
        titleBlockVisible,
        titleBlockPosition,
      } = parse(schemas[tool.action], raw);
      if (title !== undefined || scopeText !== undefined)
        intents.push({
          type: "setDiagramDetails",
          diagramId,
          title: title ?? diagram.title,
          scopeText: scopeText ?? diagram.scopeText ?? "",
        });
      if (titleBlockVisible !== undefined || titleBlockPosition !== undefined)
        intents.push({
          type: "setDiagramTitleBlock",
          diagramId,
          visible: titleBlockVisible,
          position: titleBlockPosition,
        });
      if (key !== undefined) intents.push({ type: "setDiagramKey", diagramId, key });
      if (keyVisible !== undefined)
        intents.push({ type: "setDiagramKeyVisibility", diagramId, visible: keyVisible });
      if (keyPosition !== undefined)
        intents.push({ type: "setDiagramKeyPosition", diagramId, position: keyPosition });
      break;
    }
    case "set_element_properties": {
      const placement = diagram.placements.find(({ element }) => element === args.elementId);
      const current = local(model.elements, placement?.element);
      if (!placement) throw Error("Choose an element placed on the active drawing.");
      const {
        name,
        responsibility,
        technology,
        shape,
        focal,
        position,
        size,
        alignment,
        ...appearance
      } = parse(schemas[tool.action], raw);
      if (shape !== undefined && current.kind !== "container")
        throw Error("Only a container can change shape kind.");
      if (focal !== undefined && (current.kind !== "system" || diagram.kind !== "context"))
        throw Error("Choose a system on the context drawing to change its focal status.");
      if (has({ name, responsibility, technology, shape, focal, position, size, alignment }))
        intents.push({
          type: "editElement",
          diagramId,
          previousId: current.id,
          element: {
            ...current,
            name: name ?? current.name,
            responsibility: responsibility ?? current.responsibility,
            technology: technology ?? current.technology,
            shape: shape ?? current.shape,
          },
          position: position ?? { x: placement.x, y: placement.y },
          size,
          alignment,
          focal: focal ?? model.focalSystem === current.id,
        });
      if (has(appearance))
        intents.push({
          type: "setDepictionAppearance",
          diagramId,
          elementId: current.id,
          appearance,
        });
      break;
    }
    case "set_relationship_properties": {
      const current = local(
        model.relationships.filter(({ id }) => diagram.relationships.includes(id)),
        args.arrowId,
      );
      const {
        source,
        target,
        label,
        protocol,
        parentArrowId,
        labelPosition,
        colour,
        lineStyle,
        ...layout
      } = parse(schemas[tool.action], raw);
      if (has({ source, target, label, protocol, parentArrowId, labelPosition, ...layout })) {
        const next = {
          ...current,
          source: source ?? current.source,
          target: target ?? current.target,
          label: label ?? current.label,
        };
        if (protocol === null) delete next.protocol;
        else if (protocol !== undefined) next.protocol = protocol;
        const summary = parentArrowId === undefined ? current.parent?.arrow : parentArrowId;
        if (summary === null) delete next.parent;
        else if (
          summary !== undefined &&
          (parentArrowId !== undefined ||
            next.source !== current.source ||
            next.target !== current.target)
        )
          next.parent = parentArrow(model, diagram, next, summary);
        intents.push({
          type: "editArrow",
          diagramId,
          arrow: next,
          layout: { ...layout, label: labelPosition },
        });
      }
      if (has({ colour, lineStyle }))
        intents.push({
          type: "setArrowAppearance",
          diagramId,
          arrowId: current.id,
          colour,
          lineStyle,
        });
      break;
    }
    case "set_step_properties": {
      const current = local(diagram.steps, args.stepId);
      const { before, ...patch } = parse(schemas[tool.action], raw);
      if (has(patch)) {
        if (
          (patch.messageKind !== undefined ||
            patch.guard !== undefined ||
            patch.gateId !== undefined) &&
          diagram.style !== "sequence"
        )
          throw Error("Message kind and guard are only available on sequence drawings.");
        const next = { ...current, ...patch };
        if (next.messageKind === null) delete next.messageKind;
        if (next.guard === null) delete next.guard;
        if (next.gateId === null) delete next.gateId;
        intents.push({ type: "editStep", diagramId, step: step.parse(next) });
      }
      if (before === current.id) throw Error("A step cannot move ahead of itself.");
      if (before !== undefined)
        intents.push({ type: "moveStep", diagramId, stepId: current.id, before });
      break;
    }
    case "set_instance_properties": {
      const current = local(diagram.instances, args.instanceId);
      const { name, position, count, fill, alignment } = parse(schemas[tool.action], raw);
      if (name !== undefined)
        intents.push({
          type: "renameElement",
          diagramId,
          target: { instanceId: current.id },
          name,
        });
      if (has({ count, fill, alignment }))
        intents.push({
          type: "editInstance",
          diagramId,
          instance: {
            ...current,
            count: count ?? current.count,
            fill: fill === null ? undefined : (fill?.toLowerCase() ?? current.fill),
            alignment: alignment === null ? undefined : (alignment ?? current.alignment),
          },
        });
      if (position !== undefined)
        intents.push({ type: "moveInstance", diagramId, instanceId: current.id, position });
      break;
    }
    case "set_note_properties": {
      const current = local(diagram.notes, args.noteId);
      const { text, position, ...format } = parse(schemas[tool.action], raw);
      if (text !== undefined)
        intents.push({ type: "editDiagramNote", diagramId, noteId: current.id, text });
      if (has(format))
        intents.push({ type: "formatDiagramNote", diagramId, noteId: current.id, format });
      if (position !== undefined)
        intents.push({ type: "moveDiagramNote", diagramId, noteId: current.id, position });
      break;
    }
    case "set_group_properties": {
      const current = local(diagram.visualGroups, args.groupId);
      const patch = parse(schemas[tool.action], raw);
      if (has(patch))
        intents.push({ type: "editVisualGroup", diagramId, group: { ...current, ...patch } });
      break;
    }
  }
  if (!intents.length) throw Error("Supply at least one supported property.");
  const label = "Edit " + tool.action.slice(4, -11) + " properties";
  return { intents, label, details: tool.target ? { [tool.target]: args[tool.target] } : {} };
}
