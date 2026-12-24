import type { Diagram, Intent, Model } from "@archie/model/context";
import { drawingIntent } from "./drawing-intent";
import { isPropertyRoute, propertyIntents } from "./property-intent";
import { lookupAgentTool } from "./tool-catalog";
import { record, requireKeys } from "./tools";

type Stage = (intent: Intent) => Model;
const scope = ["modelId", "diagramId", "revision", "navigationGeneration"] as const;
const reserved: readonly string[] = [...scope, "inspectionId", "requestId"];
const idFields = new Set([
  "elementId",
  "hostElementId",
  "arrowId",
  "parentArrowId",
  "stepId",
  "itemId",
  "gateId",
  "participant",
  "startStep",
  "endStep",
  "reference",
  "instanceId",
  "noteId",
  "groupId",
  "source",
  "target",
  "from",
  "to",
  "before",
  "targetContainerId",
]);
const idArrayFields = new Set(["members", "elementIds"]);
const aliasPattern = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

export function applyBatch(
  args: Record<string, unknown>,
  model: Model,
  active: Diagram,
  stage: Stage,
) {
  requireKeys(args, [...scope, "operations"]);
  if (!Array.isArray(args.operations) || args.operations.length < 1 || args.operations.length > 32)
    throw Error("Supply 1–32 operations.");
  const stamp = Object.fromEntries(scope.map((key) => [key, args[key]]));
  const aliases = new Map<string, string>();
  const resolve = (value: unknown) => {
    if (typeof value !== "string" || !value.startsWith("$")) return value;
    const id = aliases.get(value.slice(1));
    if (!id)
      throw Error("A reference must name an earlier operation's alias: " + value.slice(0, 35));
    return id;
  };
  const resolveArguments = (
    fields: Record<string, unknown>,
    nested = false,
  ): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        idFields.has(key)
          ? resolve(value)
          : idArrayFields.has(key) && Array.isArray(value)
            ? value.map(resolve)
            : key === "patch" &&
                !nested &&
                value &&
                typeof value === "object" &&
                !Array.isArray(value)
              ? resolveArguments(record(value), true)
              : value,
      ]),
    );
  const results: object[] = [];
  for (const [index, raw] of args.operations.entries()) {
    try {
      const operation = record(raw);
      requireKeys(operation, ["tool", "arguments", "as"]);
      const tool = typeof operation.tool === "string" ? lookupAgentTool(operation.tool) : undefined;
      const route = tool?.route;
      if (!route || !allowed(route))
        throw Error("Only authoring and property tools for this drawing can run in a batch.");
      if (
        !operation.arguments ||
        typeof operation.arguments !== "object" ||
        Array.isArray(operation.arguments)
      )
        throw Error("Supply an arguments object.");
      const fields = record(operation.arguments);
      if (Object.keys(fields).some((key) => reserved.includes(key)))
        throw Error("Use the inspection stamp only on the batch, not on its operations.");
      const alias = operation.as;
      if (
        alias !== undefined &&
        (typeof alias !== "string" || !aliasPattern.test(alias) || aliases.has(alias))
      )
        throw Error(
          "Each alias must have a unique name of 1–32 letters, digits, underscores or hyphens.",
        );
      const diagram = model.diagrams.find(({ id }) => id === active.id);
      if (!diagram) throw Error("The active drawing no longer exists.");
      const input = { ...resolveArguments(fields), ...stamp };
      const plan = isPropertyRoute(route)
        ? propertyIntents(route, input, model, diagram)
        : drawingIntent(route, input, model, diagram);
      for (const intent of "intent" in plan ? [plan.intent] : plan.intents) model = stage(intent);
      if (typeof alias === "string") {
        const details = record(plan.details);
        const id =
          details.instanceId ??
          details.elementId ??
          details.arrowId ??
          details.stepId ??
          details.noteId ??
          details.groupId ??
          details.itemId;
        if (typeof id !== "string" || !String(operation.tool).startsWith("archie_add_"))
          throw Error("An alias must name a new item created by an add tool.");
        aliases.set(alias, id);
      }
      results.push({
        tool: tool!.public.name,
        ...(alias === undefined ? {} : { as: alias }),
        ...plan.details,
      });
    } catch (error) {
      throw Error(
        "Operation " +
          (index + 1) +
          ": " +
          (error instanceof Error ? error.message : "Invalid edit."),
      );
    }
  }
  return { operations: results, aliases: Object.fromEntries(aliases) };
}

type AgentRoute = NonNullable<ReturnType<typeof lookupAgentTool>>["route"];
type BatchRoute = Extract<AgentRoute, `drawing.${string}` | `properties.${string}`>;
function allowed(route: AgentRoute): route is BatchRoute {
  return route.startsWith("drawing.") || isPropertyRoute(route);
}
