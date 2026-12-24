import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyIntent, type Intent, type Model } from "../src/context";
import { describeIntent, EditHistory } from "../src/history";
import { decodeModel, encodeModel } from "../src/portable";
import { validateModel } from "../src/schema";

const fixture = () =>
  decodeModel(
    readFileSync(new URL("../../../tests/acceptance/remove-depiction.yaml", import.meta.url)),
  );
const drawing = (model: Model, id: string) => model.diagrams.find((view) => view.id === id)!;
const remove = (id: string): Extract<Intent, { type: "removeDepiction" }> => ({
  type: "removeDepiction",
  diagramId: id,
  elementId: "app-b",
});
const instanceRemove: Intent = {
  type: "deleteInstance",
  diagramId: "host-a-deployment",
  instanceId: "first-copy",
};

function checkSingleEdit(before: Model, after: Model, intent: Intent) {
  const history = new EditHistory();
  history.record(describeIntent(before, intent), before, after);
  assert.deepEqual(history.undo()?.before, before);
  assert.equal(history.undo(), undefined);
  assert.deepEqual(history.redo()?.after, after);
  assert.deepEqual(decodeModel(encodeModel(after)), after);
}

function onlyDrawingChanges(before: Model, after: Model, id: string) {
  assert.deepEqual(after.elements, before.elements);
  assert.deepEqual(after.relationships, before.relationships);
  assert.deepEqual(
    after.diagrams.filter((view) => view.id !== id),
    before.diagrams.filter((view) => view.id !== id),
  );
}

test("a deployment-only instance can rename its shared element without recreating a depiction", () => {
  const original = decodeModel(
    readFileSync(new URL("../../../tests/acceptance/deployment-instances.yaml", import.meta.url)),
  );
  const before = applyIntent(original, {
    type: "removeDepiction",
    diagramId: "worker-references",
    elementId: "worker-service",
  });
  assert.ok(
    before.diagrams.every((d) => d.placements.every((p) => p.element !== "worker-service")),
  );
  const rename: Extract<Intent, { type: "renameElement" }> = {
    type: "renameElement",
    diagramId: "worker-environment",
    target: { instanceId: "worker-instance" },
    name: "Queue worker",
  };
  const after = applyIntent(before, rename);
  assert.deepEqual(after, {
    ...before,
    elements: before.elements.map((e) =>
      e.id === "worker-service" ? { ...e, name: rename.name } : e,
    ),
  });
  checkSingleEdit(before, after, rename);
  assert.throws(
    () => applyIntent(before, { ...rename, diagramId: "worker-references" }),
    /current drawing/,
  );
  assert.throws(
    () => applyIntent(before, { ...rename, target: { elementId: "worker-service" } }),
    /current drawing/,
  );
  assert.throws(() => applyIntent(before, { ...rename, name: " " }));
});

test("remove a participant and only its steps from one dynamic diagram, retaining its definition and other uses", () => {
  const before = fixture();
  const after = applyIntent(before, remove("view-a"));
  assert.deepEqual(
    drawing(after, "view-a").placements.map((placement) => placement.element),
    ["person-a", "system-d"],
  );
  assert.deepEqual(
    drawing(after, "view-a").steps?.map((step) => step.label),
    ["Notify"],
  );
  onlyDrawingChanges(before, after, "view-a");
  checkSingleEdit(before, after, remove("view-a"));

  const sequence = applyIntent(before, remove("view-b"));
  assert.deepEqual(drawing(sequence, "view-b").steps, []);
  onlyDrawingChanges(before, sequence, "view-b");
});

test("remove landscape arrow references without retiring their shared definitions or grouping", () => {
  const before = fixture();
  const after = applyIntent(before, remove("operations"));
  assert.deepEqual(drawing(after, "operations").relationships, ["notify-link"]);
  assert.equal(
    drawing(after, "operations").placements.some((p) => p.element === "app-b"),
    false,
  );
  assert.deepEqual(after.relationships.find((rel) => rel.id === "app-link")?.parent, {
    arrow: "overview",
  });
  onlyDrawingChanges(before, after, "operations");
  checkSingleEdit(before, after, remove("operations"));
});

test("local shape removal cannot strand a structural drawing or remove a ghost or missing card", () => {
  const before = fixture();
  for (const id of ["context", "containers-system-b", "host-a-deployment", "view-b-missing"]) {
    assert.throws(() => applyIntent(before, remove(id)));
  }
  assert.throws(() => applyIntent(before, { ...remove("view-a"), elementId: "system-b" }));
  assert.deepEqual(before, fixture());
});

test("remove a scoped reference, including an untagged legacy reference, without changing its home", () => {
  const seed = decodeModel(
    readFileSync(new URL("../../../tests/acceptance/component-systems.yaml", import.meta.url)),
  );
  const target = "components-application-a";
  const elementId = "application-b";
  const placed = applyIntent(seed, {
    type: "placeExisting",
    diagramId: target,
    elementId,
    position: { x: 220, y: 160 },
  });
  assert.equal(drawing(placed, target).placements[0].reference, true);
  const legacy = structuredClone(placed);
  delete drawing(legacy, target).placements[0].reference;
  const removeReference = { type: "removeDepiction", diagramId: target, elementId } as const;
  for (const before of [placed, validateModel(legacy)]) {
    const after = applyIntent(before, removeReference);
    assert.deepEqual(drawing(after, target).placements, []);
    onlyDrawingChanges(before, after, target);
    checkSingleEdit(before, after, removeReference);
  }
  assert.throws(() =>
    applyIntent(placed, { ...removeReference, diagramId: "containers-system-b" }),
  );
});

test("remove the last instance on Host A and drop only invalid local relationship references", () => {
  const before = fixture();
  const after = applyIntent(before, instanceRemove);
  assert.deepEqual(drawing(after, "host-a-deployment").instances, []);
  assert.deepEqual(drawing(after, "host-a-deployment").relationships, ["notify-link"]);
  assert.equal(drawing(after, "host-b-deployment").instances?.[0]?.count, 3);
  onlyDrawingChanges(before, after, "host-a-deployment");
  checkSingleEdit(before, after, instanceRemove);
});

for (const anchor of ["sibling", "direct", "parent"] as const) {
  test(`removing an instance preserves local relationships when a ${anchor} depiction remains`, () => {
    const seed = fixture();
    const host = drawing(seed, "host-a-deployment");
    if (anchor === "sibling") {
      host.instances?.push({ id: "another-copy", element: "app-b", count: 4, x: 560, y: 200 });
    } else {
      drawing(seed, anchor === "direct" ? host.id : "environment-b").placements.push({
        element: "app-b",
        x: 520,
        y: 300,
      });
    }
    const before = validateModel(seed);
    const after = applyIntent(before, instanceRemove);
    assert.deepEqual(drawing(after, host.id).relationships, ["app-link", "notify-link"]);
    if (anchor === "sibling") {
      assert.equal(drawing(after, host.id).instances?.[0]?.id, "another-copy");
      assert.equal(drawing(after, host.id).instances?.[0]?.count, 4);
    }
    onlyDrawingChanges(before, after, host.id);
    checkSingleEdit(before, after, instanceRemove);
  });
}
