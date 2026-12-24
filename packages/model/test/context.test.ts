import test from "node:test";
import assert from "node:assert/strict";
import {
  newModel,
  applyIntent,
  availableSystems,
  childDiagramId,
  ownedChildDiagramId,
  parentDiagramId,
  breadcrumbTrail,
} from "../src/context";
import { validateModel } from "../src/schema";
import { encodeModel, decodeModel } from "../src/portable";
import { describeIntent, EditHistory } from "../src/history";
import type { Model, Element } from "../src/types";

const personA: Element = {
  id: "person-a",
  kind: "person",
  name: "Person A",
  responsibility: "Submits requests",
};
const systemA: Element = {
  id: "system-a",
  kind: "system",
  name: "System A",
  responsibility: "Handles requests",
};
const systemB: Element = {
  id: "system-b",
  kind: "system",
  name: "System B",
  responsibility: "Provides a service",
};

/** Builds the acceptance scene: Person A left, focal System A, arrow Person A → System A. */
function acceptanceScene(): Model {
  let model = newModel("Model A");
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: personA,
    position: { x: 0, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemA,
    position: { x: 200, y: 100 },
    focal: true,
  });
  return applyIntent(model, {
    type: "addArrow",
    diagramId: "context",
    arrow: { id: "arrow-1", source: "person-a", target: "system-a", label: "Uses the system" },
  });
}

test("new arrows persist a local Straight route without changing legacy routes", () => {
  const legacy = acceptanceScene();
  delete legacy.diagrams[0].arrowLayouts; // A portable drawing saved before the new default.
  const intent = {
    type: "addArrow",
    diagramId: "context",
    arrow: { id: "new", source: "system-a", target: "person-a", label: "Replies" },
  } as const;
  const created = applyIntent(legacy, intent);
  const saved = decodeModel(encodeModel(created));
  assert.deepEqual(saved.diagrams[0].arrowLayouts, [{ arrow: "new", route: "straight" }]);
  const history = new EditHistory();
  history.record("Add arrow", legacy, created);
  assert.deepEqual(history.undo()?.before, legacy);
  assert.deepEqual(history.redo()?.after, created);
});

test("newModel creates one empty editable System context named 'context'", () => {
  const model = newModel("Model A");
  assert.equal(model.format, "archie-model");
  assert.equal(model.version, 1);
  assert.equal(model.theme, "archie-light-1");
  assert.equal(model.name, "Model A");
  assert.equal(model.focalSystem, null);
  assert.deepEqual(model.elements, []);
  assert.deepEqual(model.relationships, []);
  assert.equal(model.diagrams.length, 1);
  const context = model.diagrams[0];
  assert.equal(context.id, "context");
  assert.equal(context.kind, "context");
  assert.deepEqual(context.placements, []);
  assert.deepEqual(context.relationships, []);
  assert.deepEqual(availableSystems(model), []);
});

test("newModel rejects a blank name", () => {
  assert.throws(() => newModel(""));
  assert.throws(() => newModel("   "));
});

test("availableSystems lists only the defined systems", () => {
  let model = newModel("Model A");
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: personA,
    position: { x: 0, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemA,
    position: { x: 200, y: 100 },
    focal: true,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemB,
    position: { x: 400, y: 100 },
    focal: false,
  });
  assert.deepEqual(
    availableSystems(model).map((element) => element.id),
    ["system-a", "system-b"],
  );
});

test("authoring a person first, a focal system and a neighbour keeps order, coordinates and focus", () => {
  const before = newModel("Model A");
  const beforeCopy = structuredClone(before);
  let model = applyIntent(before, {
    type: "addElement",
    diagramId: "context",
    element: personA,
    position: { x: 0, y: 100 },
    focal: false,
  });
  assert.deepEqual(before, beforeCopy, "the previous snapshot is never altered");
  assert.equal(model.focalSystem, null);
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemA,
    position: { x: 200, y: 100 },
    focal: true,
  });
  assert.equal(model.focalSystem, "system-a");
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemB,
    position: { x: 400, y: 100 },
    focal: false,
  });
  assert.equal(model.focalSystem, "system-a", "a second system stays neighbouring");
  const context = model.diagrams[0];
  assert.deepEqual(context.placements, [
    { element: "person-a", x: 0, y: 100 },
    { element: "system-a", x: 200, y: 100 },
    { element: "system-b", x: 400, y: 100 },
  ]);
  assert.deepEqual(
    model.elements.map((element) => element.id),
    ["person-a", "system-a", "system-b"],
  );
});

test("applyIntent returns a new model without sharing arrays with the input", () => {
  const model = newModel("Model A");
  const result = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemA,
    position: { x: 0, y: 0 },
    focal: true,
  });
  assert.notEqual(result, model);
  assert.notEqual(result.elements, model.elements);
  assert.notEqual(result.diagrams, model.diagrams);
});

test("rejects a focal person and a second focal system without altering the snapshot", () => {
  const model = acceptanceScene();
  const before = structuredClone(model);
  assert.throws(() =>
    applyIntent(model, {
      type: "addElement",
      diagramId: "context",
      element: { id: "person-b", kind: "person", name: "Person B", responsibility: "" },
      position: { x: 0, y: 200 },
      focal: true,
    }),
  );
  assert.throws(() =>
    applyIntent(model, {
      type: "addElement",
      diagramId: "context",
      element: systemB,
      position: { x: 400, y: 100 },
      focal: true,
    }),
  );
  assert.deepEqual(model, before, "rejected intents preserve definitions, layout and revision");
});

test("changing a display name keeps its identifier and geometry", () => {
  const model = acceptanceScene();
  const result = applyIntent(model, {
    type: "editElement",
    diagramId: "context",
    previousId: "system-a",
    element: { ...systemA, name: "System A renamed" },
    position: { x: 200, y: 100 },
    focal: true,
  });
  assert.equal(result.elements.find((e) => e.id === "system-a")?.name, "System A renamed");
  assert.equal(result.focalSystem, "system-a");
  assert.deepEqual(
    result.diagrams[0].placements.find((p) => p.element === "system-a"),
    {
      element: "system-a",
      x: 200,
      y: 100,
    },
  );
});

test("a valid re-key updates existing references atomically and preserves geometry", () => {
  const model = acceptanceScene();
  const result = applyIntent(model, {
    type: "editElement",
    diagramId: "context",
    previousId: "system-a",
    element: { ...systemA, id: "system-x" },
    position: { x: 200, y: 100 },
    focal: true,
  });
  assert.equal(
    result.elements.some((e) => e.id === "system-a"),
    false,
  );
  assert.ok(result.elements.some((e) => e.id === "system-x"));
  assert.equal(result.focalSystem, "system-x");
  assert.equal(result.relationships[0].source, "person-a");
  assert.equal(result.relationships[0].target, "system-x", "arrow references follow the re-key");
  assert.deepEqual(
    result.diagrams[0].placements.find((p) => p.element === "system-x"),
    {
      element: "system-x",
      x: 200,
      y: 100,
    },
  );
});

test("an invalid re-key rejects the whole edit against an unchanged prior snapshot", () => {
  const model = acceptanceScene();
  const before = structuredClone(model);
  assert.throws(() =>
    applyIntent(model, {
      type: "editElement",
      diagramId: "context",
      previousId: "system-a",
      element: { ...systemA, id: "person-a" },
      position: { x: 200, y: 100 },
      focal: true,
    }),
  );
  assert.deepEqual(model, before, "definitions, layout and revision survive the rejection");
});

test("rejects changing the focal system's kind to a person", () => {
  const model = acceptanceScene();
  const before = structuredClone(model);
  assert.throws(() =>
    applyIntent(model, {
      type: "editElement",
      diagramId: "context",
      previousId: "system-a",
      element: { ...systemA, kind: "person" },
      position: { x: 200, y: 100 },
      focal: true,
    }),
  );
  assert.deepEqual(model, before);
});

test("placeExisting places a defined identifier at diagram-local coordinates", () => {
  let model = newModel("Model A");
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemA,
    position: { x: 200, y: 100 },
    focal: true,
  });
  const definitions = structuredClone(model.elements);
  const contextPlacements = structuredClone(model.diagrams[0].placements);
  // A second drawing in the same model, as in the model-identity scenario.
  model = structuredClone(model);
  model.diagrams.push({
    id: "diagram-2",
    kind: "landscape",
    title: "Second drawing",
    placements: [],
    relationships: [],
  });
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: "diagram-2",
    elementId: "system-a",
    position: { x: 500, y: 300 },
  });
  assert.deepEqual(model.elements, definitions, "placing does not redefine the element");
  assert.deepEqual(
    model.diagrams[0].placements,
    contextPlacements,
    "the first drawing is untouched",
  );
  // The added system auto-created its containers view (N2), so the pushed landscape
  // diagram is no longer at index 1; resolve it by id.
  assert.deepEqual(model.diagrams.find((d) => d.id === "diagram-2")!.placements, [
    { element: "system-a", x: 500, y: 300 },
  ]);
  // The same identifier cannot be placed twice on one drawing.
  assert.throws(() =>
    applyIntent(model, {
      type: "placeExisting",
      diagramId: "diagram-2",
      elementId: "system-a",
      position: { x: 1, y: 1 },
    }),
  );
});

/** The acceptance scene plus a second drawing that places System A away from context. */
function twoDrawingScene(): Model {
  let model = acceptanceScene();
  model.diagrams.push({
    id: "diagram-2",
    kind: "landscape",
    title: "Second drawing",
    placements: [],
    relationships: [],
  });
  return applyIntent(model, {
    type: "placeExisting",
    diagramId: "diagram-2",
    elementId: "system-a",
    position: { x: 500, y: 300 },
  });
}

test("moveElement changes only the chosen placement and preserves everything else", () => {
  const model = twoDrawingScene();
  const before = structuredClone(model);
  const result = applyIntent(model, {
    type: "moveElement",
    diagramId: "context",
    elementId: "system-a",
    position: { x: 240, y: 160 },
  });
  assert.deepEqual(
    result.diagrams[0].placements,
    [
      { element: "person-a", x: 0, y: 100 },
      { element: "system-a", x: 240, y: 160 },
    ],
    "only the chosen placement's stored coordinates change, in place",
  );
  assert.deepEqual(result.elements, before.elements, "element definitions and identifiers survive");
  assert.equal(result.focalSystem, "system-a", "the focal state survives");
  assert.deepEqual(result.relationships, before.relationships, "relationships survive");
  assert.deepEqual(result.diagrams[0].relationships, ["arrow-1"], "the drawing's arrows survive");
  assert.deepEqual(
    result.diagrams.find((d) => d.id === "diagram-2")!.placements,
    [{ element: "system-a", x: 500, y: 300 }],
    "another drawing's placement of the same element survives",
  );
  assert.deepEqual(model, before, "the original input is never altered");
});

test("moveElement rejects unknown drawings, ids, unplaced elements and non-finite coordinates", () => {
  const model = twoDrawingScene();
  const before = structuredClone(model);
  const rejects: [string, Parameters<typeof applyIntent>[1]][] = [
    [
      "unknown drawing",
      {
        type: "moveElement",
        diagramId: "landscape",
        elementId: "system-a",
        position: { x: 1, y: 1 },
      },
    ],
    [
      "unknown element id",
      {
        type: "moveElement",
        diagramId: "context",
        elementId: "ghost",
        position: { x: 1, y: 1 },
      },
    ],
    [
      "known but unplaced element",
      {
        type: "moveElement",
        diagramId: "diagram-2",
        elementId: "person-a",
        position: { x: 1, y: 1 },
      },
    ],
    [
      "non-finite x",
      {
        type: "moveElement",
        diagramId: "context",
        elementId: "system-a",
        position: { x: Number.NaN, y: 0 },
      },
    ],
    [
      "non-finite y",
      {
        type: "moveElement",
        diagramId: "context",
        elementId: "system-a",
        position: { x: 0, y: Number.POSITIVE_INFINITY },
      },
    ],
  ];
  for (const [label, intent] of rejects) {
    assert.throws(() => applyIntent(model, intent), `expected rejection: ${label}`);
    assert.deepEqual(model, before, `snapshot preserved after: ${label}`);
  }
});

test("addArrow and editArrow keep ordered endpoints and update labels", () => {
  let model = acceptanceScene();
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemB,
    position: { x: 400, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addArrow",
    diagramId: "context",
    arrow: { id: "arrow-2", source: "system-a", target: "system-b", label: "Requests a service" },
  });
  assert.deepEqual(
    model.relationships.map((r) => [r.source, r.target]),
    [
      ["person-a", "system-a"],
      ["system-a", "system-b"],
    ],
  );
  assert.deepEqual(model.diagrams[0].relationships, ["arrow-1", "arrow-2"]);
  model = applyIntent(model, {
    type: "editArrow",
    diagramId: "context",
    arrow: { id: "arrow-2", source: "system-b", target: "system-a", label: "Provides a service" },
  });
  assert.deepEqual(model.relationships[1], {
    id: "arrow-2",
    source: "system-b",
    target: "system-a",
    label: "Provides a service",
  });
});

test("rejects unknown drawings, endpoints, arrows and duplicate identifiers unchanged", () => {
  const model = acceptanceScene();
  const before = structuredClone(model);
  const rejects: [string, Parameters<typeof applyIntent>[1]][] = [
    [
      "unknown drawing",
      {
        type: "placeExisting",
        diagramId: "landscape",
        elementId: "system-a",
        position: { x: 1, y: 1 },
      },
    ],
    [
      "unknown arrow source",
      {
        type: "addArrow",
        diagramId: "context",
        arrow: { id: "arrow-9", source: "ghost", target: "system-a", label: "" },
      },
    ],
    [
      "unknown arrow target",
      {
        type: "addArrow",
        diagramId: "context",
        arrow: { id: "arrow-9", source: "system-a", target: "ghost", label: "" },
      },
    ],
    [
      "unknown arrow edit",
      {
        type: "editArrow",
        diagramId: "context",
        arrow: { id: "arrow-9", source: "person-a", target: "system-a", label: "" },
      },
    ],
    [
      "duplicate element id",
      {
        type: "addElement",
        diagramId: "context",
        element: { ...systemA, id: "person-a" },
        position: { x: 1, y: 1 },
        focal: false,
      },
    ],
    [
      "duplicate arrow id",
      {
        type: "addArrow",
        diagramId: "context",
        arrow: { id: "arrow-1", source: "person-a", target: "system-b", label: "" },
      },
    ],
    [
      "unknown editElement target",
      {
        type: "editElement",
        diagramId: "context",
        previousId: "ghost",
        element: personA,
        position: { x: 0, y: 0 },
        focal: false,
      },
    ],
  ];
  for (const [label, intent] of rejects) {
    assert.throws(() => applyIntent(model, intent), `expected rejection: ${label}`);
    assert.deepEqual(model, before, `snapshot preserved after: ${label}`);
  }
});

test("rejects malformed intent shapes without altering the snapshot", () => {
  const model = acceptanceScene();
  const before = structuredClone(model);
  const rejects: [string, unknown][] = [
    ["unknown intent type", { type: "fly", diagramId: "context" }],
    [
      "missing position",
      { type: "addElement", diagramId: "context", element: systemA, focal: false },
    ],
    [
      "unknown extra field",
      {
        type: "addElement",
        diagramId: "context",
        element: systemA,
        position: { x: 0, y: 0 },
        focal: false,
        note: "x",
      },
    ],
    [
      "non-numeric coordinate",
      {
        type: "addElement",
        diagramId: "context",
        element: systemA,
        position: { x: "0", y: 0 },
        focal: false,
      },
    ],
    [
      "non-finite coordinate",
      {
        type: "addElement",
        diagramId: "context",
        element: systemA,
        position: { x: Number.NaN, y: 0 },
        focal: false,
      },
    ],
    [
      "blank element id",
      {
        type: "addElement",
        diagramId: "context",
        element: { ...systemA, id: "  " },
        position: { x: 0, y: 0 },
        focal: false,
      },
    ],
    [
      "id with control characters",
      {
        type: "addElement",
        diagramId: "context",
        element: { ...systemA, id: "sys\tem" },
        position: { x: 0, y: 0 },
        focal: false,
      },
    ],
    [
      "invalid element kind",
      {
        type: "addElement",
        diagramId: "context",
        element: { ...systemA, kind: "widget" },
        position: { x: 0, y: 0 },
        focal: false,
      },
    ],
  ];
  for (const [label, intent] of rejects) {
    assert.throws(
      () => applyIntent(model, intent as Parameters<typeof applyIntent>[1]),
      `expected rejection: ${label}`,
    );
    assert.deepEqual(model, before, `snapshot preserved after: ${label}`);
  }
});

function scopedFixture(overrides: Record<string, unknown> = {}) {
  return {
    format: "archie-model",
    version: 1,
    theme: "archie-light-1",
    name: "Test",
    focalSystem: "sys-a",
    elements: [
      { id: "sys-a", kind: "system", name: "Sys A", responsibility: "" },
      { id: "web", kind: "container", name: "Web app", responsibility: "", technology: "Next.js" },
      { id: "ctrl", kind: "component", name: "Controller", responsibility: "" },
    ],
    relationships: [],
    diagrams: [
      {
        id: "context",
        kind: "context",
        title: "System context",
        placements: [{ element: "sys-a", x: 100, y: 100 }],
        relationships: [],
      },
      {
        id: "containers-a",
        kind: "container",
        title: "Sys A containers",
        scope: { element: "sys-a" },
        placements: [{ element: "web", x: 100, y: 100 }],
        relationships: [],
      },
      ...((overrides.diagrams as { id: string }[]) ?? []),
    ],
    ...overrides,
  };
}

test("validateModel accepts container and component elements with technology", () => {
  const model = validateModel(scopedFixture());
  assert.equal(model.elements[1].kind, "container");
  assert.equal(model.elements[1].technology, "Next.js");
  assert.equal(model.elements[2].technology, ""); // default when absent
});

test("validateModel rejects invalid scoped diagrams", () => {
  const base = () => scopedFixture();
  // container diagram without scope
  assert.throws(() =>
    validateModel({
      ...base(),
      diagrams: base().diagrams.map((d) =>
        d.id === "containers-a" ? { ...d, scope: undefined } : d,
      ),
    }),
  );
  // container diagram scoped to a component element
  assert.throws(() =>
    validateModel({
      ...base(),
      diagrams: base().diagrams.map((d) =>
        d.id === "containers-a" ? { ...d, scope: { element: "ctrl" } } : d,
      ),
    }),
  );
  // two container diagrams with the same scope.element
  assert.throws(() =>
    validateModel({
      ...base(),
      diagrams: [
        ...base().diagrams,
        {
          id: "containers-a-2",
          kind: "container",
          title: "Duplicate",
          scope: { element: "sys-a" },
          placements: [],
          relationships: [],
        },
      ],
    }),
  );
  // scope on a context diagram
  assert.throws(() =>
    validateModel({
      ...base(),
      diagrams: base().diagrams.map((d) =>
        d.id === "context" ? { ...d, scope: { element: "sys-a" } } : d,
      ),
    }),
  );
  // cylinder shape on a non-container element
  assert.throws(() =>
    validateModel({
      ...base(),
      elements: base().elements.map((e) => (e.id === "ctrl" ? { ...e, shape: "cylinder" } : e)),
    }),
  );
  // placement tie (invariant 6): scoped system not placed on the context diagram
  assert.throws(() =>
    validateModel({
      ...base(),
      diagrams: base().diagrams.map((d) => (d.id === "context" ? { ...d, placements: [] } : d)),
    }),
  );
});

test("validateModel accepts the C4 container silhouettes and rejects them elsewhere", () => {
  const base = () => scopedFixture();
  // Every specialised silhouette is valid on a container element.
  for (const shape of ["browser", "shell", "folder", "bucket", "cylinder"] as const) {
    const model = validateModel({
      ...base(),
      elements: base().elements.map((e) => (e.id === "web" ? { ...e, shape } : e)),
    });
    assert.equal(model.elements.find((e) => e.id === "web")!.shape, shape);
  }
  // Absent shape defaults to the generic box (v1 backward compatibility).
  assert.equal(validateModel(base()).elements.find((e) => e.id === "web")!.shape, "box");
  // A specialised shape on a non-container element is rejected.
  for (const id of ["sys-a", "ctrl"]) {
    for (const shape of ["browser", "shell", "folder", "bucket", "cylinder"] as const) {
      assert.throws(
        () =>
          validateModel({
            ...base(),
            elements: base().elements.map((e) => (e.id === id ? { ...e, shape } : e)),
          }),
        Error,
        `expected ${shape} on ${id} to be rejected`,
      );
    }
  }
});

test("validateModel keeps v1 files without scope valid and allows multiple landscapes", () => {
  const model = validateModel({
    format: "archie-model",
    version: 1,
    theme: "archie-light-1",
    name: "Legacy",
    focalSystem: null,
    elements: [{ id: "sys-a", kind: "system", name: "Sys A", responsibility: "" }],
    relationships: [],
    diagrams: [
      {
        id: "context",
        kind: "context",
        title: "System context",
        placements: [],
        relationships: [],
      },
      { id: "land-1", kind: "landscape", title: "Landscape 1", placements: [], relationships: [] },
      { id: "land-2", kind: "landscape", title: "Landscape 2", placements: [], relationships: [] },
    ],
  });
  assert.equal(model.diagrams.length, 3);
});

const storefrontElement = {
  id: "storefront",
  kind: "container",
  name: "Storefront",
  responsibility: "Web UI",
  technology: "Next.js",
} as const;

function orderPlatformFixture() {
  return validateModel({
    format: "archie-model",
    version: 1,
    theme: "archie-light-1",
    name: "Order platform",
    focalSystem: "order-platform",
    elements: [
      { id: "customer", kind: "person", name: "Customer", responsibility: "Places orders" },
      {
        id: "order-platform",
        kind: "system",
        name: "Order platform",
        responsibility: "Sells things",
      },
      {
        id: "payments",
        kind: "system",
        name: "Payments provider",
        responsibility: "Takes payments",
      },
      storefrontElement,
      {
        id: "orders-api",
        kind: "container",
        name: "Orders API",
        responsibility: "Order operations",
        technology: "Java / Spring",
      },
      {
        id: "orders-database",
        kind: "container",
        name: "Orders database",
        responsibility: "Stores orders",
        shape: "cylinder",
      },
      // session-cache owns an EMPTY component diagram: it gives the
      // kind-aware empty hint ("Add a component") a reachable test target.
      {
        id: "session-cache",
        kind: "container",
        name: "Session cache",
        responsibility: "Caches sessions",
        technology: "Redis",
      },
      { id: "cart-view", kind: "component", name: "Cart view", responsibility: "" },
      { id: "checkout-client", kind: "component", name: "Checkout client", responsibility: "" },
      { id: "order-controller", kind: "component", name: "Order controller", responsibility: "" },
      { id: "order-service", kind: "component", name: "Order service", responsibility: "" },
    ],
    relationships: [],
    diagrams: [
      {
        id: "context",
        kind: "context",
        title: "System context",
        placements: [
          { element: "customer", x: 80, y: 80 },
          { element: "order-platform", x: 400, y: 200 },
          { element: "payments", x: 720, y: 80 },
        ],
        relationships: [],
      },
      {
        id: "containers-order-platform",
        kind: "container",
        title: "Order platform containers",
        scope: { element: "order-platform" },
        placements: [
          { element: "storefront", x: 80, y: 80 },
          { element: "orders-api", x: 600, y: 80 },
          { element: "orders-database", x: 1160, y: 80 },
          { element: "session-cache", x: 80, y: 400 },
        ],
        relationships: [],
      },
      {
        id: "components-storefront",
        kind: "component",
        title: "Storefront components",
        scope: { element: "storefront" },
        placements: [
          { element: "cart-view", x: 80, y: 80 },
          { element: "checkout-client", x: 400, y: 80 },
        ],
        relationships: [],
      },
      {
        id: "components-orders-api",
        kind: "component",
        title: "Orders API components",
        scope: { element: "orders-api" },
        placements: [
          { element: "order-controller", x: 80, y: 80 },
          { element: "order-service", x: 400, y: 80 },
        ],
        relationships: [],
      },
      {
        id: "components-session-cache",
        kind: "component",
        title: "Session cache components",
        scope: { element: "session-cache" },
        placements: [],
        relationships: [],
      },
    ],
  });
}

test("childDiagramId finds an element's scoped diagram", () => {
  const model = orderPlatformFixture();
  assert.equal(childDiagramId(model, "order-platform"), "containers-order-platform");
  assert.equal(childDiagramId(model, "storefront"), "components-storefront");
  assert.equal(childDiagramId(model, "orders-database"), null); // no child view
});

test("placeExisting rejects a scoped diagram's own element without changing the model", () => {
  const model = orderPlatformFixture();
  const intent = {
    type: "placeExisting" as const,
    diagramId: "components-storefront",
    elementId: "storefront",
    position: { x: 100, y: 100 },
  };
  const before = structuredClone(model);
  assert.throws(() => applyIntent(model, intent), /cannot place.*own child drawing/i);
  assert.deepEqual(model, before);
  const after = applyIntent(model, { ...intent, elementId: "orders-api" });
  assert.ok(
    after.diagrams
      .find((d) => d.id === intent.diagramId)
      ?.placements.some((p) => p.element === "orders-api"),
  );
});

test("parentDiagramId walks the scope chain up", () => {
  const model = orderPlatformFixture();
  assert.equal(parentDiagramId(model, "components-storefront"), "containers-order-platform");
  assert.equal(parentDiagramId(model, "containers-order-platform"), "context");
  assert.equal(parentDiagramId(model, "context"), null);
});

test("breadcrumbTrail returns context-to-active chain", () => {
  const model = orderPlatformFixture();
  const trail = breadcrumbTrail(model, "components-storefront");
  assert.deepEqual(
    trail.map((d) => d.id),
    ["context", "containers-order-platform", "components-storefront"],
  );
});

test("editElement rewrites diagram scopes that reference the renamed element", () => {
  const model = orderPlatformFixture();
  const after = applyIntent(model, {
    type: "editElement",
    diagramId: "containers-order-platform",
    previousId: "storefront",
    element: { ...storefrontElement, id: "storefront-v2", name: "Storefront v2" },
    position: { x: 80, y: 80 },
    focal: false,
  });
  assert.equal(
    after.diagrams.find((d) => d.id === "components-storefront")?.scope?.element,
    "storefront-v2",
  );
  // the input model is never altered
  assert.equal(
    model.diagrams.find((d) => d.id === "components-storefront")?.scope?.element,
    "storefront",
  );
});

// ---- named landscapes (archie #13) ----

test("addLandscape creates an unscoped author-titled landscape with a deterministic id", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addLandscape", title: "Landscape A" });
  const land = model.diagrams.find((d) => d.id === "landscape-a")!;
  assert.equal(land.kind, "landscape");
  assert.equal(land.title, "Landscape A");
  assert.equal(land.scope, undefined);
  assert.deepEqual(land.placements, []);
  // The context and its placements are untouched.
  assert.equal(model.diagrams.find((d) => d.id === "context")!.placements.length, 2);
  // A second landscape with the same title gets a suggested suffix, never a clash.
  model = applyIntent(model, { type: "addLandscape", title: "Landscape A" });
  assert.equal(model.diagrams.filter((d) => d.kind === "landscape").length, 2);
  assert.equal(model.diagrams.at(-1)!.id, "landscape-a-2");
});

test("renameDiagram renames a landscape and rejects every other kind", () => {
  let model = applyIntent(newModel("Model A"), {
    type: "addLandscape",
    title: "Original Landscape",
  });
  model = applyIntent(model, {
    type: "renameDiagram",
    diagramId: "original-landscape",
    title: "Landscape A",
  });
  assert.equal(model.diagrams.find((d) => d.id === "original-landscape")!.title, "Landscape A");
  assert.throws(
    () => applyIntent(model, { type: "renameDiagram", diagramId: "context", title: "Nope" }),
    /Only a landscape or dynamic diagram can be renamed/,
  );
});

test("deleteDiagram retires the landscape view but never its elements or shared arrows", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addLandscape", title: "Landscape B" });
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: "landscape-b",
    elementId: "person-a",
    position: { x: 240, y: 80 },
  });
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: "landscape-b",
    elementId: "system-a",
    position: { x: 520, y: 80 },
  });
  model = applyIntent(model, {
    type: "addArrow",
    diagramId: "landscape-b",
    arrow: { id: "land-arrow", source: "person-a", target: "system-a", label: "Uses" },
  });
  const after = applyIntent(model, { type: "deleteDiagram", diagramId: "landscape-b" });
  assert.equal(
    after.diagrams.find((d) => d.id === "landscape-b"),
    undefined,
  );
  // Elements survive; the context keeps showing them.
  assert.ok(after.elements.find((e) => e.id === "system-a"));
  assert.equal(after.diagrams.find((d) => d.id === "context")!.placements.length, 2);
  // The landscape-only arrow goes with the view.
  assert.equal(
    after.relationships.find((a) => a.id === "land-arrow"),
    undefined,
  );
  // The context's own arrow is referenced by a remaining view, so it stays.
  assert.ok(after.relationships.find((a) => a.id === "arrow-1"));
  assert.throws(
    () => applyIntent(after, { type: "deleteDiagram", diagramId: "context" }),
    /Only a landscape or dynamic diagram can be deleted/,
  );
});

test("describeIntent labels the landscape edits from the pre-edit model", () => {
  const model = applyIntent(newModel("Model A"), { type: "addLandscape", title: "Landscape B" });
  assert.equal(
    describeIntent(model, { type: "addLandscape", title: "Landscape C" }),
    "Create landscape Landscape C",
  );
  assert.equal(
    describeIntent(model, {
      type: "renameDiagram",
      diagramId: "landscape-b",
      title: "Landscape A",
    }),
    "Rename Landscape B",
  );
  assert.equal(
    describeIntent(model, { type: "deleteDiagram", diagramId: "landscape-b" }),
    "Delete Landscape B",
  );
});

/* ---- archie #12: parent and child arrows (ADR 0004) ---- */

/** A context summary arrow over a scoped container detail, both authored: the
 * summary "Uses the system" (Person A → System A) on the context view, and its
 * child "Sends input" (Person A → Application C) inside System A's container
 * view, explicitly grouped under the summary. */
function tracedFixture(): Model {
  let model = acceptanceScene();
  // addElement already created System A's scoped container view (N2), so the
  // child arrow authors straight onto it.
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "containers-system-a",
    element: { id: "app-c", kind: "container", name: "Application C", responsibility: "Receives" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  return applyIntent(model, {
    type: "addArrow",
    diagramId: "containers-system-a",
    arrow: {
      id: "arrow-2",
      source: "person-a",
      target: "app-c",
      label: "Sends input",
      parent: { arrow: "arrow-1" },
    },
  });
}

test("a child arrow records its explicit parent across diagrams", () => {
  const model = tracedFixture();
  const child = model.relationships.find((a) => a.id === "arrow-2");
  assert.deepEqual(child?.parent, { arrow: "arrow-1" });
  // The parent lives on the context view, the child on the container view;
  // both stay referenced by their own drawings.
  assert.ok(model.diagrams.find((d) => d.id === "context")!.relationships.includes("arrow-1"));
  assert.ok(
    model.diagrams.find((d) => d.id === "containers-system-a")!.relationships.includes("arrow-2"),
  );
});

test("the parent grouping rejects self-parents, unknown parents and cycles", () => {
  const model = tracedFixture();
  assert.throws(
    () =>
      applyIntent(model, {
        type: "addArrow",
        diagramId: "context",
        arrow: {
          id: "arrow-3",
          source: "person-a",
          target: "system-a",
          label: "Self",
          parent: { arrow: "arrow-3" },
        },
      }),
    /cannot parent itself/,
  );
  assert.throws(
    () =>
      applyIntent(model, {
        type: "addArrow",
        diagramId: "context",
        arrow: {
          id: "arrow-3",
          source: "person-a",
          target: "system-a",
          label: "Orphan",
          parent: { arrow: "nope" },
        },
      }),
    /unknown parent arrow nope/,
  );
  // arrow-2 already parents under arrow-1; parenting arrow-1 back under
  // arrow-2 closes a loop and must reject.
  assert.throws(
    () =>
      applyIntent(model, {
        type: "editArrow",
        diagramId: "context",
        arrow: {
          id: "arrow-1",
          source: "person-a",
          target: "system-a",
          label: "Uses the system",
          parent: { arrow: "arrow-2" },
        },
      }),
    /cycle/,
  );
});

test("deleteArrow removes the arrow everywhere and clears its children's grouping", () => {
  const model = tracedFixture();
  const after = applyIntent(model, {
    type: "deleteArrow",
    diagramId: "context",
    arrowId: "arrow-1",
  });
  // The summary leaves the model and every drawing's relationship list.
  assert.ok(!after.relationships.find((a) => a.id === "arrow-1"));
  assert.ok(!after.diagrams.flatMap((d) => d.relationships).includes("arrow-1"));
  // The child survives with its endpoints and only loses the grouping pointer.
  const child = after.relationships.find((a) => a.id === "arrow-2");
  assert.ok(child);
  assert.equal(child!.source, "person-a");
  assert.equal(child!.target, "app-c");
  assert.equal(child!.parent, undefined);
  assert.ok(
    after.diagrams.find((d) => d.id === "containers-system-a")!.relationships.includes("arrow-2"),
  );
});

test("deleting an unknown arrow rejects without altering the snapshot", () => {
  const model = tracedFixture();
  assert.throws(
    () => applyIntent(model, { type: "deleteArrow", diagramId: "context", arrowId: "nope" }),
    /Unknown arrow/,
  );
});

test("undoing a deleteArrow restores the arrow and its grouping", () => {
  const model = tracedFixture();
  const intent = { type: "deleteArrow", diagramId: "context", arrowId: "arrow-1" } as const;
  const after = applyIntent(model, intent);
  const history = new EditHistory();
  history.record(describeIntent(model, intent), model, after);
  const entry = history.undo();
  assert.ok(entry);
  assert.equal(entry.label, "Delete Uses the system");
  assert.ok(entry.before.relationships.find((a) => a.id === "arrow-1"));
  assert.deepEqual(entry.before.relationships.find((a) => a.id === "arrow-2")?.parent, {
    arrow: "arrow-1",
  });
});

test("describeIntent labels deleteArrow from the pre-edit model", () => {
  const model = tracedFixture();
  assert.equal(
    describeIntent(model, { type: "deleteArrow", diagramId: "context", arrowId: "arrow-1" }),
    "Delete Uses the system",
  );
});

test("a scoped view accepts an arrow endpoint placed on its parent view", () => {
  // The context summary arrow sys-a → ext; the container view's traced arrow
  // sys-a → web anchors on the scope element, which the parent view places
  // (invariant 6) and the scoped view renders as a ghost (R5 D5).
  const base = scopedFixture() as unknown as Model;
  const withSummary = {
    ...base,
    elements: [...base.elements, { id: "ext", kind: "system", name: "Ext", responsibility: "" }],
    relationships: [{ id: "req", source: "sys-a", target: "ext", label: "Requests a service" }],
    diagrams: base.diagrams.map((d) =>
      d.id === "context"
        ? {
            ...d,
            placements: [...d.placements, { element: "ext", x: 300, y: 100 }],
            relationships: ["req"],
          }
        : d,
    ),
  };
  const traced = {
    ...withSummary,
    relationships: [
      ...withSummary.relationships,
      { id: "call", source: "sys-a", target: "web", label: "Calls the service" },
    ],
    diagrams: withSummary.diagrams.map((d) =>
      d.id === "containers-a" ? { ...d, relationships: ["call"] } : d,
    ),
  };
  validateModel(traced);
  // An endpoint on neither the view nor its parent still rejects.
  assert.throws(
    () =>
      validateModel({
        ...traced,
        relationships: [
          ...traced.relationships,
          { id: "orphan", source: "web", target: "ctrl", label: "Orphan" },
        ],
        diagrams: traced.diagrams.map((d) =>
          d.id === "containers-a" ? { ...d, relationships: [...d.relationships, "orphan"] } : d,
        ),
      }),
    /endpoints must be on the drawing/,
  );
});

/* ---- archie #14: numbered interactions in dynamic diagrams (ADR 0010) ---- */

/** A dynamic-diagram fixture mirroring feature :3: "View A" as a numbered-arrow
 * diagram with System A at (60, 80) and System B at (280, 140). */
function dynamicFixture(): Model {
  let model = acceptanceScene(); // Person A, System A (focal), arrow-1 on context
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemB,
    position: { x: 420, y: 100 },
    focal: false,
  });
  model = applyIntent(model, { type: "addDynamic", title: "View A", style: "numbered" });
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: "view-a",
    elementId: "system-a",
    position: { x: 60, y: 80 },
  });
  return applyIntent(model, {
    type: "placeExisting",
    diagramId: "view-a",
    elementId: "system-b",
    position: { x: 280, y: 140 },
  });
}

test("addDynamic creates a numbered-arrow diagram with a fixed style and deterministic id", () => {
  const model = applyIntent(newModel("Model A"), {
    type: "addDynamic",
    title: "View A",
    style: "numbered",
  });
  const view = model.diagrams.find((d) => d.id === "view-a")!;
  assert.equal(view.kind, "dynamic");
  assert.equal(view.title, "View A");
  assert.equal(view.style, "numbered");
  assert.deepEqual(view.steps, []);
  // The style is fixed: no intent converts it — renameDiagram only retitles.
  const renamed = applyIntent(model, {
    type: "renameDiagram",
    diagramId: "view-a",
    title: "View B",
  });
  assert.equal(renamed.diagrams.find((d) => d.id === "view-a")!.style, "numbered");
});

test("a numbered diagram places its participants at the authored positions", () => {
  const model = dynamicFixture();
  const view = model.diagrams.find((d) => d.id === "view-a")!;
  assert.deepEqual(view.placements, [
    { element: "system-a", x: 60, y: 80 },
    { element: "system-b", x: 280, y: 140 },
  ]);
});

test("steps are diagram-local: an interaction absent from the container diagram stays local", () => {
  // Feature :31 — Application B and System C with no structural arrow between them.
  let model = dynamicFixture();
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "Initiate operation" },
  });
  const view = model.diagrams.find((d) => d.id === "view-a")!;
  assert.deepEqual(view.steps, [
    { id: "step-1", from: "system-a", to: "system-b", label: "Initiate operation" },
  ]);
  // No structural arrow was created anywhere.
  assert.equal(model.relationships.length, 1); // only the context's arrow-1
  assert.ok(!model.diagrams.find((d) => d.id === "context")!.steps);
});

test("the same two participants carry several numbered steps in order", () => {
  // Feature :38 — append "Complete operation" after "Initiate operation".
  let model = dynamicFixture();
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "Initiate operation" },
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-2", from: "system-a", to: "system-b", label: "Complete operation" },
  });
  const steps = model.diagrams.find((d) => d.id === "view-a")!.steps!;
  assert.deepEqual(
    steps.map((s) => s.label),
    ["Initiate operation", "Complete operation"],
  );
});

test("moveStep reorders the interaction without moving its participants", () => {
  // Feature :43 — "Finish" first, "Start" second; move "Start" ahead of "Finish".
  let model = dynamicFixture();
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "Finish" },
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-2", from: "system-a", to: "system-b", label: "Start" },
  });
  const before = model.diagrams.find((d) => d.id === "view-a")!.placements;
  model = applyIntent(model, {
    type: "moveStep",
    diagramId: "view-a",
    stepId: "step-2",
    before: "step-1",
  });
  const view = model.diagrams.find((d) => d.id === "view-a")!;
  assert.deepEqual(
    view.steps!.map((s) => s.label),
    ["Start", "Finish"],
  );
  // Both participants remain at their authored positions.
  assert.deepEqual(view.placements, before);
});

test("moveStep with a null before appends to the end of the order", () => {
  let model = dynamicFixture();
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "One" },
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-2", from: "system-a", to: "system-b", label: "Two" },
  });
  model = applyIntent(model, {
    type: "moveStep",
    diagramId: "view-a",
    stepId: "step-1",
    before: null,
  });
  assert.deepEqual(
    model.diagrams.find((d) => d.id === "view-a")!.steps!.map((s) => s.label),
    ["Two", "One"],
  );
});

test("editStep relabels a dynamic message independently of a static arrow", () => {
  // Feature :55 — the container arrow keeps its own label.
  let model = dynamicFixture();
  model = applyIntent(model, {
    type: "addArrow",
    diagramId: "context",
    arrow: { id: "arrow-2", source: "system-a", target: "system-b", label: "Handles requests" },
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "Start" },
  });
  model = applyIntent(model, {
    type: "editStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "Start operation" },
  });
  assert.equal(model.diagrams.find((d) => d.id === "view-a")!.steps![0].label, "Start operation");
  // The container arrow still reads "Handles requests".
  assert.equal(model.relationships.find((a) => a.id === "arrow-2")!.label, "Handles requests");
});

test("deleteStep removes one message and keeps the participants in the model", () => {
  // Feature :62 — "Start", "Finish", "Notify"; remove "Finish".
  let model = dynamicFixture();
  for (const [id, label] of [
    ["step-1", "Start"],
    ["step-2", "Finish"],
    ["step-3", "Notify"],
  ] as const)
    model = applyIntent(model, {
      type: "addStep",
      diagramId: "view-a",
      step: { id, from: "system-a", to: "system-b", label },
    });
  model = applyIntent(model, { type: "deleteStep", diagramId: "view-a", stepId: "step-2" });
  const view = model.diagrams.find((d) => d.id === "view-a")!;
  assert.deepEqual(
    view.steps!.map((s) => s.label),
    ["Start", "Notify"],
  );
  // The participants in "Finish" remain in the model.
  assert.ok(model.elements.find((e) => e.id === "system-a"));
  assert.ok(model.elements.find((e) => e.id === "system-b"));
  assert.equal(view.placements.length, 2);
});

test("a dynamic step needs both participants placed on its own drawing", () => {
  let model = dynamicFixture();
  // person-a is placed on the context, not on View A.
  assert.throws(
    () =>
      applyIntent(model, {
        type: "addStep",
        diagramId: "view-a",
        step: { id: "step-1", from: "person-a", to: "system-b", label: "Nope" },
      }),
    /participants must be on the drawing/,
  );
});

test("a dynamic diagram requires a style and only it carries steps", () => {
  const model = dynamicFixture();
  const view = model.diagrams.find((d) => d.id === "view-a")!;
  assert.throws(
    () =>
      validateModel({
        ...model,
        diagrams: model.diagrams.map((d) => (d.id === "view-a" ? { ...d, style: undefined } : d)),
      }),
    /requires a style/,
  );
  // A non-dynamic view carrying steps or a style is rejected.
  const context = model.diagrams.find((d) => d.id === "context")!;
  assert.throws(
    () =>
      validateModel({
        ...model,
        diagrams: model.diagrams.map((d) => (d.id === "context" ? { ...d, steps: [] } : d)),
      }),
    /only a dynamic diagram carries a style or steps/,
  );
  assert.throws(
    () =>
      validateModel({
        ...model,
        diagrams: model.diagrams.map((d) => (d.id === "context" ? { ...d, style: "numbered" } : d)),
      }),
    /only a dynamic diagram carries a style or steps/,
  );
});

test("describeIntent labels the dynamic-diagram edits", () => {
  let model = applyIntent(newModel("Model A"), {
    type: "addDynamic",
    title: "View A",
    style: "numbered",
  });
  assert.equal(
    describeIntent(model, { type: "addDynamic", title: "View B", style: "numbered" }),
    "Create dynamic diagram View B",
  );
  // A person carries no child view, so the placement tie stays satisfiable.
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "view-a",
    element: personA,
    position: { x: 60, y: 80 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "person-a", to: "person-a", label: "Finish" },
  });
  assert.equal(
    describeIntent(model, { type: "deleteStep", diagramId: "view-a", stepId: "step-1" }),
    "Delete step Finish",
  );
  assert.equal(
    describeIntent(model, {
      type: "moveStep",
      diagramId: "view-a",
      stepId: "step-1",
      before: null,
    }),
    "Reorder Finish",
  );
});

test("undo restores a dynamic diagram with its steps (feature :89)", () => {
  let model = dynamicFixture();
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "Finish" },
  });
  const history = new EditHistory();
  history.record(
    "Delete View A",
    model,
    applyIntent(model, { type: "deleteDiagram", diagramId: "view-a" }),
  );
  const undone = history.undo()!;
  assert.ok(undone.before.diagrams.find((d) => d.id === "view-a"));
  assert.deepEqual(undone.before.diagrams.find((d) => d.id === "view-a")!.steps, [
    { id: "step-1", from: "system-a", to: "system-b", label: "Finish" },
  ]);
});

// ---- sequence style (archie #15) ----

test("addDynamic creates a sequence diagram that keeps its style through rename and save", () => {
  // Feature :14/:20 — creation fixes the sequence style; reopening the saved
  // model restores it unchanged.
  let model = applyIntent(newModel("Model A"), {
    type: "addDynamic",
    title: "View C",
    style: "sequence",
  });
  const view = model.diagrams.find((d) => d.id === "view-c")!;
  assert.equal(view.kind, "dynamic");
  assert.equal(view.style, "sequence");
  // Rename keeps the style (feature :77).
  model = applyIntent(model, {
    type: "renameDiagram",
    diagramId: "view-c",
    title: "Renamed View C",
  });
  assert.equal(model.diagrams.find((d) => d.id === "view-c")!.style, "sequence");
  // A portable round trip preserves the style verbatim.
  const round = decodeModel(encodeModel(validateModel(model)));
  assert.equal(round.diagrams.find((d) => d.id === "view-c")!.style, "sequence");
});

test("sequence column reordering keeps equal-X slots and round-trips stable order", () => {
  let model = applyIntent(acceptanceScene(), {
    type: "addDynamic",
    title: "Sequence",
    style: "sequence",
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "sequence",
    element: { id: "system-b", kind: "system", name: "System B", responsibility: "" },
    position: { x: 100, y: 30 },
    focal: false,
  });
  for (const [elementId, y] of [
    ["person-a", 10],
    ["system-a", 20],
  ] as const) {
    model = applyIntent(model, {
      type: "placeExisting",
      diagramId: "sequence",
      elementId,
      position: { x: 100, y },
    });
  }
  const reordered = applyIntent(model, {
    type: "moveSequenceParticipant",
    diagramId: "sequence",
    elementId: "system-a",
    before: "person-a",
  });
  const reopened = decodeModel(encodeModel(reordered));
  assert.deepEqual(reopened.diagrams.find((view) => view.id === "sequence")?.placements, [
    { element: "system-b", x: 100, y: 30 },
    { element: "system-a", x: 100, y: 20 },
    { element: "person-a", x: 100, y: 10 },
  ]);
  assert.throws(
    () =>
      applyIntent(model, {
        type: "moveSequenceParticipant",
        diagramId: "context",
        elementId: "person-a",
        before: null,
      }),
    /only.*sequence/,
  );
});

test("a dynamic drawing can introduce a software system without an invented structural parent", () => {
  let model = applyIntent(acceptanceScene(), {
    type: "addDynamic",
    title: "Returns",
    style: "numbered",
  });
  const participant = {
    id: "returns-service",
    kind: "system",
    name: "Returns service",
    responsibility: "",
  } as const;
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "returns",
    element: participant,
    position: { x: 340, y: 100 },
    focal: false,
  });
  model = decodeModel(encodeModel(model));
  assert.deepEqual(
    model.elements.find((element) => element.id === participant.id),
    { ...participant, shape: "box", technology: "" },
  );
  assert.equal(ownedChildDiagramId(model, participant.id), null);
  assert.ok(
    !model.diagrams
      .find((view) => view.kind === "context")!
      .placements.some((placement) => placement.element === participant.id),
  );
  assert.deepEqual(model.diagrams.find((view) => view.id === "returns")?.placements, [
    { element: participant.id, x: 340, y: 100 },
  ]);
});

test("a sequence diagram carries ordered messages between its lifelines (feature :26/:50)", () => {
  // Both systems must exist before they can be placed as lifelines.
  let model = applyIntent(newModel("Model A"), {
    type: "addElement",
    diagramId: "context",
    element: systemA,
    position: { x: 200, y: 100 },
    focal: true,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemB,
    position: { x: 420, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addDynamic",
    title: "View C",
    style: "sequence",
  });
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: "view-c",
    elementId: "system-a",
    position: { x: 60, y: 80 },
  });
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: "view-c",
    elementId: "system-b",
    position: { x: 280, y: 140 },
  });
  // Feature :26 — the first message runs from System A's lifeline to System B's.
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-c",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "Requests a service" },
  });
  // Feature :50 — reorder by message order; the array IS the vertical order.
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-c",
    step: { id: "step-2", from: "system-a", to: "system-b", label: "Finish" },
  });
  model = applyIntent(model, {
    type: "moveStep",
    diagramId: "view-c",
    stepId: "step-1",
    before: "step-2",
  });
  const view = model.diagrams.find((d) => d.id === "view-c")!;
  assert.deepEqual(
    view.steps!.map((s) => s.label),
    ["Requests a service", "Finish"],
  );
});

test("rename and delete apply to dynamic diagrams (feature :77/:83)", () => {
  let model = dynamicFixture();
  // Rename: the navigator title changes in place; steps survive.
  model = applyIntent(model, {
    type: "addStep",
    diagramId: "view-a",
    step: { id: "step-1", from: "system-a", to: "system-b", label: "Finish" },
  });
  model = applyIntent(model, {
    type: "renameDiagram",
    diagramId: "view-a",
    title: "Renamed View A",
  });
  assert.equal(model.diagrams.find((d) => d.id === "view-a")!.title, "Renamed View A");
  assert.deepEqual(model.diagrams.find((d) => d.id === "view-a")!.steps, [
    { id: "step-1", from: "system-a", to: "system-b", label: "Finish" },
  ]);
  // Delete: the view and its steps are absent; other views keep their elements.
  model = applyIntent(model, { type: "deleteDiagram", diagramId: "view-a" });
  assert.ok(!model.diagrams.find((d) => d.id === "view-a"));
  assert.ok(model.elements.find((e) => e.id === "system-a"));
});

test("describeIntent labels a sequence creation distinctly", () => {
  const model = applyIntent(newModel("Model A"), {
    type: "addDynamic",
    title: "View C",
    style: "sequence",
  });
  assert.equal(
    describeIntent(model, { type: "addDynamic", title: "View D", style: "sequence" }),
    "Create dynamic diagram View D",
  );
});

test("addDeployment creates an unscoped author-titled deployment with a deterministic id", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addDeployment", title: "Environment A" });
  const dep = model.diagrams.find((d) => d.id === "environment-a")!;
  assert.equal(dep.kind, "deployment");
  assert.equal(dep.title, "Environment A");
  assert.equal(dep.scope, undefined);
  assert.deepEqual(dep.placements, []);
  // The context and its placements are untouched.
  assert.equal(model.diagrams.find((d) => d.id === "context")!.placements.length, 2);
  // A second environment with the same title gets a suggested suffix, never a clash.
  model = applyIntent(model, { type: "addDeployment", title: "Environment A" });
  assert.equal(model.diagrams.filter((d) => d.kind === "deployment").length, 2);
  assert.equal(model.diagrams.at(-1)!.id, "environment-a-2");
});

test("a deployment diagram places its nodes and connects them (feature :8/:47)", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addDeployment", title: "Environment B" });
  // The host for the application (feature :8).
  model = applyIntent(model, {
    diagramId: "environment-b",
    type: "addElement",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  // An infrastructure node (feature :18).
  model = applyIntent(model, {
    diagramId: "environment-b",
    type: "addElement",
    element: { id: "node-a", kind: "infrastructure", name: "Node A", responsibility: "" },
    position: { x: 420, y: 120 },
    focal: false,
  });
  // The labelled connection between them (feature :47).
  model = applyIntent(model, {
    diagramId: "environment-b",
    type: "addArrow",
    arrow: {
      id: "dep-arrow",
      source: "node-a",
      target: "host-a",
      label: "Forwards Protocol B traffic",
    },
  });
  const view = model.diagrams.find((d) => d.id === "environment-b")!;
  assert.equal(view.placements.length, 2);
  assert.deepEqual(view.relationships, ["dep-arrow"]);
});

test("a node hosts its own child deployment view and nests inside the host boundary (feature :13)", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addDeployment", title: "Environment B" });
  // The host for the application. Adding a node auto-creates its child
  // deployment view and its scope in the same changeset.
  model = applyIntent(model, {
    diagramId: "environment-b",
    type: "addElement",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  const child = model.diagrams.find((d) => d.id === "deployment-host-a")!;
  assert.equal(child.kind, "deployment");
  assert.equal(child.title, "Host A deployment");
  assert.deepEqual(child.scope, { element: "host-a" });
  // The runtime inside the host is placed on the child view.
  model = applyIntent(model, {
    diagramId: child.id,
    type: "addElement",
    element: { id: "runtime-a", kind: "node", name: "Runtime A", responsibility: "" },
    position: { x: 80, y: 80 },
    focal: false,
  });
  const placed = model.diagrams.find((d) => d.id === child.id)!;
  assert.equal(placed.placements.length, 1);
  assert.deepEqual(placed.scope, { element: "host-a" });
  assert.throws(
    () =>
      applyIntent(model, {
        type: "addInstance",
        diagramId: child.id,
        instance: { id: "host-instance", element: "host-a", count: 1, x: 80, y: 80 },
      }),
    /cannot place.*own child drawing/i,
  );

  // The parent view keeps the host placement.
  const parent = model.diagrams.find((d) => d.id === "environment-b")!;
  assert.deepEqual(
    parent.placements.map((p) => p.element),
    ["host-a"],
  );
});

test("resolves the real deployment child when a root title occupies its preferred ID", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addDeployment", title: "Deployment Host A" });
  model = applyIntent(model, { type: "addDeployment", title: "Environment B" });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "environment-b",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  assert.equal(ownedChildDiagramId(model, "host-a"), "host-a-deployment");
  assert.equal(parentDiagramId(model, "host-a-deployment"), "environment-b");
  const instance = { id: "host-instance", element: "host-a", count: 1, x: 80, y: 80 };
  const changed = applyIntent(model, {
    type: "addInstance",
    diagramId: "deployment-host-a",
    instance,
  });
  assert.equal(changed.diagrams.find((view) => view.id === "deployment-host-a")?.scope, undefined);
  assert.throws(
    () => applyIntent(model, { type: "addInstance", diagramId: "host-a-deployment", instance }),
    /own child drawing/,
  );
  model = applyIntent(model, {
    type: "editElement",
    diagramId: "environment-b",
    previousId: "host-a",
    element: { id: "host-renamed", kind: "node", name: "Renamed Host", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  model = decodeModel(encodeModel(model));
  assert.equal(ownedChildDiagramId(model, "host-renamed"), "host-a-deployment");
  assert.equal(
    model.diagrams.find((view) => view.id === "deployment-host-a")?.title,
    "Deployment Host A",
  );
  assert.equal(
    model.diagrams.find((view) => view.id === "host-a-deployment")?.title,
    "Renamed Host deployment",
  );
});

test("leaves indistinguishable legacy deployment drawings unassigned", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addDeployment", title: "Deployment Host A" });
  model = applyIntent(model, { type: "addDeployment", title: "Environment B" });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "environment-b",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  model.diagrams.find((view) => view.id === "deployment-host-a")!.title = "Host A deployment";
  delete model.diagrams.find((view) => view.id === "host-a-deployment")!.scope;
  model = decodeModel(encodeModel(model));
  assert.equal(ownedChildDiagramId(model, "host-a"), null);
  assert.deepEqual(
    breadcrumbTrail(model, "deployment-host-a").map((view) => view.id),
    ["deployment-host-a"],
  );
  const after = applyIntent(model, {
    type: "addInstance",
    diagramId: "deployment-host-a",
    instance: { id: "host-instance", element: "host-a", count: 1, x: 80, y: 80 },
  });
  assert.equal(after.diagrams.find((view) => view.id === "deployment-host-a")?.scope, undefined);
});

test("retains ordinary legacy unscoped children without rewriting their saved IDs", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addDeployment", title: "Environment B" });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "environment-b",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  const child = model.diagrams.find((view) => view.id === "deployment-host-a")!;
  delete child.scope;
  model = decodeModel(encodeModel(model));
  assert.equal(ownedChildDiagramId(model, "host-a"), child.id);
  assert.deepEqual(
    breadcrumbTrail(model, child.id).map((view) => view.id),
    ["environment-b", child.id],
  );
  assert.throws(
    () =>
      applyIntent(model, {
        type: "addInstance",
        diagramId: child.id,
        instance: { id: "host-instance", element: "host-a", count: 1, x: 80, y: 80 },
      }),
    /own child drawing/,
  );
  const changed = applyIntent(model, {
    type: "addInstance",
    diagramId: child.id,
    instance: { id: "system-instance", element: "system-a", count: 1, x: 80, y: 80 },
  });
  assert.equal(changed.diagrams.find((view) => view.id === child.id)?.scope?.element, "host-a");
  const renamed = applyIntent(model, {
    type: "editElement",
    diagramId: "environment-b",
    previousId: "host-a",
    element: { id: "host-b", kind: "node", name: "Host B", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  assert.equal(ownedChildDiagramId(decodeModel(encodeModel(renamed)), "host-b"), child.id);
});

test("deployment breadcrumbs stop on cyclic legacy parent placements", () => {
  let model = applyIntent(acceptanceScene(), { type: "addDeployment", title: "Environment B" });
  for (const [id, name] of [
    ["host-a", "Host A"],
    ["host-b", "Host B"],
  ]) {
    model = applyIntent(model, {
      type: "addElement",
      diagramId: "environment-b",
      element: { id, kind: "node", name, responsibility: "" },
      position: { x: 120, y: 120 },
      focal: false,
    });
  }
  const parent = model.diagrams.find((view) => view.id === "environment-b")!;
  const first = model.diagrams.find((view) => view.id === "deployment-host-a")!;
  const second = model.diagrams.find((view) => view.id === "deployment-host-b")!;
  delete first.scope;
  delete second.scope;
  [second.placements, first.placements] = parent.placements.map((placement) => [placement]);
  parent.placements = [];
  const reopened = decodeModel(encodeModel(model));
  const ids = breadcrumbTrail(reopened, first.id).map((view) => view.id);
  assert.deepEqual(ids, [second.id, first.id]);
});

test("a rename follows into the owned child view's title (feature :13)", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addDeployment", title: "Environment B" });
  // The node lands with the default name; the auto-created child view is titled
  // from it ("Node deployment"). Renaming through editElement must retitle the
  // owned view — otherwise a host renamed after placement still drills into
  // "Node deployment".
  model = applyIntent(model, {
    diagramId: "environment-b",
    type: "addElement",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  model = applyIntent(model, {
    diagramId: "environment-b",
    type: "editElement",
    previousId: "host-a",
    element: { id: "host-a", kind: "node", name: "Renamed Host", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  const child = model.diagrams.find((d) => d.id === "deployment-host-a")!;
  assert.equal(child.title, "Renamed Host deployment");
  // A C4 system rename follows the same way (the containers view is scoped from
  // add time, so it resolves through the scope lookup).
  let c4 = acceptanceScene();
  c4 = applyIntent(c4, {
    diagramId: "context",
    type: "editElement",
    previousId: "system-a",
    element: { ...systemA, name: "System A renamed" },
    position: { x: 200, y: 100 },
    focal: true,
  });
  assert.equal(
    c4.diagrams.find((d) => d.id === "containers-system-a")!.title,
    "System A renamed containers",
  );
});

test("rename and delete apply to deployment diagrams (feature :71/:77)", () => {
  let model = acceptanceScene();
  model = applyIntent(model, { type: "addDeployment", title: "Environment A" });
  model = applyIntent(model, {
    diagramId: "environment-a",
    type: "addElement",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  model = applyIntent(model, {
    diagramId: "environment-a",
    type: "renameDiagram",
    title: "Renamed Environment A",
  });
  assert.equal(
    model.diagrams.find((d) => d.id === "environment-a")!.title,
    "Renamed Environment A",
  );
  // Deleting the view retires it and its placements; the element survives.
  const after = applyIntent(model, { type: "deleteDiagram", diagramId: "environment-a" });
  assert.equal(
    after.diagrams.find((d) => d.id === "environment-a"),
    undefined,
  );
  assert.ok(after.elements.find((e) => e.id === "host-a"));
  const retained = after.diagrams.find((d) => d.id === "deployment-host-a");
  assert.ok(retained, "the generated child drawing is retained");
  assert.equal(retained.scope, undefined, "the empty child is detached");
  assert.deepEqual(decodeModel(encodeModel(after)), after);
});

test("describeIntent labels the deployment-diagram edits", () => {
  const model = applyIntent(newModel("Model A"), { type: "addDeployment", title: "Environment B" });
  assert.equal(
    describeIntent(model, { type: "addDeployment", title: "Environment C" }),
    "Create deployment diagram Environment C",
  );
});

/** The #17 scene: Environment B with Host A and Runtime A nested inside it,
 * plus Application B as a container of System B — the shared element every
 * instance refers to (feature :29). */
function instanceScene(): Model {
  let model = acceptanceScene();
  // System B joins the context so its scoped container view exists (the
  // addElement auto-creates it), and Application B is placed inside it.
  model = applyIntent(model, {
    diagramId: "context",
    type: "addElement",
    element: systemB,
    position: { x: 400, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    diagramId: "containers-system-b",
    type: "addElement",
    element: { id: "app-b", kind: "container", name: "Application B", responsibility: "" },
    position: { x: 400, y: 100 },
    focal: false,
  });
  model = applyIntent(model, { type: "addDeployment", title: "Environment B" });
  model = applyIntent(model, {
    diagramId: "environment-b",
    type: "addElement",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  model = applyIntent(model, {
    diagramId: "deployment-host-a",
    type: "addElement",
    element: { id: "runtime-a", kind: "node", name: "Runtime A", responsibility: "" },
    position: { x: 80, y: 80 },
    focal: false,
  });
  return model;
}

test("an instance refers to the shared element and is diagram-local (feature :29)", () => {
  let model = instanceScene();
  // The application instance lands on Runtime A's child view.
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "addInstance",
    instance: { id: "inst-1", element: "app-b", count: 1, x: 80, y: 80 },
  });
  const view = model.diagrams.find((d) => d.id === "deployment-runtime-a")!;
  assert.equal(view.instances?.length, 1);
  assert.deepEqual(view.instances![0], {
    id: "inst-1",
    element: "app-b",
    count: 1,
    x: 80,
    y: 80,
  });
  // The instance refers to Application B in the model — the shared element is
  // untouched by the placement.
  assert.ok(model.elements.find((e) => e.id === "app-b"));
  // The reference resolves through the schema's unknown-element check too.
  const bad = { ...model, diagrams: model.diagrams };
  bad.diagrams[bad.diagrams.length - 1] = {
    ...bad.diagrams[bad.diagrams.length - 1],
    instances: [{ id: "inst-2", element: "missing", count: 1, x: 0, y: 0 }],
  };
  assert.throws(() => validateModel(bad), /unknown element reference/);
});

test("several instances of one element coexist on one view (feature :52)", () => {
  let model = instanceScene();
  // Four Application B replicas on Host A's child view: four instances, each
  // with its own identity, all referring to the same container.
  for (let i = 1; i <= 4; i++)
    model = applyIntent(model, {
      diagramId: "deployment-runtime-a",
      type: "addInstance",
      instance: { id: "inst-" + i, element: "app-b", count: 1, x: 60 * i, y: 80 },
    });
  const view = model.diagrams.find((d) => d.id === "deployment-runtime-a")!;
  assert.equal(view.instances?.length, 4);
  assert.deepEqual([...new Set(view.instances!.map((i) => i.element))], ["app-b"]);
});

test("a replica count is per environment and editable (feature :59)", () => {
  let model = instanceScene();
  // Environment B's host carries one instance; a second environment carries
  // its own.
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "addInstance",
    instance: { id: "inst-b", element: "app-b", count: 1, x: 80, y: 80 },
  });
  model = applyIntent(model, { type: "addDeployment", title: "Environment A" });
  model = applyIntent(model, {
    diagramId: "environment-a",
    type: "addElement",
    element: { id: "test-host", kind: "node", name: "Test Host", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  model = applyIntent(model, {
    diagramId: "deployment-test-host",
    type: "addInstance",
    instance: { id: "inst-a", element: "app-b", count: 1, x: 80, y: 80 },
  });
  // Changing Environment B's count to four leaves Environment A's at one.
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "editInstance",
    instance: { id: "inst-b", element: "app-b", count: 4, x: 80, y: 80 },
  });
  const b = model.diagrams.find((d) => d.id === "deployment-runtime-a")!;
  const a = model.diagrams.find((d) => d.id === "deployment-test-host")!;
  assert.equal(b.instances?.find((i) => i.id === "inst-b")!.count, 4);
  assert.equal(a.instances?.find((i) => i.id === "inst-a")!.count, 1);
});

test("an edit keeps the placement's reference and a move repositions one instance (feature :65)", () => {
  let model = instanceScene();
  // Two individually placed instances of Application B on Host A.
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "addInstance",
    instance: { id: "inst-1", element: "app-b", count: 1, x: 60, y: 80 },
  });
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "addInstance",
    instance: { id: "inst-2", element: "app-b", count: 1, x: 120, y: 80 },
  });
  // Moving the second instance to another position (Host B's view in the
  // feature; here a distinct spot on the same drawing) keeps both referring to
  // Application B.
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "moveInstance",
    instanceId: "inst-2",
    position: { x: 400, y: 300 },
  });
  const view = model.diagrams.find((d) => d.id === "deployment-runtime-a")!;
  assert.deepEqual(
    view.instances!.map((i) => [i.id, i.x, i.y]),
    [
      ["inst-1", 60, 80],
      ["inst-2", 400, 300],
    ],
  );
  assert.deepEqual([...new Set(view.instances!.map((i) => i.element))], ["app-b"]);
});

test("deleting an instance retires it and keeps the shared element (feature :77)", () => {
  let model = instanceScene();
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "addInstance",
    instance: { id: "inst-1", element: "app-b", count: 1, x: 80, y: 80 },
  });
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "deleteInstance",
    instanceId: "inst-1",
  });
  const view = model.diagrams.find((d) => d.id === "deployment-runtime-a")!;
  assert.equal(view.instances?.length, 0);
  // Application B and its other placements are intact.
  assert.ok(model.elements.find((e) => e.id === "app-b"));
});

test("undo restores an environment's instances with the same count (feature :83)", () => {
  let model = instanceScene();
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "addInstance",
    instance: { id: "inst-1", element: "app-b", count: 4, x: 80, y: 80 },
  });
  const before = model;
  // Deleting the view is one changeset; undoing it restores the diagram with
  // its instances and counts intact.
  const after = applyIntent(model, { type: "deleteDiagram", diagramId: "deployment-runtime-a" });
  assert.equal(
    after.diagrams.find((d) => d.id === "deployment-runtime-a"),
    undefined,
  );
  const history = new EditHistory();
  history.record("Delete Host A deployment", before, after);
  const restored = history.undo()!;
  const view = restored.before.diagrams.find((d) => d.id === "deployment-runtime-a")!;
  assert.equal(view.instances?.length, 1);
  assert.equal(view.instances![0].count, 4);
});

test("an instance survives the portable round trip", () => {
  let model = instanceScene();
  model = applyIntent(model, {
    diagramId: "deployment-runtime-a",
    type: "addInstance",
    instance: { id: "inst-1", element: "app-b", count: 3, x: 80, y: 80 },
  });
  const decoded = decodeModel(encodeModel(model));
  const view = decoded.diagrams.find((d) => d.id === "deployment-runtime-a")!;
  assert.deepEqual(view.instances, [{ id: "inst-1", element: "app-b", count: 3, x: 80, y: 80 }]);
});

test("describeIntent labels the instance edits", () => {
  const model = instanceScene();
  assert.equal(
    describeIntent(model, {
      diagramId: "deployment-runtime-a",
      type: "addInstance",
      instance: { id: "inst-1", element: "app-b", count: 1, x: 0, y: 0 },
    }),
    "Add instance of Application B",
  );
});

test("portable import refuses a node with its sole home on its own deployment child", () => {
  let model = applyIntent(acceptanceScene(), { type: "addDeployment", title: "Environment B" });
  model = applyIntent(model, {
    diagramId: "environment-b",
    type: "addElement",
    element: { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    position: { x: 120, y: 120 },
    focal: false,
  });
  const parent = model.diagrams.find(({ id }) => id === "environment-b")!;
  const child = model.diagrams.find(({ id }) => id === "deployment-host-a")!;
  child.placements = [...parent.placements];
  const legacy = decodeModel(JSON.stringify(model));
  assert.equal(parentDiagramId(legacy, child.id), parent.id);
  assert.deepEqual(legacy.diagrams.find(({ id }) => id === child.id)?.placements, child.placements);
  parent.placements = [];
  assert.equal(parentDiagramId(model, child.id), null);
  // JSON is valid YAML. Bypass encodeModel, which also validates, to exercise import.
  assert.throws(
    () => decodeModel(JSON.stringify(model)),
    /scoped element must be placed on its parent view/,
  );
});
