import assert from "node:assert/strict";
import test from "node:test";
import { deploymentRepresentatives } from "../src/context";

test("a local placement wins; otherwise the first authored instance represents the element", () => {
  const diagram = {
    placements: [{ element: "application", x: 16, y: 32 }],
    instances: [
      { id: "copy-one", element: "application", count: 2, x: 32, y: 64 },
      { id: "copy-two", element: "application", count: 1, x: 64, y: 128 },
      { id: "unrelated", element: "service", count: 1, x: 32, y: 32 },
    ],
  };
  const explicit = deploymentRepresentatives(diagram);
  assert.deepEqual(explicit.get("application"), { kind: "placement", elementId: "application" });
  assert.deepEqual(explicit.get("service"), { kind: "instance", instanceId: "unrelated" });
  assert.equal(explicit.get("missing"), undefined);
  const implicit = deploymentRepresentatives({ ...diagram, placements: [] });
  assert.deepEqual(implicit.get("application"), { kind: "instance", instanceId: "copy-one" });
  const reordered = deploymentRepresentatives({
    placements: [],
    instances: [...diagram.instances].reverse(),
  });
  assert.deepEqual(reordered.get("application"), { kind: "instance", instanceId: "copy-two" });
  assert.equal(diagram.instances.length, 3);
  assert.equal(deploymentRepresentatives({ placements: [] }).size, 0);
});
