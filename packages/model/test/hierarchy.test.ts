import test from "node:test";
import assert from "node:assert/strict";
import {
  newModel,
  applyIntent,
  childDiagramId,
  parentDiagramId,
  breadcrumbTrail,
  expandDiagramId,
} from "../src/context";
import { validateModel } from "../src/schema";
import { encodeModel, decodeModel } from "../src/portable";
import { describeIntent, EditHistory } from "../src/history";
import type { Model, Element, Intent } from "../src/types";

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

/** Person A, focal System A and System B, all placed on the context diagram. Each
 * expandable system add also auto-creates its empty scoped containers view. */
function hierarchyScene(): Model {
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
    type: "addElement",
    diagramId: "context",
    element: systemB,
    position: { x: 400, y: 100 },
    focal: false,
  });
}

/** The full hierarchy: System A on the context, Container A on System A's containers view,
 * Component A on Container A's components view. Every expandable add auto-creates the next
 * scoped view, so the chain context -> containers -> components -> code all exists. */
function deepScene(): Model {
  let model = hierarchyScene();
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

test("addElement auto-creates an empty scoped containers diagram for a system", () => {
  const model = hierarchyScene();
  const view = model.diagrams.find((d) => d.id === "containers-system-a");
  assert.ok(view);
  assert.equal(view.kind, "container");
  assert.equal(view.title, "System A containers");
  assert.deepEqual(view.scope, { element: "system-a" });
  assert.deepEqual(view.placements, []);
  assert.deepEqual(view.relationships, []);
  assert.equal(childDiagramId(model, "system-a"), "containers-system-a");
  // The context diagram is untouched by the auto-created view.
  const context = model.diagrams.find((d) => d.kind === "context")!;
  assert.equal(context.placements.length, 3);
});

test("addElement auto-creates the child diagram for a neighbouring system too", () => {
  const model = hierarchyScene();
  assert.equal(childDiagramId(model, "system-b"), "containers-system-b");
  const view = model.diagrams.find((d) => d.id === "containers-system-b");
  assert.ok(view);
  assert.equal(view.kind, "container");
  assert.equal(view.title, "System B containers");
  assert.deepEqual(view.scope, { element: "system-b" });
});

test("addElement auto-creates component and code diagrams down the hierarchy", () => {
  const model = deepScene();
  assert.equal(childDiagramId(model, "container-a"), "components-container-a");
  assert.equal(childDiagramId(model, "component-a"), "code-component-a");
  const componentView = model.diagrams.find((d) => d.id === "components-container-a");
  assert.ok(componentView);
  assert.equal(componentView.kind, "component");
  assert.equal(componentView.title, "Container A components");
  assert.deepEqual(componentView.scope, { element: "container-a" });
  const codeView = model.diagrams.find((d) => d.id === "code-component-a");
  assert.ok(codeView);
  assert.equal(codeView.kind, "code");
  assert.equal(codeView.title, "Component A code");
  assert.deepEqual(codeView.scope, { element: "component-a" });
});

test("addElement does not auto-create a child diagram for a person", () => {
  const model = hierarchyScene();
  assert.equal(childDiagramId(model, "person-a"), null);
  assert.equal(
    model.diagrams.some((d) => d.scope?.element === "person-a"),
    false,
  );
});

test("undoing an expandable add removes the element and its child diagram together", () => {
  const intent: Intent = {
    type: "addElement",
    diagramId: "context",
    element: systemA,
    position: { x: 200, y: 100 },
    focal: true,
  };
  const before = newModel("Model A");
  const after = applyIntent(before, intent);
  const history = new EditHistory();
  history.record(describeIntent(before, intent), before, after);
  assert.equal(history.undoLabel, "Add System A");
  const entry = history.undo();
  assert.ok(entry);
  assert.equal(entry.label, "Add System A");
  // The post-add model carried the element and its scoped view as one changeset.
  assert.equal(entry.after.elements.length, 1);
  assert.equal(childDiagramId(entry.after, "system-a"), "containers-system-a");
  // Undoing restores the pre-add model: no element, no scoped view.
  assert.equal(entry.before.elements.length, 0);
  assert.equal(childDiagramId(entry.before, "system-a"), null);
  assert.equal(entry.before.diagrams.length, 1);
});

test("expandElement rejects an unknown element and a non-expandable kind", () => {
  const model = hierarchyScene();
  assert.throws(
    () => applyIntent(model, { type: "expandElement", diagramId: "context", elementId: "nope" }),
    /Unknown element\./,
  );
  assert.throws(
    () =>
      applyIntent(model, {
        type: "expandElement",
        diagramId: "context",
        elementId: "person-a",
      }),
    /Only a software system, container, component or node can be expanded\./,
  );
});

test("expandElement rejects re-expansion for every expandable kind", () => {
  const model = deepScene();
  assert.throws(
    () =>
      applyIntent(model, { type: "expandElement", diagramId: "context", elementId: "system-a" }),
    /System A already has a containers diagram\./,
  );
  assert.throws(
    () =>
      applyIntent(model, {
        type: "expandElement",
        diagramId: "containers-system-a",
        elementId: "container-a",
      }),
    /Container A already has a component diagram\./,
  );
  assert.throws(
    () =>
      applyIntent(model, {
        type: "expandElement",
        diagramId: "components-container-a",
        elementId: "component-a",
      }),
    /Component A already has a code diagram\./,
  );
});

test("expandElement rejects an unknown originating view", () => {
  assert.throws(
    () =>
      applyIntent(hierarchyScene(), {
        type: "expandElement",
        diagramId: "nope",
        elementId: "system-a",
      }),
    /Unknown drawing\./,
  );
});

test("expandElement requires the element to be placed on its parent view", () => {
  // A system placed only on a containers view (not on the context) fails the tie. This
  // model is hand-crafted because auto-creation keeps every added system's tie satisfied.
  const stray = validateModel({
    format: "archie-model",
    version: 1,
    theme: "archie-light-1",
    name: "Model A",
    focalSystem: null,
    elements: [
      { id: "system-x", kind: "system", name: "System X", responsibility: "Owns a view" },
      { id: "system-a", kind: "system", name: "System A", responsibility: "Placed off-context" },
    ],
    relationships: [],
    diagrams: [
      {
        id: "context",
        kind: "context",
        title: "System context",
        placements: [{ element: "system-x", x: 0, y: 0 }],
        relationships: [],
      },
      {
        id: "containers-system-x",
        kind: "container",
        title: "System X containers",
        scope: { element: "system-x" },
        placements: [{ element: "system-a", x: 100, y: 100 }],
        relationships: [],
      },
    ],
  });
  assert.throws(
    () =>
      applyIntent(stray, {
        type: "expandElement",
        diagramId: "context",
        elementId: "system-a",
      }),
    /Place the software system on the system context before expanding it\./,
  );
});

test("expandElement legacy create may be issued from any view; the tie always checks the parent", () => {
  const legacy: Model = structuredClone(hierarchyScene());
  // Remove the auto-created view so the legacy create path is reachable again.
  legacy.diagrams = legacy.diagrams.filter((d) => d.id !== "containers-system-a");
  const model = applyIntent(legacy, {
    type: "expandElement",
    diagramId: "containers-system-b",
    elementId: "system-a",
  });
  const view = model.diagrams.find((d) => d.id === "containers-system-a");
  assert.ok(view);
  assert.equal(view.kind, "container");
  assert.equal(childDiagramId(model, "system-a"), "containers-system-a");
});

test("expandDiagramId falls back when the deterministic id is taken", () => {
  // A hand-crafted model where an element occupies the deterministic child id and the
  // system has no diagram yet, so the create path falls back to a suggested id.
  const crowded = validateModel({
    format: "archie-model",
    version: 1,
    theme: "archie-light-1",
    name: "Model A",
    focalSystem: null,
    elements: [
      { id: "system-a", kind: "system", name: "System A", responsibility: "Handles requests" },
      {
        id: "containers-system-a",
        kind: "person",
        name: "Distractor",
        responsibility: "Occupies the deterministic id",
      },
    ],
    relationships: [],
    diagrams: [
      {
        id: "context",
        kind: "context",
        title: "System context",
        placements: [
          { element: "system-a", x: 0, y: 0 },
          { element: "containers-system-a", x: 200, y: 0 },
        ],
        relationships: [],
      },
    ],
  });
  assert.equal(expandDiagramId(crowded, "system-a"), "system-a-containers");
  const model = applyIntent(crowded, {
    type: "expandElement",
    diagramId: "context",
    elementId: "system-a",
  });
  const view = model.diagrams.find((d) => d.scope?.element === "system-a");
  assert.equal(view?.id, "system-a-containers");
  assert.equal(view?.title, "System A containers");
});

test("one container diagram per system is enforced", () => {
  const duplicated: Model = structuredClone(hierarchyScene());
  duplicated.diagrams.push({
    id: "containers-system-a-copy",
    kind: "container",
    title: "System A containers",
    scope: { element: "system-a" },
    placements: [],
    relationships: [],
  });
  assert.throws(
    () => validateModel(duplicated),
    /another container diagram already has this scope/,
  );
});

test("one code diagram per component is enforced", () => {
  const duplicated: Model = structuredClone(deepScene());
  duplicated.diagrams.push({
    id: "code-component-a-copy",
    kind: "code",
    title: "Component A code",
    scope: { element: "component-a" },
    placements: [],
    relationships: [],
  });
  assert.throws(() => validateModel(duplicated), /another code diagram already has this scope/);
});

test("parentDiagramId resolves the parent view through the owner's host kind", () => {
  const scene = deepScene();
  assert.equal(parentDiagramId(scene, "containers-system-a"), "context");
  assert.equal(parentDiagramId(scene, "components-container-a"), "containers-system-a");
  assert.equal(parentDiagramId(scene, "code-component-a"), "components-container-a");
  // The context has no scope, hence no parent.
  assert.equal(parentDiagramId(scene, "context"), null);
});

test("breadcrumbTrail resolves the full chain and stops at a vanished origin", () => {
  const scene = deepScene();
  // Origin absent from this model: empty trail, no throw.
  assert.deepEqual(breadcrumbTrail(scene, "code-component-z"), []);
  // A fully resolvable trail from the context down to the code view.
  assert.deepEqual(
    breadcrumbTrail(scene, "code-component-a").map((d) => d.id),
    ["context", "containers-system-a", "components-container-a", "code-component-a"],
  );
});

test("placeExisting is placement-only and never auto-creates a child diagram", () => {
  const scene = deepScene();
  const before = scene.diagrams.length;
  const model = applyIntent(scene, {
    type: "placeExisting",
    diagramId: "containers-system-b",
    elementId: "container-a",
    position: { x: 50, y: 50 },
  });
  assert.equal(model.diagrams.length, before);
  const target = model.diagrams.find((d) => d.id === "containers-system-b")!;
  assert.ok(target.placements.some((p) => p.element === "container-a"));
});

test("protocol parses when present and stays absent when not", () => {
  const scene = hierarchyScene();
  const withProtocol = applyIntent(scene, {
    type: "addArrow",
    diagramId: "context",
    arrow: {
      id: "arrow-1",
      source: "system-a",
      target: "system-b",
      label: "Uses the system",
      protocol: "HTTPS",
    },
  });
  const rel = withProtocol.relationships.find((r) => r.id === "arrow-1")!;
  assert.equal(rel.protocol, "HTTPS");
  assert.deepEqual(decodeModel(encodeModel(withProtocol)), withProtocol);
  // A relationship without protocol serialises without the field.
  const without = applyIntent(scene, {
    type: "addArrow",
    diagramId: "context",
    arrow: { id: "arrow-2", source: "system-a", target: "system-b", label: "Plain" },
  });
  const text = encodeModel(without);
  assert.ok(!text.includes("protocol"));
  const rel2 = decodeModel(text).relationships.find((r) => r.id === "arrow-2")!;
  assert.equal(rel2.protocol, undefined);
});

test("the relationship schema stays strict about unknown fields", () => {
  assert.throws(
    () =>
      applyIntent(
        hierarchyScene(),
        JSON.parse(
          '{"type":"addArrow","diagramId":"context","arrow":{"id":"arrow-1","source":"system-a","target":"system-b","label":"x","extra":1}}',
        ),
      ),
    /Unrecognized/,
  );
});

test("author-chosen relationship ids survive encode/decode; duplicates are rejected", () => {
  const chosen = applyIntent(hierarchyScene(), {
    type: "addArrow",
    diagramId: "context",
    arrow: {
      id: "relationship-a",
      source: "system-a",
      target: "system-b",
      label: "Uses the system",
    },
  });
  assert.ok(encodeModel(chosen).includes("relationship-a"));
  assert.equal(decodeModel(encodeModel(chosen)).relationships[0]?.id, "relationship-a");
  assert.throws(
    () =>
      applyIntent(chosen, {
        type: "addArrow",
        diagramId: "context",
        arrow: {
          id: "relationship-a",
          source: "system-b",
          target: "system-a",
          label: "Back",
        },
      }),
    /duplicate identifier relationship-a/,
  );
});

test("describeIntent labels expansion from the pre-edit model", () => {
  const scene = hierarchyScene();
  assert.equal(
    describeIntent(scene, { type: "expandElement", diagramId: "context", elementId: "system-a" }),
    "Expand System A",
  );
});
