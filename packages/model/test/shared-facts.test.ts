import assert from "node:assert/strict";
import test from "node:test";
import { applyIntent, newModel, previewSharedArrowRetarget } from "../src/context";
import { decodeModel, encodeModel } from "../src/portable";
import type { Intent, Model } from "../src/types";

const view = (model: Model, id: string) => model.diagrams.find((drawing) => drawing.id === id)!;

function fixture() {
  let model = newModel("Shared facts");
  function apply(intent: Intent) {
    model = applyIntent(model, intent);
  }
  for (const [id, name, kind] of [
    ["person-a", "Person A", "person"],
    ["system-a", "System A", "system"],
    ["system-d", "System D", "system"],
  ] as const) {
    apply({
      type: "addElement",
      diagramId: "context",
      element: { id, name, kind, responsibility: "" },
      position: { x: model.elements.length * 300, y: 120 },
      focal: false,
    });
  }
  apply({
    type: "addElement",
    diagramId: "containers-system-a",
    element: {
      id: "container-b",
      name: "Application B",
      kind: "container",
      responsibility: "",
      technology: "Technology C",
    },
    position: { x: 260, y: 120 },
    focal: false,
  });
  for (const [title, style] of [
    ["View A", "numbered"],
    ["View B", "sequence"],
  ] as const) {
    apply({ type: "addDynamic", title, style });
  }
  for (const id of ["view-a", "view-b"]) {
    apply({
      type: "placeExisting",
      diagramId: id,
      elementId: "container-b",
      position: id === "view-a" ? { x: 80, y: 40 } : { x: 320, y: 100 },
    });
    view(model, id).placements[0].fill = id === "view-a" ? "#ec861e" : "#345fdd";
    apply({
      type: "placeExisting",
      diagramId: id,
      elementId: "system-a",
      position: { x: 620, y: 120 },
    });
  }
  apply({
    type: "addStep",
    diagramId: "view-a",
    step: { id: "start", from: "container-b", to: "system-a", label: "Start" },
  });
  apply({
    type: "addStep",
    diagramId: "view-a",
    step: { id: "finish", from: "container-b", to: "system-a", label: "Finish" },
  });
  apply({
    type: "addStep",
    diagramId: "view-b",
    step: { id: "check", from: "container-b", to: "system-a", label: "Check input" },
  });
  for (const title of ["Host A", "Host B"]) apply({ type: "addDeployment", title });
  for (const [diagramId, id, count, x] of [
    ["host-a", "replica-a", 1, 150],
    ["host-b", "replica-b", 4, 300],
    ["host-b", "replica-c", 1, 650],
  ] as const)
    apply({
      type: "addInstance",
      diagramId,
      instance: { id, element: "container-b", count, x, y: 120 },
    });
  for (const title of ["Landscape A", "Landscape B"]) {
    apply({ type: "addLandscape", title });
    const diagramId = title.toLowerCase().replace(" ", "-");
    apply({ type: "placeExisting", diagramId, elementId: "person-a", position: { x: 120, y: 80 } });
    apply({ type: "placeExisting", diagramId, elementId: "system-a", position: { x: 450, y: 80 } });
  }
  apply({
    type: "addArrow",
    diagramId: "landscape-a",
    arrow: {
      id: "relationship-c",
      source: "person-a",
      target: "system-a",
      label: "Uses",
    },
  });
  view(model, "landscape-b").relationships.push("relationship-c");
  return decodeModel(encodeModel(model));
}

function editApplication(model: Model, id = "container-b") {
  const item = model.elements.find((element) => element.id === "container-b")!;
  return applyIntent(model, {
    type: "editElement",
    previousId: item.id,
    diagramId: "containers-system-a",
    element: {
      ...item,
      id,
      name: "Container B",
      technology: "Technology A",
      responsibility: "Handles requests and responses",
    },
    position: { x: 260, y: 120 },
    focal: false,
  });
}

test("shared facts change once while coloured placements, steps, and deployments keep their local data", () => {
  const before = fixture();
  const after = decodeModel(encodeModel(editApplication(before)));
  const item = after.elements.find((element) => element.id === "container-b");
  assert.equal(item?.name, "Container B");
  assert.equal(item?.technology, "Technology A");
  assert.equal(item?.responsibility, "Handles requests and responses");
  for (const id of ["view-a", "view-b", "host-a", "host-b"])
    assert.deepEqual(view(after, id), view(before, id));
  assert.equal(view(after, "components-container-b").title, "Container B components");
});

test("an explicit re-key updates coded references but never their view or instance IDs", () => {
  const model = decodeModel(encodeModel(editApplication(fixture(), "application-b")));
  assert.equal(view(model, "components-container-b").scope?.element, "application-b");
  assert.equal(view(model, "view-a").placements[0].fill, "#ec861e");
  assert.deepEqual(
    view(model, "view-a").steps?.map((step) => [step.from, step.label]),
    [
      ["application-b", "Start"],
      ["application-b", "Finish"],
    ],
  );
  assert.equal(view(model, "view-b").steps?.[0].from, "application-b");
  assert.deepEqual(
    view(model, "host-b").instances?.map((instance) => [
      instance.id,
      instance.element,
      instance.count,
    ]),
    [
      ["replica-b", "application-b", 4],
      ["replica-c", "application-b", 1],
    ],
  );
});

test("one shared retarget previews and adds only missing depictions without moving existing cards", () => {
  const before = fixture();
  const arrow = {
    ...before.relationships.find((relation) => relation.id === "relationship-c")!,
    target: "system-d",
  };
  const changes = previewSharedArrowRetarget(before, "landscape-a", arrow);
  assert.deepEqual(
    changes.map(({ diagramId, elementId }) => [diagramId, elementId]),
    [
      ["landscape-a", "system-d"],
      ["landscape-b", "system-d"],
    ],
  );
  const after = applyIntent(before, { type: "editArrow", diagramId: "landscape-a", arrow });
  for (const id of ["landscape-a", "landscape-b"]) {
    assert.deepEqual(view(after, id).placements.slice(0, 2), view(before, id).placements);
    assert.equal(view(after, id).placements[2].element, "system-d");
    assert.deepEqual(view(after, id).relationships, ["relationship-c"]);
  }
  assert.equal(
    after.relationships.find((relation) => relation.id === "relationship-c")?.target,
    "system-d",
  );
});

test("retarget refuses to silently change a non-landscape drawing with a missing endpoint", () => {
  const before = applyIntent(fixture(), {
    type: "placeExisting",
    diagramId: "view-a",
    elementId: "person-a",
    position: { x: 300, y: 400 },
  });
  view(before, "view-a").relationships.push("relationship-c");
  const snapshot = encodeModel(before);
  const arrow = {
    ...before.relationships.find((item) => item.id === "relationship-c")!,
    target: "system-d",
  };
  assert.throws(
    () => applyIntent(before, { type: "editArrow", diagramId: "landscape-a", arrow }),
    /System D.*View A/,
  );
  assert.equal(encodeModel(before), snapshot);
});

test("portable fill allows six-digit hex only", () => {
  const model = fixture();
  view(model, "view-a").placements[0].fill = "url(https://example.invalid)";
  assert.throws(() => encodeModel(model), /fill/);
});

test("a shared retarget places new endpoints clear of a widened depiction", () => {
  const before = applyIntent(fixture(), {
    type: "placeExisting",
    diagramId: "landscape-a",
    elementId: "container-b",
    position: { x: 500, y: 240 },
  });
  const wide = view(before, "landscape-a").placements.find((p) => p.element === "container-b")!;
  wide.size = { width: 1400, height: 400 };
  const arrow = {
    ...before.relationships.find((relationship) => relationship.id === "relationship-c")!,
    target: "system-d",
  };
  const addition = previewSharedArrowRetarget(before, "landscape-a", arrow).find(
    (change) => change.diagramId === "landscape-a",
  )!;
  assert.ok(Math.abs(addition.position.x - wide.x) >= (1400 + 216) / 2 + 24);
  const after = applyIntent(before, { type: "editArrow", diagramId: "landscape-a", arrow });
  assert.deepEqual(view(after, "landscape-a").placements.at(-1), {
    element: "system-d",
    ...addition.position,
  });
  assert.deepEqual(
    view(after, "landscape-a").placements.slice(0, -1),
    view(before, "landscape-a").placements,
  );
});
