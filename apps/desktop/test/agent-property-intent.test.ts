import assert from "node:assert/strict";
import test from "node:test";
import { applyIntent, newModel, type Element, type Model } from "@archie/model/context";
import { propertyIntents, type PropertyRoute } from "../src/agent/property-intent";

type PatchArgs = Record<string, unknown> & { patch: unknown };

function drawing(model: Model, diagramId: string) {
  const result = model.diagrams.find(({ id }) => id === diagramId);
  assert.ok(result);
  return result;
}

function update(model: Model, diagramId: string, route: PropertyRoute, args: PatchArgs) {
  const result = propertyIntents(route, args, model, drawing(model, diagramId));
  return result.intents.reduce(applyIntent, model);
}

function fixture() {
  let model = newModel("Example", "archie-charcoal-amber-1");
  const add = (diagramId: string, id: string, kind: Element["kind"], x: number) => {
    model = applyIntent(model, {
      type: "addElement",
      diagramId,
      element: { id, kind, name: id, responsibility: "" },
      position: { x, y: 180 },
      focal: id === "system",
    });
  };
  add("context", "system", "system", 100);
  add("context", "outside", "system", 500);
  const containers = model.diagrams.find(({ scope }) => scope?.element === "system")!.id;
  add(containers, "app", "container", 100);
  add(containers, "db", "container", 400);
  add(containers, "queue", "container", 700);
  return { model, containers };
}

test("model properties persist and a partial update retains the other choices", () => {
  let { model } = fixture();
  model = update(model, "context", "properties.set_model_properties", {
    patch: {
      name: "Architecture",
      theme: "archie-slate-blue-1",
      style: "hand-drawn",
      font: "draw",
      fontSize: 20,
    },
  });
  assert.deepEqual(
    { name: model.name, theme: model.theme, presentation: model.presentation },
    {
      name: "Architecture",
      theme: "archie-slate-blue-1",
      presentation: { style: "hand-drawn", font: "draw", fontSize: 20 },
    },
  );
  model = update(model, "context", "properties.set_model_properties", { patch: { fontSize: 16 } });
  assert.deepEqual(model.presentation, { style: "hand-drawn", font: "draw", fontSize: 16 });
  assert.equal(model.theme, "archie-slate-blue-1");
});

test("element metadata is shared but appearance stays on the targeted depiction", () => {
  let { model, containers } = fixture();
  model = applyIntent(model, {
    type: "addDynamic",
    title: "Sequence",
    style: "sequence",
  });
  model = applyIntent(model, {
    type: "placeExisting",
    diagramId: "sequence",
    elementId: "app",
    position: { x: 40, y: 40 },
  });
  const sequence = drawing(model, "sequence");
  model = update(model, containers, "properties.set_element_properties", {
    elementId: "app",
    patch: {
      name: "Customer API",
      responsibility: "Routes requests",
      technology: "Node.js",
      shape: "shell",
      fill: "#0088FF",
      icon: "server",
      border: "dotted",
      alignment: "right",
      size: { width: 260, height: 110 },
    },
  });
  assert.deepEqual(
    model.elements.find(({ id }) => id === "app"),
    {
      id: "app",
      name: "Customer API",
      kind: "container",
      responsibility: "Routes requests",
      technology: "Node.js",
      shape: "shell",
    },
  );
  assert.deepEqual(drawing(model, "sequence"), sequence);
  const placement = () =>
    drawing(model, containers).placements.find(({ element }) => element === "app");
  assert.deepEqual(placement(), {
    element: "app",
    x: 100,
    y: 180,
    fill: "#0088ff",
    icon: "server",
    border: "dotted",
    alignment: "right",
    size: { width: 260, height: 110 },
  });
  model = update(model, containers, "properties.set_element_properties", {
    elementId: "app",
    patch: { fill: null, alignment: "center" },
  });
  assert.equal(placement()?.fill, undefined);
  assert.equal(placement()?.alignment, undefined);
  assert.equal(placement()?.icon, "server");
  assert.equal(placement()?.size?.width, 260);
});

test("a diagram-local step can be relabelled, retargeted and reordered without editing its participant", () => {
  let { model } = fixture();
  model = applyIntent(model, { type: "addDynamic", title: "Interaction", style: "numbered" });
  for (const [index, elementId] of ["system", "outside", "app"].entries())
    model = applyIntent(model, {
      type: "placeExisting",
      diagramId: "interaction",
      elementId,
      position: { x: 100 + index * 300, y: 200 },
    });
  for (const stepId of ["first", "second"])
    model = applyIntent(model, {
      type: "addStep",
      diagramId: "interaction",
      step: { id: stepId, from: "system", to: "outside", label: stepId },
    });
  const stableElements = model.elements;
  model = update(model, "interaction", "properties.set_step_properties", {
    stepId: "second",
    patch: { label: "Call API", to: "app", before: "first" },
  });
  assert.deepEqual(drawing(model, "interaction").steps, [
    { id: "second", from: "system", to: "app", label: "Call API" },
    { id: "first", from: "system", to: "outside", label: "first" },
  ]);
  model = update(model, "interaction", "properties.set_step_properties", {
    stepId: "second",
    patch: { before: null },
  });
  assert.deepEqual(
    drawing(model, "interaction").steps?.map(({ id }) => id),
    ["first", "second"],
  );
  assert.deepEqual(model.elements, stableElements);
});

test("an instance supports count, rename, move and clearing local visual overrides", () => {
  let { model } = fixture();
  model = applyIntent(model, { type: "addDeployment", title: "Production" });
  model = applyIntent(model, {
    type: "addInstance",
    diagramId: "production",
    instance: {
      id: "replica",
      element: "app",
      count: 2,
      fill: "#009900",
      alignment: "left",
      x: 100,
      y: 180,
    },
  });
  model = update(model, "production", "properties.set_instance_properties", {
    instanceId: "replica",
    patch: {
      name: "Runtime",
      count: 4,
      position: { x: 350, y: 210 },
      fill: null,
      alignment: null,
    },
  });
  const instance = drawing(model, "production").instances?.[0];
  assert.ok(instance);
  assert.deepEqual(
    { ...instance, fill: instance.fill ?? null, alignment: instance.alignment ?? null },
    {
      id: "replica",
      element: "app",
      count: 4,
      x: 350,
      y: 210,
      fill: null,
      alignment: null,
    },
  );
  assert.equal(model.elements.find(({ id }) => id === "app")?.name, "Runtime");
});

test("note and group patches change only the selected annotations", () => {
  let { model, containers } = fixture();
  model = applyIntent(model, {
    type: "addDiagramNote",
    diagramId: containers,
    note: { id: "note", text: "Original", x: 50, y: 50, fill: "#776655", icon: "server" },
  });
  model = applyIntent(model, {
    type: "addVisualGroup",
    diagramId: containers,
    group: { id: "services", label: "Services", members: ["app", "db"] },
  });
  const stableElements = model.elements;
  model = update(model, containers, "properties.set_note_properties", {
    noteId: "note",
    patch: {
      text: "New note\nWith detail",
      position: { x: 130, y: 200 },
      alignment: "right",
      fill: null,
    },
  });
  model = update(model, containers, "properties.set_group_properties", {
    groupId: "services",
    patch: { label: "Service and queue", members: ["app", "queue"] },
  });
  const result = drawing(model, containers);
  assert.deepEqual(result.notes, [
    {
      id: "note",
      text: "New note\nWith detail",
      x: 130,
      y: 200,
      alignment: "right",
      icon: "server",
    },
  ]);
  assert.deepEqual(result.visualGroups, [
    {
      id: "services",
      label: "Service and queue",
      members: ["app", "queue"],
    },
  ]);
  assert.deepEqual(model.elements, stableElements);
});

test("empty or unknown patches, identity changes, and out-of-scope targets are refused", () => {
  const { model, containers } = fixture();
  assert.throws(
    () =>
      update(model, "context", "properties.set_model_properties", {
        patch: { version: 2, diagrams: [] },
      }),
    /invalid property patch/i,
  );
  assert.throws(
    () => update(model, "context", "properties.set_model_properties", { patch: {} }),
    /at least one supported property/i,
  );
  assert.throws(
    () =>
      update(model, containers, "properties.set_element_properties", {
        elementId: "app",
        patch: { id: "another", kind: "person" },
      }),
    /invalid property patch/i,
  );
  assert.throws(
    () =>
      update(model, containers, "properties.set_element_properties", {
        elementId: "outside",
        patch: { name: "Another diagram" },
      }),
    /active drawing/i,
  );
});
