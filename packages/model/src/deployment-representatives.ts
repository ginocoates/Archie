import type { Diagram } from "./types";

type DepictionRef =
  { kind: "placement"; elementId: string } | { kind: "instance"; instanceId: string };

/** A deployment arrow represents an element, not a replica. Prefer its local
 * shape; otherwise use the first authored instance, irrespective of count. */
export function deploymentRepresentatives(
  diagram: Pick<Diagram, "placements" | "instances">,
): ReadonlyMap<string, DepictionRef> {
  const index = new Map<string, DepictionRef>();
  for (const { element } of diagram.placements)
    index.set(element, { kind: "placement", elementId: element });
  for (const instance of diagram.instances ?? []) {
    if (!index.has(instance.element))
      index.set(instance.element, { kind: "instance", instanceId: instance.id });
  }
  return index;
}
