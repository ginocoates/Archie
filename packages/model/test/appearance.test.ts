import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyIntent, modelDrawingPresentation, newModel, type Model } from "../src/context";
import { encodeModel, decodeModel } from "../src/portable";

const baseline = () => decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
const viewA = "containers-system-b";
const viewB = "components-application-a";
const drawing = (m: Model, id = viewA) => m.diagrams.find((d) => d.id === id)!;
const placement = (m: Model, id = viewA) =>
  drawing(m, id).placements.find((p) => p.element === "application-b")!;
const orange = "#d16b32";

test("supplied model themes are versioned and do not change authored diagram facts or geometry", () => {
  const legacy = baseline();
  const changed = applyIntent(legacy, { type: "setModelTheme", theme: "archie-slate-blue-1" });
  assert.deepEqual(changed, { ...legacy, theme: "archie-slate-blue-1" });
  assert.deepEqual(decodeModel(encodeModel(changed)), changed);
  assert.equal(newModel("Blank", "archie-paper-plum-1").theme, "archie-paper-plum-1");
  assert.throws(() =>
    decodeModel(
      Buffer.from(encodeModel(legacy)).toString().replace("archie-light-1", "archie-future-2"),
    ),
  );
});

test("appearance overrides belong to one depiction and theme restore clears only the requested field", () => {
  const before = baseline();
  const after = applyIntent(before, {
    type: "setDepictionAppearance",
    diagramId: viewA,
    elementId: "application-b",
    appearance: { fill: orange, border: "dashed", icon: "external-link" },
  });
  assert.deepEqual(placement(after), {
    ...placement(before),
    fill: orange,
    border: "dashed",
    icon: "external-link",
  });
  assert.deepEqual(placement(after, viewB), placement(before, viewB));
  assert.deepEqual(after.elements, before.elements);
  const themed = applyIntent(after, { type: "setModelTheme", theme: "archie-paper-plum-1" });
  assert.equal(placement(themed).fill, orange);
  const reset = applyIntent(themed, {
    type: "setDepictionAppearance",
    diagramId: viewA,
    elementId: "application-b",
    appearance: { fill: null },
  });
  assert.deepEqual(placement(reset), {
    ...placement(before),
    border: "dashed",
    icon: "external-link",
  });
  assert.deepEqual(decodeModel(encodeModel(reset)), reset);
});

test("new and legacy depiction icon IDs and their key explanations round-trip", () => {
  const before = baseline();
  let model = before;
  for (const icon of [
    "external-link",
    "shield",
    "cloud",
    "database-backup",
    "router",
    "webhook",
  ] as const) {
    model = applyIntent(model, {
      type: "setDepictionAppearance",
      diagramId: viewA,
      elementId: "application-b",
      appearance: { icon },
    });
    assert.equal(placement(decodeModel(encodeModel(model))).icon, icon);
  }
  model = applyIntent(model, {
    type: "setDiagramKey",
    diagramId: viewA,
    key: { explanations: { "icon-webhook": "External event subscription" }, notes: [] },
  });
  assert.deepEqual(decodeModel(encodeModel(model)), model);
  assert.deepEqual(model.elements, before.elements);
});

test("deployment fill belongs to one instance and survives a theme change and YAML reload", () => {
  const model = applyIntent(baseline(), { type: "addDeployment", title: "Production" });
  const diagramId = model.diagrams.find((d) => d.title === "Production")!.id;
  const withFirst = applyIntent(model, {
    type: "addInstance",
    diagramId,
    instance: { id: "replica-a", element: "application-b", count: 1, x: 280, y: 130 },
  });
  const before = applyIntent(withFirst, {
    type: "addInstance",
    diagramId,
    instance: { id: "replica-b", element: "application-b", count: 1, x: 520, y: 130 },
  });
  const intent = {
    type: "setInstanceFill",
    diagramId,
    instanceId: "replica-a",
    fill: orange,
  } as const;
  const colored = applyIntent(before, intent);
  const themed = applyIntent(colored, { type: "setModelTheme", theme: "archie-paper-plum-1" });
  const reloaded = decodeModel(encodeModel(themed));
  assert.deepEqual(
    drawing(reloaded, diagramId).instances?.map((i) => i.fill),
    [orange, undefined],
  );
  assert.deepEqual(reloaded.elements, before.elements);
  assert.throws(() => applyIntent(reloaded, { ...intent, fill: "orange" }));
  const reset = applyIntent(reloaded, { ...intent, fill: null });
  assert.deepEqual(drawing(reset, diagramId).instances, drawing(before, diagramId).instances);
});

test("an arrow recolour and a geometry edit preserve each other and do not change a shared relationship", () => {
  const before = baseline();
  const arrow = before.relationships[0];
  const routed = applyIntent(before, {
    type: "editArrow",
    diagramId: viewA,
    arrow,
    layout: { route: "curved", label: { x: 300, y: 100 } },
  });
  const colored = applyIntent(routed, {
    type: "setArrowColour",
    diagramId: viewA,
    arrowId: arrow.id,
    colour: orange,
  });
  assert.deepEqual(drawing(colored).arrowLayouts, [
    { arrow: arrow.id, route: "curved", label: { x: 300, y: 100 }, colour: orange },
  ]);
  assert.deepEqual(drawing(colored, viewB), drawing(before, viewB));
  assert.deepEqual(colored.relationships, before.relationships);
  const moved = applyIntent(colored, {
    type: "editArrow",
    diagramId: viewA,
    arrow,
    layout: { label: null },
  });
  assert.deepEqual(drawing(moved).arrowLayouts, [
    { arrow: arrow.id, route: "curved", colour: orange },
  ]);
  const reset = applyIntent(moved, {
    type: "setArrowColour",
    diagramId: viewA,
    arrowId: arrow.id,
    colour: null,
  });
  assert.deepEqual(drawing(reset).arrowLayouts, [{ arrow: arrow.id, route: "curved" }]);
  assert.deepEqual(decodeModel(encodeModel(colored)), colored);
});

test("unknown icons, CSS syntax, and undepicted targets cannot enter the model", () => {
  const ctx = baseline();
  for (const appearance of [{ icon: "data:text/html,anything" }, { fill: "var(--outside)" }]) {
    assert.throws(() =>
      applyIntent(ctx, {
        type: "setDepictionAppearance",
        diagramId: viewA,
        elementId: "application-b",
        appearance,
      } as Parameters<typeof applyIntent>[1]),
    );
  }
  assert.throws(
    () =>
      applyIntent(ctx, {
        type: "setArrowColour",
        diagramId: "context",
        arrowId: "records",
        colour: orange,
      }),
    /relationship/,
  );
});

test("a colour-only relationship appearance round trips and resets without a geometry record", () => {
  const before = baseline();
  const original = { type: "setArrowColour" as const, diagramId: viewA, arrowId: "records" };
  const coloured = applyIntent(before, { ...original, colour: orange });
  assert.deepEqual(drawing(decodeModel(encodeModel(coloured))).arrowLayouts, [
    { arrow: "records", colour: orange },
  ]);
  assert.deepEqual(applyIntent(coloured, { ...original, colour: null }), before);
});

test("model style and font are independent persisted edits without changing diagram data", () => {
  const before = applyIntent(baseline(), {
    type: "setDepictionAppearance",
    diagramId: viewA,
    elementId: "application-b",
    appearance: { fill: orange },
  });
  assert.deepEqual(modelDrawingPresentation(before), {
    style: "clean",
    font: "sans",
    fontSize: 16,
  });
  const styled = applyIntent(before, {
    type: "setModelPresentation",
    presentation: { style: "hand-drawn" },
  });
  assert.deepEqual(styled.presentation, { style: "hand-drawn" });
  const typed = applyIntent(styled, {
    type: "setModelPresentation",
    presentation: { font: "draw" },
  });
  const themed = applyIntent(typed, { type: "setModelTheme", theme: "archie-paper-plum-1" });
  const reopened = decodeModel(encodeModel(themed));
  assert.deepEqual(reopened.presentation, { style: "hand-drawn", font: "draw" });
  assert.deepEqual(reopened.diagrams, before.diagrams);
  assert.equal(placement(reopened).fill, orange);
  const reset = applyIntent(reopened, {
    type: "setModelPresentation",
    presentation: { style: "clean" },
  });
  assert.deepEqual(modelDrawingPresentation(reset), { style: "clean", font: "draw", fontSize: 16 });
});

test("legacy drawings round-trip intact; context wins per field before file-order fallback", () => {
  const before = baseline();
  const context = before.diagrams.find((diagram) => diagram.kind === "context")!;
  context.presentation = { style: "hand-drawn" };
  drawing(before, viewA).presentation = { style: "clean", font: "mono" };
  drawing(before, viewB).presentation = { font: "serif" };
  const reopened = decodeModel(encodeModel(before));
  assert.deepEqual(reopened, before);
  assert.deepEqual(modelDrawingPresentation(reopened), {
    style: "hand-drawn",
    font: "mono",
    fontSize: 16,
  });

  const changes = applyIntent(reopened, {
    type: "setModelPresentation",
    presentation: { font: "sans" },
  });
  assert.deepEqual(modelDrawingPresentation(changes), {
    style: "hand-drawn",
    font: "sans",
    fontSize: 16,
  });
  assert.deepEqual(changes.presentation, { font: "sans" });
  assert.deepEqual(changes.diagrams, reopened.diagrams);
  const reset = applyIntent(changes, {
    type: "setModelPresentation",
    presentation: { style: "clean" },
  });
  const saved = decodeModel(encodeModel(reset));
  assert.deepEqual(modelDrawingPresentation(saved), { style: "clean", font: "sans", fontSize: 16 });
  assert.deepEqual(saved.diagrams, reopened.diagrams);
});

test("shape alignment round trips per depiction without changing colour or geometry", () => {
  const before = applyIntent(baseline(), {
    type: "setDepictionAppearance",
    diagramId: viewA,
    elementId: "application-b",
    appearance: { fill: orange },
  });
  const element = before.elements.find((e) => e.id === "application-b")!;
  const original = placement(before);
  const edit = {
    type: "editElement" as const,
    diagramId: viewA,
    previousId: element.id,
    element,
    position: { x: original.x, y: original.y },
    focal: false,
  };
  const aligned = applyIntent(before, { ...edit, alignment: "right" });
  assert.deepEqual(placement(aligned), { ...original, alignment: "right" });
  assert.deepEqual(placement(aligned, viewB), placement(before, viewB));
  const reloaded = decodeModel(encodeModel(aligned));
  assert.deepEqual(reloaded, aligned);
  assert.equal(placement(applyIntent(reloaded, edit)).alignment, "right");
  assert.deepEqual(placement(applyIntent(reloaded, { ...edit, alignment: "center" })), original);
});

test("font size uses a backward-compatible default and persists without touching drawings", () => {
  const before = baseline();
  assert.equal(modelDrawingPresentation(before).fontSize, 16);
  const withSize = applyIntent(before, {
    type: "setModelPresentation",
    presentation: { fontSize: 20 },
  });
  assert.deepEqual(withSize.diagrams, before.diagrams);
  const withStyle = applyIntent(withSize, {
    type: "setModelPresentation",
    presentation: { font: "mono" },
  });
  assert.deepEqual(decodeModel(encodeModel(withStyle)).presentation, {
    fontSize: 20,
    font: "mono",
  });
  const invalidYaml = encodeModel(withStyle).replace("fontSize: 20", "fontSize: 32");
  assert.throws(() => decodeModel(invalidYaml), /supported drawing font size/);
});

test("new models persist Inked, Script and 14 px without changing legacy defaults", () => {
  const created = newModel("New drawing");
  const expected = { style: "hand-drawn", font: "draw", fontSize: 14 };
  assert.deepEqual(modelDrawingPresentation(created), expected);
  assert.deepEqual(decodeModel(encodeModel(created)).presentation, expected);
  assert.deepEqual(modelDrawingPresentation(baseline()), {
    style: "clean",
    font: "sans",
    fontSize: 16,
  });
});

test("the modelling skill's portable YAML example opens and round-trips", () => {
  const reference = readFileSync(
    "skills/archie-modelling/references/archie-file-format.md",
    "utf8",
  );
  const yaml = reference.match(/```yaml\n([\s\S]*?)\n```/u)?.[1];
  assert.ok(yaml, "the reference includes a complete YAML example");
  const model = decodeModel(yaml);
  assert.equal(model.diagrams.length, 2);
  assert.equal(model.relationships[1]?.parent?.arrow, "places-order");
  assert.deepEqual(decodeModel(encodeModel(model)), model);
});
