import assert from "node:assert/strict";
import test from "node:test";
import { extendPanBounds, fitZoom, stepZoom } from "../../packages/editor/src/canvas-viewport";

const initial = { left: 0, top: 0, right: 1200, bottom: 1000 };
const viewport = { width: 800, height: 600 };
const at = { x: 200, y: 100 };

test("ordinary pans within the existing scene do not grow the SVG frame", () => {
  assert.equal(extendPanBounds(initial, at, { x: 100, y: 100 }, viewport, 1, 1_000_000), null);
});

test("panning grows only crossed edges in world space and clamps at the model limits", () => {
  assert.deepEqual(extendPanBounds(initial, at, { x: -380, y: -185 }, viewport, 1, 900), {
    left: -900,
    top: -685,
    right: 1200,
    bottom: 1000,
  });
  assert.deepEqual(extendPanBounds(initial, at, { x: 500, y: 200 }, viewport, 0.5, 4000), {
    left: 0,
    top: 0,
    right: 4000,
    bottom: 3000,
  });
});

test("Fit may go below the first preset and the zoom controls recover from there", () => {
  const fitted = fitZoom(3040, 2000, 640, 540);
  assert.equal(fitted, 0.2);
  assert.equal(stepZoom(fitted, 1), 0.5);
  assert.equal(stepZoom(fitted, -1), fitted);
  assert.equal(stepZoom(1.1, -1), 1);
});

test("expanding left or up preserves the implicit blank area of a short drawing", () => {
  const underfilled = { left: 0, top: 0, right: 500, bottom: 300 };
  assert.deepEqual(
    extendPanBounds(underfilled, { x: 0, y: 0 }, { x: -40, y: -30 }, viewport, 1, 1_000_000),
    { left: -840, top: -630, right: 800, bottom: 600 },
  );
});
