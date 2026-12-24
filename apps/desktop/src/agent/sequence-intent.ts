import type { Diagram, Intent } from "@archie/model/context";
import { sequenceItem } from "@archie/model/schema";
import { requireKeys } from "./tools";

export const messageKinds = [
  "sync",
  "async",
  "reply",
  "self",
  "create",
  "destroy",
  "found",
  "lost",
] as const;
const itemKinds = [
  "activation",
  "termination",
  "gate",
  "fragment",
  "reference",
  "duration",
  "time",
  "note",
] as const;
const operators = ["alt", "opt", "loop", "par", "break", "neg", "region"] as const;
const identifier = { type: "string", minLength: 1, maxLength: 128 } as const;
const coordinate = { type: "number", minimum: -1000000, maximum: 1000000 };
const label = { type: "string", maxLength: 4096 };
const itemProperties = {
  kind: { enum: itemKinds },
  x: coordinate,
  y: coordinate,
  width: { type: "number", exclusiveMinimum: 0, maximum: 1000000 },
  height: { type: "number", exclusiveMinimum: 0, maximum: 1000000 },
  label,
  operator: { enum: operators },
  participant: identifier,
  startStep: identifier,
  endStep: identifier,
  reference: identifier,
  guards: { type: "array", maxItems: 24, items: label },
};
const mandatory = ["kind", "x", "y", "label"];
const optional = [
  "width",
  "height",
  "operator",
  "participant",
  "startStep",
  "endStep",
  "reference",
  "guards",
];
const patch = Object.fromEntries(
  Object.entries(itemProperties)
    .filter(([key]) => key !== "kind")
    .map(([key, schema]) => [
      key,
      optional.includes(key) ? { anyOf: [schema, { type: "null" }] } : schema,
    ]),
);

export const sequenceAuthoringTools = [
  {
    action: "add_sequence_item",
    description:
      "Place an activation, termination, frame gate, combined fragment, ref, timing constraint, or note on the active sequence. Use operator and guards for fragments, reference for a referenced sequence, and participant/startStep/endStep to anchor items.",
    properties: itemProperties,
    required: mandatory,
  },
  {
    action: "edit_sequence_item",
    description:
      "Edit one sequence item. Omit properties to keep them; pass null to clear an optional property.",
    properties: {
      itemId: identifier,
      patch: { type: "object", properties: patch, additionalProperties: false, minProperties: 1 },
    },
    required: ["itemId", "patch"],
  },
  {
    action: "remove_sequence_item",
    description: "Remove a local sequence annotation, not its participant or messages.",
    properties: { itemId: identifier },
    required: ["itemId"],
  },
  {
    action: "set_sequence_frame",
    description: "Show or hide the outer sd interaction frame of the active sequence.",
    properties: { visible: { type: "boolean" } },
    required: ["visible"],
  },
] as const;
type Action = (typeof sequenceAuthoringTools)[number]["action"];
const scope = ["modelId", "diagramId", "revision", "navigationGeneration"];

export function isSequenceAuthoringTool(action: string): action is Action {
  return sequenceAuthoringTools.some((tool) => tool.action === action);
}

export function sequenceIntent(
  action: Action,
  args: Record<string, unknown>,
  diagram: Diagram,
): { intent: Intent; details: object } {
  if (diagram.kind !== "dynamic" || diagram.style !== "sequence")
    throw Error("Open a sequence drawing first.");
  const diagramId = diagram.id;
  const item = diagram.sequenceItems?.find(({ id }) => id === args.itemId);
  if (action === "add_sequence_item") {
    requireKeys(args, [...scope, ...Object.keys(itemProperties)]);
    const values = Object.fromEntries(
      Object.keys(itemProperties)
        .filter((key) => key in args)
        .map((key) => [key, args[key]]),
    );
    const next = sequenceItem.parse({ ...values, id: crypto.randomUUID() });
    return {
      intent: { type: "addSequenceItem", diagramId, item: next },
      details: { itemId: next.id },
    };
  }
  if (action === "set_sequence_frame") {
    requireKeys(args, [...scope, "visible"]);
    if (typeof args.visible !== "boolean") throw Error("Frame visibility must be true or false.");
    return {
      intent: { type: "setSequenceFrame", diagramId, visible: args.visible },
      details: { visible: args.visible },
    };
  }
  if (!item) throw Error("Choose a sequence item on the active drawing.");
  if (action === "remove_sequence_item") {
    requireKeys(args, [...scope, "itemId"]);
    return {
      intent: { type: "deleteSequenceItem", diagramId, itemId: item.id },
      details: { itemId: item.id },
    };
  }
  requireKeys(args, [...scope, "itemId", "patch"]);
  if (
    !args.patch ||
    typeof args.patch !== "object" ||
    Array.isArray(args.patch) ||
    !Object.keys(args.patch).length
  )
    throw Error("Supply at least one sequence item property.");
  requireKeys(args.patch as Record<string, unknown>, Object.keys(patch));
  const next: Record<string, unknown> = { ...item };
  for (const [key, value] of Object.entries(args.patch)) {
    if (value === null && optional.includes(key)) delete next[key];
    else next[key] = value;
  }
  return {
    intent: { type: "editSequenceItem", diagramId, item: sequenceItem.parse(next) },
    details: { itemId: item.id },
  };
}
