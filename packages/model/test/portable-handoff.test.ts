import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { decodeModel, encodeModel } from "../src/portable";

test("portable YAML 1.2 remains readable and preserves strings older readers might coerce", () => {
  const model = decodeModel(readFileSync("tests/acceptance/portable-handoff.yaml"));
  const wire = encodeModel(model);
  assert.ok(wire.startsWith("%YAML 1.2\n---\n"));
  assert.match(wire, /theme: archie-charcoal-amber-1/u);
  assert.match(wire, /responsibility: Système de réservation/u);
  for (const spelling of ["012", "2026-12-12", "on", "yes"])
    assert.ok(wire.includes('"' + spelling + '"'), spelling);
  assert.deepEqual(decodeModel(wire), model);
  assert.equal(encodeModel(decodeModel(wire)), wire);
});

test("earlier supported v1 records keep their legacy rendition and exact authored placement", () => {
  const model = decodeModel(readFileSync("tests/acceptance/portable-older-v1.yaml"));
  assert.equal(model.theme, "archie-light-1");
  assert.deepEqual(model.diagrams.find(({ id }) => id === "containers-system-a")?.placements, [
    { element: "application-c", x: 80, y: 100 },
  ]);
  assert.deepEqual(decodeModel(encodeModel(model)), model);
});
