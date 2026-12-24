import assert from "node:assert/strict";
import test from "node:test";
import { applyIntent, newModel } from "@archie/model/context";
import { applyBatch } from "../src/agent/batch";
import { drawingIntent } from "../src/agent/drawing-intent";
import { describeDiagram } from "../src/agent/tools";
import { lookupAgentTool } from "../src/agent/tool-catalog";

function fixture() {
  const model = newModel("Sequence MCP");
  model.elements.push(
    { id: "client", kind: "person", name: "Client", responsibility: "" },
    { id: "service", kind: "system", name: "Service", responsibility: "" },
  );
  const diagram = {
    id: "sequence",
    kind: "dynamic" as const,
    style: "sequence" as const,
    title: "Sequence",
    placements: [
      { element: "client", x: 10, y: 10 },
      { element: "service", x: 200, y: 10 },
    ],
    relationships: [],
  };
  model.diagrams[0]?.placements.push(
    { element: "client", x: 10, y: 10 },
    { element: "service", x: 200, y: 10 },
  );
  model.diagrams.push(diagram);
  return { model, diagram };
}

test("a stamped sequence batch adds a typed message, anchors a fragment, and edits its guard", () => {
  const { model, diagram } = fixture();
  let next = model;
  const trace = applyBatch(
    {
      operations: [
        {
          tool: "archie_add_sequence_message",
          as: "request",
          arguments: {
            source: "client",
            target: "service",
            label: "fetch",
            messageKind: "async",
            guard: "valid",
          },
        },
        {
          tool: "archie_add_sequence_item",
          as: "fragment",
          arguments: {
            kind: "fragment",
            x: 10,
            y: 30,
            label: "Check response",
            operator: "alt",
            startStep: "$request",
            guards: ["valid", "else"],
          },
        },
        {
          tool: "archie_edit_sequence_item",
          arguments: { itemId: "$fragment", patch: { label: "Routes" } },
        },
        {
          tool: "archie_set_step_properties",
          arguments: { stepId: "$request", patch: { guard: null } },
        },
        { tool: "archie_set_sequence_frame", arguments: { visible: true } },
      ],
    },
    model,
    diagram,
    (intent) => (next = applyIntent(next, intent)),
  );
  assert.equal(trace.operations.length, 5);
  const updated = next.diagrams.find(({ id }) => id === diagram.id)!;
  const read = describeDiagram(next, updated);
  assert.equal(read.diagram.sequenceFrame, true);
  assert.equal(read.diagram.steps?.[0]?.messageKind, "async");
  assert.equal(read.diagram.steps?.[0]?.guard, undefined);
  assert.equal(read.diagram.sequenceItems?.[0]?.startStep, trace.aliases.request);
  assert.equal(read.diagram.sequenceItems?.[0]?.label, "Routes");
  const remove = lookupAgentTool("archie_remove_sequence_item")!;
  assert.equal(remove.route, "drawing.remove_sequence_item");
  const plan = drawingIntent(
    "drawing.remove_sequence_item",
    { itemId: trace.aliases.fragment },
    next,
    updated,
  );
  const after = applyIntent(next, plan.intent).diagrams.find(({ id }) => id === diagram.id);
  assert.equal(after?.sequenceItems?.length ?? 0, 0);
});

test("external and self messages require a local, single known participant", () => {
  const { model, diagram } = fixture();
  for (const messageKind of ["self", "found", "lost"]) {
    const result = drawingIntent(
      "drawing.add_sequence_message",
      { source: "service", target: "service", label: "tick", messageKind },
      model,
      diagram,
    );
    assert.equal(result.intent.type, "addStep");
    assert.throws(() =>
      drawingIntent(
        "drawing.add_sequence_message",
        { source: "service", target: "client", label: "tick", messageKind },
        model,
        diagram,
      ),
    );
  }
});

test("a found message can refer to a newly authored gate by batch alias", () => {
  const { model, diagram } = fixture();
  let next = model;
  const trace = applyBatch(
    {
      operations: [
        {
          tool: "archie_add_sequence_item",
          as: "edge",
          arguments: { kind: "gate", x: 10, y: 90, label: "Outside" },
        },
        {
          tool: "archie_add_sequence_message",
          arguments: {
            source: "service",
            target: "service",
            label: "arrives",
            messageKind: "found",
            gateId: "$edge",
          },
        },
      ],
    },
    model,
    diagram,
    (intent) => (next = applyIntent(next, intent)),
  );
  const created = next.diagrams.find(({ id }) => id === diagram.id);
  assert.equal(created?.steps?.[0]?.gateId, trace.aliases.edge);
});
