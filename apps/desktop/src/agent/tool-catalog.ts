import { messageKinds } from "./sequence-intent";
import { depictionSizeLimits } from "@archie/model/context";
import { containerShapes } from "./tools";
import { propertyTools } from "./property-intent";
import { newAuthoringTools } from "./authoring-gaps";

const text = { type: "string", minLength: 1, maxLength: 140 } as const;
const id = { type: "string", minLength: 1, maxLength: 128 } as const;
const nonnegative = { type: "integer", minimum: 0 } as const;
const coordinate = { type: "number", minimum: -200000, maximum: 200000 } as const;
type AccessMode = "read" | "mutation";
const spec = <const Name extends string, const Route extends string, const Mode extends AccessMode>(
  name: Name,
  mode: Mode,
  route: Route,
  description: string,
  properties: object,
  required: string[] = [],
) => ({
  mode,
  route,
  public: {
    name,
    description,
    inputSchema: { type: "object", properties, required, additionalProperties: false },
  },
});

// Drawing tools share the mutation gate. Keep the action and its public name
// tied together without re-declaring either in discovery or classification.
const drawingSpec = <const Action extends string>(
  action: Action,
  description: string,
  properties: object,
  required: string[],
) =>
  spec(
    `archie_${action}` as const,
    "mutation",
    `drawing.${action}` as const,
    description,
    properties,
    required,
  );

const mutationIdentity = {
  inspectionId: id,
  requestId: { type: "string", pattern: "^[a-zA-Z0-9._:-]{1,96}$" },
};
const drawing = {
  ...mutationIdentity,
  modelId: id,
  diagramId: id,
  revision: nonnegative,
  navigationGeneration: nonnegative,
};
const drawingRequired = [
  "inspectionId",
  "modelId",
  "diagramId",
  "revision",
  "navigationGeneration",
] as const;
const placement = {
  ...drawing,
  name: text,
  responsibility: { type: "string", maxLength: 800 },
  x: coordinate,
  y: coordinate,
};
const dimension = (kind: "width" | "height") => ({
  type: "number",
  minimum: depictionSizeLimits[kind].min,
  maximum: depictionSizeLimits[kind].max,
});
const metadataText = { type: "string", maxLength: 160 };
const placementRequired = [...drawingRequired, "name", "x", "y"];

const catalog = [
  spec(
    "archie_inspect",
    "read",
    "inspectModel",
    "Inspect the approved model and the active drawing. Does not navigate.",
    {
      modelId: id,
    },
  ),
  spec(
    "archie_inspect_diagram",
    "read",
    "inspectDiagram",
    "Read a drawing of the approved model without activating it.",
    { modelId: id, diagramId: id },
    ["modelId", "diagramId"],
  ),
  spec(
    "archie_create_model",
    "mutation",
    "createModel",
    "Create the first model when approval was given with no model open.",
    { name: text, ...mutationIdentity },
    ["name", "inspectionId"],
  ),
  drawingSpec(
    "add_system",
    "Add a system to the active context at the inspected revision.",
    { ...placement, focal: { type: "boolean" } },
    placementRequired,
  ),
  drawingSpec(
    "add_person",
    "Add a person to the active context at the inspected revision.",
    placement,
    placementRequired,
  ),
  drawingSpec(
    "add_arrow",
    "Connect placed cards on the active structural, landscape or deployment drawing. On code views use Implements from a class to an interface.",
    {
      ...drawing,
      source: id,
      target: id,
      label: text,
      protocol: metadataText,
    },
    [...drawingRequired, "source", "target", "label"],
  ),
  drawingSpec(
    "move_element",
    "Move an existing placement in the active drawing.",
    {
      ...drawing,
      elementId: id,
      x: coordinate,
      y: coordinate,
    },
    [...drawingRequired, "elementId", "x", "y"],
  ),
  spec(
    "archie_activate_diagram",
    "mutation",
    "activateDiagram",
    "Activate an existing drawing when the architect permits it.",
    {
      ...drawing,
      targetDiagramId: id,
    },
    [...drawingRequired, "targetDiagramId"],
  ),
  spec(
    "archie_create_sequence",
    "mutation",
    "createSequence",
    "Create and open a sequence diagram while the architect is following.",
    {
      ...drawing,
      title: text,
    },
    [...drawingRequired, "title"],
  ),
  drawingSpec(
    "add_container",
    "Place a container in the active system container drawing. Supply both or neither of width and height.",
    {
      ...placement,
      width: dimension("width"),
      height: dimension("height"),
      technology: metadataText,
      shape: { type: "string", enum: containerShapes },
    },
    placementRequired,
  ),
  drawingSpec(
    "rename_element",
    "Rename an active placement without changing its identity or position.",
    {
      ...drawing,
      elementId: id,
      name: text,
    },
    [...drawingRequired, "elementId", "name"],
  ),
  drawingSpec(
    "add_component",
    "Place a component on its active component drawing.",
    { ...placement, technology: metadataText },
    placementRequired,
  ),
  drawingSpec(
    "add_class",
    "Place a class on the active code drawing; no repository needed.",
    placement,
    placementRequired,
  ),
  drawingSpec(
    "place_landscape_system",
    "Place an existing system on the active landscape without making a new model element.",
    { ...drawing, elementId: id, x: coordinate, y: coordinate },
    [...drawingRequired, "elementId", "x", "y"],
  ),
  drawingSpec(
    "add_sequence_message",
    "Append a typed message on the active sequence. Self, found and lost use the one known lifeline ID for both source and target.",
    {
      ...drawing,
      source: id,
      target: id,
      label: { type: "string", minLength: 1, maxLength: 160 },
      messageKind: { enum: messageKinds },
      guard: { type: "string", minLength: 1, maxLength: 4096 },
      gateId: id,
    },
    [...drawingRequired, "source", "target", "label"],
  ),
  drawingSpec(
    "place_deployment_instance",
    "Place one application container instance with a replica count in the active host deployment drawing.",
    {
      ...drawing,
      hostElementId: id,
      elementId: id,
      count: { type: "integer", minimum: 1, maximum: 1000 },
      x: coordinate,
      y: coordinate,
    },
    [...drawingRequired, "hostElementId", "elementId", "count", "x", "y"],
  ),
  spec(
    "archie_preview_model_deletion",
    "read",
    "previewDeletion",
    "Review the full impact of deleting a placed element from the model. Does not change the model.",
    {
      inspectionId: id,
      modelId: id,
      diagramId: id,
      revision: nonnegative,
      navigationGeneration: nonnegative,
      elementId: id,
    },
    [...drawingRequired, "elementId"],
  ),
  spec(
    "archie_confirm_model_deletion",
    "mutation",
    "confirmDeletion",
    "Delete the exact element and dependent content reviewed in the current model-wide deletion preview.",
    { ...drawing, token: id },
    [...drawingRequired, "token"],
  ),
  drawingSpec(
    "set_arrow_layout",
    "Set the route and label centre of an arrow on the active drawing without changing its relationship.",
    {
      ...drawing,
      arrowId: id,
      route: { enum: ["straight", "angled", "curved"] },
      labelX: coordinate,
      labelY: coordinate,
    },
    [...drawingRequired, "arrowId", "route", "labelX", "labelY"],
  ),
  drawingSpec(
    "add_note",
    "Place a note on the active drawing at canvas coordinates.",
    {
      ...drawing,
      text: { type: "string", minLength: 1, maxLength: 1024 },
      x: coordinate,
      y: coordinate,
    },
    [...drawingRequired, "text", "x", "y"],
  ),
  drawingSpec(
    "move_visual_group",
    "Move the members of one active visual group together without changing membership.",
    { ...drawing, groupId: id, dx: coordinate, dy: coordinate },
    [...drawingRequired, "groupId", "dx", "dy"],
  ),
  drawingSpec(
    "align_top",
    "Align the visible fill tops of 2–64 placed containers in one edit.",
    {
      ...drawing,
      elementIds: { type: "array", minItems: 2, maxItems: 64, uniqueItems: true, items: id },
    },
    [...drawingRequired, "elementIds"],
  ),
  spec(
    "archie_inspect_geometry",
    "read",
    "geometry",
    "Read the active committed, resting frame's canvas-space geometry and painted text bounds.",
    { modelId: id, diagramId: id },
    ["modelId", "diagramId"],
  ),
  spec(
    "archie_inspect_lint",
    "read",
    "lint",
    "Read the same active-drawing lint findings as the architect.",
    { modelId: id, diagramId: id },
    ["modelId", "diagramId"],
  ),
  spec(
    "archie_create_landscape",
    "mutation",
    "createLandscape",
    "Create and open a landscape while the architect is following.",
    { ...drawing, title: text },
    [...drawingRequired, "title"],
  ),
  spec(
    "archie_create_deployment",
    "mutation",
    "createDeployment",
    "Create and open a deployment environment while the architect is following.",
    { ...drawing, title: text },
    [...drawingRequired, "title"],
  ),
  drawingSpec(
    "add_deployment_node",
    "Place a new node in the active deployment drawing; its child drawing is created automatically.",
    placement,
    placementRequired,
  ),
  drawingSpec(
    "place_sequence_participant",
    "Place an existing model element as a lifeline on the active sequence.",
    { ...drawing, elementId: id, x: coordinate, y: coordinate },
    [...drawingRequired, "elementId", "x", "y"],
  ),
  ...propertyTools.map(({ action, description, properties, required }) =>
    spec(
      `archie_${action}` as const,
      "mutation",
      `properties.${action}` as const,
      description,
      { ...drawing, ...properties },
      [...drawingRequired, ...required],
    ),
  ),
  ...newAuthoringTools.map(({ action, description, properties, required }) =>
    drawingSpec(action, description, { ...drawing, ...properties }, [
      ...drawingRequired,
      ...required,
    ]),
  ),
  spec(
    "archie_create_numbered",
    "mutation",
    "createNumbered",
    "Create and open a numbered interaction diagram while following.",
    { ...drawing, title: text },
    [...drawingRequired, "title"],
  ),
  spec(
    "archie_screenshot",
    "read",
    "screenshot",
    "Return a PNG of the complete active drawing as MCP image content. Shows committed layout without menus, panels or other desktop content. Does not save, export to disk or navigate.",
    { modelId: id, diagramId: id },
    ["modelId", "diagramId"],
  ),
  spec(
    "archie_apply_batch",
    "mutation",
    "applyBatch",
    "Apply 1–32 ordered authoring operations on the active drawing as one Undo edit. Each operation contains a tool and its arguments without the inspection stamp. Optionally name a newly created ID with as, and reference it in later ID fields as $alias. Nothing is written if any operation fails.",
    {
      ...drawing,
      operations: {
        type: "array",
        minItems: 1,
        maxItems: 32,
        items: {
          type: "object",
          properties: {
            tool: { type: "string", pattern: "^archie_[a-z_]+$" },
            arguments: { type: "object" },
            as: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9_-]{0,31}$" },
          },
          required: ["tool", "arguments"],
          additionalProperties: false,
        },
      },
    },
    [...drawingRequired, "operations"],
  ),
] as const;

type AgentTool = (typeof catalog)[number];
export type ToolRoute = AgentTool["route"];
export type DrawingToolRoute = Extract<ToolRoute, `drawing.${string}`>;

const byName = new Map<string, AgentTool>(catalog.map((tool) => [tool.public.name, tool]));
export const lookupAgentTool = (name: string): AgentTool | undefined => byName.get(name);
export const agentTools = catalog.map((tool) => tool.public);
