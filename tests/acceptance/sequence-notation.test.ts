import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyIntent, modelDrawingPresentation, newModel } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { buildScene } from "@archie/editor/scene";
import { DrawingRenderer } from "../../packages/editor/src/DrawingRenderer";

function fixture() {
  let model = newModel("Checkout");
  model = applyIntent(model, { type: "addDynamic", title: "Payment", style: "sequence" });
  const diagramId = model.diagrams.at(-1)!.id;
  for (const [id, kind, x] of [
    ["actor", "person", 200],
    ["order", "system", 600],
  ] as const) {
    model = applyIntent(model, {
      type: "addElement",
      diagramId,
      element: { id, kind, name: id, responsibility: "" },
      position: { x, y: 100 },
      focal: false,
    });
  }
  return { model, diagramId };
}

test("sequence notation persists, routes through gates, and paints in the shared SVG renderer", () => {
  let { model, diagramId } = fixture();
  model = applyIntent(model, {
    type: "addSequenceItem",
    diagramId,
    item: { id: "gate", kind: "gate", x: 0, y: 230, label: "API" },
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId,
    step: {
      id: "request",
      from: "actor",
      to: "actor",
      label: "Open",
      messageKind: "found",
      gateId: "gate",
    },
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId,
    step: { id: "create", from: "actor", to: "order", label: "Start", messageKind: "create" },
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId,
    step: {
      id: "return",
      from: "order",
      to: "actor",
      label: "Receipt",
      messageKind: "reply",
      guard: "paid",
    },
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId,
    step: { id: "end", from: "actor", to: "order", label: "Close", messageKind: "destroy" },
  });
  model = applyIntent(model, {
    type: "addSequenceItem",
    diagramId,
    item: {
      id: "branch",
      kind: "fragment",
      operator: "region",
      x: 180,
      y: 160,
      width: 550,
      height: 430,
      label: "Atomic",
      guards: ["paid", "rejected"],
    },
  });
  model = applyIntent(model, {
    type: "addSequenceItem",
    diagramId,
    item: {
      id: "execution",
      kind: "activation",
      x: 0,
      y: 0,
      participant: "order",
      startStep: "create",
      endStep: "end",
      label: "",
    },
  });
  model = applyIntent(model, { type: "addDynamic", title: "Payment provider", style: "sequence" });
  const reference = model.diagrams.at(-1)!.id;
  model = applyIntent(model, {
    type: "addSequenceItem",
    diagramId,
    item: {
      id: "payment-ref",
      kind: "reference",
      x: 220,
      y: 560,
      width: 400,
      height: 90,
      label: "Authorise",
      reference,
    },
  });
  const roundTrip = decodeModel(encodeModel(model));
  assert.deepEqual(roundTrip, model);
  const diagram = roundTrip.diagrams.find((diagram) => diagram.id === diagramId)!;
  const scene = buildScene(roundTrip, diagram);
  assert.ok(scene.sequenceFrame);
  assert.equal(scene.stepEdges[0].points[0].x, scene.sequenceFrame.left);
  assert.equal(
    scene.lifelines.find((line) => line.card.item.id === "order")?.bottom,
    scene.stepEdges[3].points.at(-1)!.y,
  );
  assert.ok(scene.sequenceItems.find((item) => item.item.id === "execution")!.bounds.height > 90);
  const html = renderToStaticMarkup(
    createElement(DrawingRenderer, {
      drawing: diagram,
      scene,
      frame: {
        left: scene.left,
        top: scene.top,
        right: scene.left + scene.width,
        bottom: scene.top + scene.height,
      },
      presentation: modelDrawingPresentation(roundTrip),
    }),
  );
  assert.match(html, /sd Payment/);
  assert.match(html, /critical/);
  assert.match(html, /Payment provider: Authorise/);
  assert.match(html, /\[paid\]/);
  assert.match(html, /data-message-kind="reply"/);
  assert.match(html, /data-sequence-kind="activation"/);
  const removed = applyIntent(model, { type: "deleteSequenceItem", diagramId, itemId: "gate" });
  assert.equal(
    removed.diagrams.find((item) => item.id === diagramId)?.steps?.[0].gateId,
    undefined,
  );
});
