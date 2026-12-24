import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyIntent } from "@archie/model/context";
import { encodeModel, decodeModel } from "@archie/model/portable";
import { lintDiagram } from "../../packages/editor/src/diagram-lint";
import { buildScene } from "../../packages/editor/src/scene";

const load = () => decodeModel(readFileSync("tests/acceptance/lint-diagram.yaml"));
const lint = (model: ReturnType<typeof load>, id = "view-a") => {
  const diagram = model.diagrams.find((item) => item.id === id)!;
  return lintDiagram(model, diagram, buildScene(model, diagram));
};

test("the scoped result excludes other diagrams and reports rules with stable targets", () => {
  const model = load();
  assert.deepEqual(
    lint(model).map((f) => [f.rule, f.targetId]),
    [
      ["relationship-label", "c-to-b"],
      ["relationship-protocol", "c-to-b"],
      ["line-convention", "relationship-dashed"],
    ],
  );
  assert.deepEqual(
    lint(model, "view-b").map((f) => [f.rule, f.targetId]),
    [["relationship-label", "d-to-store"]],
  );
  assert.deepEqual(lint(model, "context"), []);
});

test("explicit blank draft values are lintable and portable, while absent required fields fail validation", () => {
  const model = load();
  const diagram = model.diagrams.find((item) => item.id === "view-a")!;
  delete diagram.scopeText;
  diagram.title = "";
  const target = model.elements.find((item) => item.id === "container-b")!;
  target.name = " ";
  target.responsibility = "";
  target.technology = "";
  const encoded = encodeModel(model);
  const reopened = decodeModel(encoded);
  assert.deepEqual(
    lint(reopened)
      .slice(0, 5)
      .map((f) => [f.rule, f.targetId]),
    [
      ["diagram-title", "view-a"],
      ["diagram-scope", "view-a"],
      ["element-name", "container-b"],
      ["element-responsibility", "container-b"],
      ["element-technology", "container-b"],
    ],
  );
  assert.match(lint(reopened)[0].target, /System B/);
  const raw = Buffer.from(encoded).toString();
  assert.throws(() => decodeModel(raw.replace(/(^|\n)    title: (?:""|'')\n/, "$1")));
  assert.throws(() => decodeModel(raw.replace(/(^|\n)    name: (?:""|'')\n/, "$1")));
});

test("explicit undecided and a key explanation clear only their own issues", () => {
  const model = load();
  const source = model.elements.find((item) => item.id === "container-b")!;
  source.technology = "Undecided";
  model.relationships.find((item) => item.id === "c-to-b")!.protocol = "Undecided";
  const explained = applyIntent(model, {
    type: "setDiagramKey",
    diagramId: "view-a",
    key: { explanations: { "relationship-dashed": "External connection" }, notes: [] },
  });
  assert.deepEqual(
    lint(explained).map((f) => f.rule),
    ["relationship-label"],
  );
});

test("a single visible replica is linted, multiple replicas report shared fields once, and unplaced facts stay out", () => {
  const model = load();
  model.elements.find((item) => item.id === "container-b")!.technology = "";
  model.elements.find((item) => item.id === "container-d")!.technology = "";
  const environment = {
    id: "environment",
    kind: "deployment" as const,
    title: "Production",
    scopeText: "Public API",
    placements: [],
    relationships: [],
    instances: [{ id: "one", element: "container-b", count: 1, x: 110, y: 160 }],
  };
  model.diagrams.push(environment);
  const expected = [["element-technology", "container-b"]];
  assert.deepEqual(
    lint(model, "environment").map((i) => [i.rule, i.targetId]),
    expected,
  );
  environment.instances.push({ id: "two", element: "container-b", count: 3, x: 540, y: 160 });
  assert.deepEqual(
    lint(model, "environment").map((i) => [i.rule, i.targetId]),
    expected,
  );
});

test("numbered messages with repeated endpoints have distinct IDs and no inferred protocol", () => {
  const model = load();
  model.diagrams.push({
    id: "interactions",
    kind: "dynamic",
    style: "numbered",
    title: "Checkout",
    scopeText: "Checkout flow",
    placements: [
      { element: "container-b", x: 130, y: 180 },
      { element: "container-c", x: 530, y: 180 },
    ],
    relationships: [],
    steps: [
      { id: "one", label: "", from: "container-c", to: "container-b" },
      { id: "two", label: "", from: "container-c", to: "container-b" },
    ],
  });
  assert.deepEqual(
    lint(model, "interactions").map((i) => [i.rule, i.targetId, i.target]),
    [
      ["interaction-label", "one", "Step 1: Application C to Application B (one)"],
      ["interaction-label", "two", "Step 2: Application C to Application B (two)"],
    ],
  );
});
