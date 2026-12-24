import assert from "node:assert/strict";
import test from "node:test";
import { applyIntent, newModel, type Element, type Model } from "@archie/model/context";
import { buildScene } from "@archie/editor/scene";
import { extraDrawingIntent } from "../src/agent/authoring-gaps";

function author(model: Model, diagramId: string, action: string, args: Record<string, unknown>) {
  const diagram = model.diagrams.find(({ id }) => id === diagramId);
  assert.ok(diagram);
  return applyIntent(model, extraDrawingIntent(action, args, model, diagram).intent);
}

function fixture() {
  let model = newModel("Authoring fixtures");
  function add(diagramId: string, id: string, kind: Element["kind"]) {
    model = applyIntent(model, {
      type: "addElement",
      diagramId,
      element: { id, kind, name: id, responsibility: "" },
      position: { x: 20, y: 20 },
      focal: id === "system",
    });
  }
  const child = (id: string) => {
    const view = model.diagrams.find(({ scope }) => scope?.element === id);
    assert.ok(view);
    return view.id;
  };
  add("context", "system", "system");
  add("context", "external", "system");
  const containers = child("system");
  add(containers, "web", "container");
  add(containers, "storage", "container");
  const components = child("web");
  add(components, "routing", "component");
  const code = child("routing");
  return { model, containers, components, code };
}

test("code constructs render, keep multiline descriptions, and connect by actual element IDs", () => {
  let { model, code } = fixture();
  for (const [index, kind] of ["interface", "function", "type", "table"].entries()) {
    model = author(model, code, "add_code_construct", {
      kind,
      name: kind,
      responsibility: "First line\nSecond line",
      x: 200 + index * 260,
      y: 250,
    });
    const element = model.elements.find(({ id }) => id === kind);
    assert.equal(element?.kind, kind);
    assert.equal(element.responsibility, "First line\nSecond line");
  }
  model = author(model, code, "add_relationship", {
    source: "function",
    target: "table",
    label: "Reads rows",
  });
  assert.equal(model.relationships[0]?.source, "function");
  assert.equal(model.relationships[0]?.target, "table");
  assert.throws(() =>
    author(model, "context", "add_code_construct", {
      kind: "function",
      name: "Out of scope",
      x: 0,
      y: 0,
    }),
  );
});

test("a new child relationship reveals its referenced parent endpoint without changing the parent drawing", () => {
  let { model, containers } = fixture();
  const originalModel = model;
  const find = (source: Model) => source.diagrams.find(({ id }) => id === containers)!;
  assert.equal(buildScene(model, find(model)).ghosts.length, 0);
  model = author(model, containers, "add_relationship", {
    source: "web",
    target: "external",
    label: "Requests a quote",
    protocol: "HTTPS",
  });
  assert.deepEqual(
    model.diagrams.find(({ id }) => id === "context"),
    originalModel.diagrams[0],
  );
  assert.deepEqual(
    buildScene(model, find(model)).ghosts.map(({ item }) => item.id),
    ["external"],
  );
  assert.equal(find(model).relationships[0], "requests-a-quote");
  assert.throws(() =>
    author(model, containers, "add_relationship", {
      source: "routing",
      target: "external",
      label: "Wrong scope",
    }),
  );
});

test("placement keeps a reference outside its home and creates deployment instances", () => {
  let { model, components } = fixture();
  const original = model;
  model = author(model, components, "place_element", { elementId: "external", x: 500, y: 250 });
  assert.deepEqual(model.elements, original.elements);
  assert.deepEqual(model.diagrams.find(({ id }) => id === components)?.placements.at(-1), {
    element: "external",
    x: 500,
    y: 250,
    reference: true,
  });
  assert.throws(() =>
    author(model, components, "place_element", { elementId: "web", x: 500, y: 250 }),
  );
  model = applyIntent(model, { type: "addDeployment", title: "Production" });
  model = author(model, "production", "add_infrastructure_node", {
    name: "Load balancer",
    technology: "Nginx",
    x: 50,
    y: 75,
  });
  assert.equal(model.elements.at(-1)?.kind, "infrastructure");
  assert.ok(!model.diagrams.some(({ scope }) => scope?.element === "load-balancer"));
  model = author(model, "production", "place_element", {
    elementId: "web",
    count: 3,
    x: 300,
    y: 75,
  });
  model = author(model, "production", "add_relationship", {
    source: "load-balancer",
    target: "web",
    label: "Routes requests",
  });
  const deployment = model.diagrams.find(({ id }) => id === "production");
  assert.equal(deployment?.instances?.[0].count, 3);
  assert.deepEqual(deployment?.relationships, ["routes-requests"]);
});

test("interactions use local participants on both dynamic styles", () => {
  let { model } = fixture();
  for (const style of ["numbered", "sequence"] as const) {
    model = applyIntent(model, { type: "addDynamic", title: style, style });
    model = author(model, style, "place_element", { elementId: "system", x: 100, y: 60 });
    model = author(model, style, "place_element", { elementId: "external", x: 400, y: 60 });
    model = author(model, style, "add_interaction", {
      source: "system",
      target: "external",
      label: "Requests access",
    });
    assert.equal(
      model.diagrams.find(({ id }) => id === style)?.steps?.[0].label,
      "Requests access",
    );
    assert.throws(() =>
      author(model, style, "add_interaction", {
        source: "system",
        target: "web",
        label: "Not placed",
      }),
    );
  }
  assert.deepEqual(model.relationships, []);
});

test("visual groups contain only distinct, currently ungrouped local cards", () => {
  let { model, containers } = fixture();
  model = author(model, containers, "add_visual_group", {
    label: "Public services",
    elementIds: ["web", "storage"],
  });
  assert.deepEqual(model.diagrams.find(({ id }) => id === containers)?.visualGroups, [
    { id: "public-services", label: "Public services", members: ["web", "storage"] },
  ]);
  assert.throws(() =>
    author(model, containers, "add_visual_group", {
      label: "Overlap",
      elementIds: ["web", "external"],
    }),
  );
});
