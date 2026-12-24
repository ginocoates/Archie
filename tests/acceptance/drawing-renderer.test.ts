import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { modelDrawingPresentation } from "@archie/model/context";
import { decodeModel } from "@archie/model/portable";
import { buildScene } from "@archie/editor/scene";
import { labelStrokeClearance } from "../../packages/editor/src/label-stroke-clearance";
import { DrawingRenderer } from "../../packages/editor/src/DrawingRenderer";

test("the export surface paints its prepared scene without canvas bindings", () => {
  const model = decodeModel(readFileSync("tests/acceptance/arrow-layout.yaml"));
  const drawing = model.diagrams.find(({ id }) => id === "containers-system-b")!;
  const prepared = buildScene(model, drawing);
  assert.equal(prepared.edges.length, 1);
  const path = {
    start: { x: 40, y: 20 },
    segments: [{ kind: "line" as const, end: { x: 80, y: 40 } }],
  };
  const scene = { ...prepared, edges: [{ ...prepared.edges[0], path }] };
  const painted = renderToStaticMarkup(
    createElement(DrawingRenderer, {
      drawing,
      scene,
      frame: {
        left: scene.left,
        top: scene.top,
        right: scene.left + scene.width,
        bottom: scene.top + scene.height,
      },
      presentation: modelDrawingPresentation(model),
    }),
  );
  assert.match(painted, /data-element="application-b"/);
  assert.match(painted, /data-arrow="sends"/);
  assert.match(painted, /Sends a request/);
  assert.ok(painted.includes('d="M40 20 L80 40"'), "the painter uses the supplied route");
  assert.doesNotMatch(
    painted,
    /tabindex=|aria-keyshortcuts=|class=".*(?:draft-preview|arrow-anchor-handle|movable-arrow-label)/i,
  );
});

test("overlapping labels cut one transparent union out of connector ink", () => {
  const clip = labelStrokeClearance({ left: 0, top: 0, right: 100, bottom: 100 }, [
    { centre: { x: 40, y: 50 }, labelWidth: 20, labelHeight: 20 },
    { centre: { x: 56, y: 50 }, labelWidth: 20, labelHeight: 20 },
  ]);
  assert.equal(clip, "M0 0H100V37H0Z M0 37H27V63H0Z M69 37H100V63H69Z M0 63H100V100H0Z");
});
