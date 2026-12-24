import test from "node:test";
import assert from "node:assert/strict";
import { newModel, applyIntent, childDiagramId } from "../src/context";
import { validateModel } from "../src/schema";
import { encodeModel, decodeModel } from "../src/portable";
import type { Model, Element } from "../src/types";

// Archie #10 (design code constructs inside a component) — model-layer suite:
// the code construct kinds a component's code view draws. The hierarchy
// scaffolding (scoped code diagrams, parentDiagramId ties) is exercised by
// hierarchy.test.ts; this suite pins the construct kinds themselves: they
// validate, place, connect, survive the portable round trip, own no child view,
// and obey the existing element invariants (focal, shape).

const systemA: Element = {
  id: "system-a",
  kind: "system",
  name: "System A",
  responsibility: "Handles requests",
};
const containerA: Element = {
  id: "container-a",
  kind: "container",
  name: "Container A",
  responsibility: "Stores data",
};
const componentA: Element = {
  id: "component-a",
  kind: "component",
  name: "Component A",
  responsibility: "Encapsulates logic",
};

/** The full hierarchy down to Component A's code view: context -> containers ->
 * components, every expandable add auto-creating the next scoped view. */
function codeScene(): Model {
  let model = newModel("Model A");
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: systemA,
    position: { x: 100, y: 100 },
    focal: true,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "containers-system-a",
    element: containerA,
    position: { x: 100, y: 100 },
    focal: false,
  });
  return applyIntent(model, {
    type: "addElement",
    diagramId: "components-container-a",
    element: componentA,
    position: { x: 100, y: 100 },
    focal: false,
  });
}

function construct(id: string, kind: Element["kind"], detail: string): Element {
  return { id, kind, name: kind + "-" + id, responsibility: detail };
}

test("every code construct kind validates on a code view", () => {
  const kinds: Element["kind"][] = ["class", "interface", "function", "type", "table"];
  let model = codeScene();
  for (const kind of kinds) {
    model = applyIntent(model, {
      type: "addElement",
      diagramId: "code-component-a",
      element: construct("c-" + kind, kind, "detail for " + kind),
      position: { x: 100, y: 100 },
      focal: false,
    });
  }
  const view = model.diagrams.find((d) => d.id === "code-component-a")!;
  assert.equal(view.kind, "code");
  assert.equal(view.placements.length, 5);
  // Re-validating the saved shape is the portable contract's gate.
  validateModel(JSON.parse(JSON.stringify(model)));
});

test("a code construct's detail rides the responsibility field", () => {
  const model = applyIntent(codeScene(), {
    type: "addElement",
    diagramId: "code-component-a",
    element: {
      id: "interface-b",
      kind: "interface",
      name: "Interface B",
      responsibility: "apply(value): Result",
    },
    position: { x: 120, y: 140 },
    focal: false,
  });
  const element = model.elements.find((e) => e.id === "interface-b")!;
  assert.equal(element.responsibility, "apply(value): Result");
  const placement = model.diagrams
    .find((d) => d.id === "code-component-a")!
    .placements.find((p) => p.element === "interface-b")!;
  assert.deepEqual(placement, { element: "interface-b", x: 120, y: 140 });
});

test("an implements relationship connects two code constructs on the code view", () => {
  let model = codeScene();
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "code-component-a",
    element: { id: "class-d", kind: "class", name: "Class D", responsibility: "orderId: string" },
    position: { x: 100, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "code-component-a",
    element: {
      id: "interface-b",
      kind: "interface",
      name: "Interface B",
      responsibility: "apply(value): Result",
    },
    position: { x: 300, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addArrow",
    diagramId: "code-component-a",
    arrow: { id: "implements-d", source: "class-d", target: "interface-b", label: "implements" },
  });
  const view = model.diagrams.find((d) => d.id === "code-component-a")!;
  assert.deepEqual(view.relationships, ["implements-d"]);
  const arrow = model.relationships.find((r) => r.id === "implements-d")!;
  assert.equal(arrow.source, "class-d");
  assert.equal(arrow.target, "interface-b");
  assert.equal(arrow.label, "implements");
});

test("a code construct survives the portable round trip", () => {
  let model = codeScene();
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "code-component-a",
    element: construct("table-a", "table", "id (PK)"),
    position: { x: 100, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "code-component-a",
    element: construct("table-b", "table", "parent_id"),
    position: { x: 300, y: 100 },
    focal: false,
  });
  model = applyIntent(model, {
    type: "addArrow",
    diagramId: "code-component-a",
    arrow: { id: "fk", source: "table-b", target: "table-a", label: "foreign key" },
  });
  const round = decodeModel(encodeModel(model));
  assert.deepEqual(round, model);
  const tableA = round.elements.find((e) => e.id === "table-a")!;
  assert.equal(tableA.kind, "table");
  assert.equal(tableA.responsibility, "id (PK)");
});

test("a code construct owns no child view and cannot be expanded", () => {
  const model = applyIntent(codeScene(), {
    type: "addElement",
    diagramId: "code-component-a",
    element: construct("class-d", "class", "orderId: string"),
    position: { x: 100, y: 100 },
    focal: false,
  });
  assert.equal(childDiagramId(model, "class-d"), null);
  assert.throws(
    () =>
      applyIntent(model, {
        type: "expandElement",
        diagramId: "code-component-a",
        elementId: "class-d",
      }),
    /Only a software system, container, component or node can be expanded/,
  );
});

test("a code construct cannot become the focal system", () => {
  const model = codeScene();
  assert.throws(
    () =>
      applyIntent(model, {
        type: "addElement",
        diagramId: "code-component-a",
        element: { id: "class-d", kind: "class", name: "Class D", responsibility: "" },
        position: { x: 100, y: 100 },
        focal: true,
      }),
    /Only one software system can be focal/,
  );
});

test("a code construct cannot carry a specialised shape", () => {
  const model = codeScene();
  assert.throws(
    () =>
      applyIntent(model, {
        type: "addElement",
        diagramId: "code-component-a",
        element: {
          id: "table-a",
          kind: "table",
          name: "Table A",
          responsibility: "",
          shape: "cylinder",
        },
        position: { x: 100, y: 100 },
        focal: false,
      }),
    /only containers can carry a specialised shape/,
  );
});
