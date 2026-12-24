import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyIntent, type Model } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { extraDrawingIntent } from "../src/agent/authoring-gaps";
import { propertyIntents } from "../src/agent/property-intent";

const fixture = () =>
  decodeModel(readFileSync("tests/acceptance/relationships-tracing.yaml", "utf8"));
const child = (model: Model) => model.diagrams.find(({ id }) => id === "containers-system-a")!;
const change = (model: Model, arrowId: string, patch: object) =>
  propertyIntents(
    "properties.set_relationship_properties",
    { arrowId, patch },
    model,
    child(model),
  ).intents.reduce(applyIntent, model);

test("author a child relationship with a persisted link to its parent summary", () => {
  const model = fixture();
  const plan = extraDrawingIntent(
    "add_relationship",
    {
      source: "person-a",
      target: "application-a",
      label: "Another call",
      parentArrowId: "arrow-1",
    },
    model,
    child(model),
  );
  const next = decodeModel(encodeModel(applyIntent(model, plan.intent)));
  assert.deepEqual(next.relationships.find(({ label }) => label === "Another call")?.parent, {
    arrow: "arrow-1",
  });
  assert.deepEqual(next.diagrams[0], model.diagrams[0]);
});

test("set and clear an explicit parent without changing the arrow, and reject a wrong summary", () => {
  const model = fixture();
  const cleared = change(model, "arrow-2", { parentArrowId: null });
  assert.deepEqual(
    cleared.relationships.find(({ id }) => id === "arrow-2"),
    {
      id: "arrow-2",
      source: "person-a",
      target: "application-a",
      label: "Sends a request",
    },
  );
  const restored = change(cleared, "arrow-2", { parentArrowId: "arrow-1" });
  assert.deepEqual(restored.relationships, model.relationships);
  assert.throws(
    () => change(model, "arrow-4", { parentArrowId: "arrow-1" }),
    /endpoints|direction/i,
  );
  assert.throws(() => change(model, "arrow-2", { parentArrowId: "arrow-3" }), /parent drawing/i);
});

test("an existing link survives ordinary edits, but a retarget must keep or clear valid lineage", () => {
  const model = fixture();
  const renamed = change(model, "arrow-2", { label: "Routed request" });
  assert.deepEqual(renamed.relationships.find(({ id }) => id === "arrow-2")?.parent, {
    arrow: "arrow-1",
  });
  assert.throws(() => change(model, "arrow-2", { source: "system-b" }), /endpoints|direction/i);
  const detached = change(model, "arrow-2", { source: "system-b", parentArrowId: null });
  assert.equal(detached.relationships.find(({ id }) => id === "arrow-2")?.source, "system-b");
  assert.equal(detached.relationships.find(({ id }) => id === "arrow-2")?.parent, undefined);
});
