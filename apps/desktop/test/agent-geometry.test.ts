import assert from "node:assert/strict";
import test from "node:test";
import { newModel } from "@archie/model/context";
import { buildScene } from "@archie/editor/scene";
import { drawingGeometry, insideRoundedBox, parsePaintedLabels } from "../src/agent/geometry";

test("all four corners must fit the opaque rounded box, not just its bounding rectangle", () => {
  const cover = { left: 0, top: 0, width: 120, height: 100 };
  assert.equal(insideRoundedBox({ left: 1, top: 1, width: 90, height: 60 }, cover), false);
  assert.equal(insideRoundedBox({ left: 15, top: 20, width: 90, height: 60 }, cover), true);
  assert.equal(insideRoundedBox({ left: 75, top: 20, width: 90, height: 60 }, cover), false);
});
test("reject invalid, nonfinite and duplicate renderer text bounds", () => {
  const arrow = { kind: "arrow", id: "a", left: -40.5, top: 120, width: 83.4, height: 12 };
  assert.deepEqual(parsePaintedLabels([arrow]), [arrow]);
  assert.equal(parsePaintedLabels([{ ...arrow, left: Infinity }]), null);
  assert.equal(parsePaintedLabels([{ ...arrow, height: -1 }]), null);
  assert.equal(parsePaintedLabels([arrow, arrow]), null);
  assert.equal(parsePaintedLabels(Array(513).fill(arrow)), null);
});

test("a visible head prevents full concealment; ghost and local depictions have distinct layer keys", () => {
  const model = newModel("Paint layers");
  const person = { id: "reader", kind: "person", name: "Reader", responsibility: "" } as const;
  const cover = { id: "cover", kind: "container", name: "Cover", responsibility: "" } as const;
  model.elements.push(person, cover);
  const drawing = model.diagrams[0];
  drawing.placements = [
    { element: person.id, x: 300, y: 270 },
    { element: cover.id, x: 300, y: 270, size: { width: 250, height: 132 } },
  ];
  const scene = buildScene(model, drawing);
  scene.ghosts.push({ ...scene.cards[0], ghost: true });
  const measured = drawingGeometry(drawing, scene, []);
  assert.deepEqual(
    measured.depictions.map(({ key, zOrder }) => [key, zOrder]),
    [
      ["ghost:reader", 0],
      ["element:reader", 1],
      ["element:cover", 2],
    ],
  );
  const head = measured.depictions.find(({ key }) => key === "element:reader")!;
  const box = measured.depictions.find(({ key }) => key === "element:cover")!;
  assert.ok(head.bounds.top < box.bounds.top);
  assert.equal(
    measured.overlaps.find(({ under, over }) => under === head.key && over === box.key)
      ?.fullyObscured,
    false,
  );
  assert.ok(measured.overlaps.every(({ under, over }) => under !== over));
});
