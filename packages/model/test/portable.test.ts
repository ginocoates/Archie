import test from "node:test";
import assert from "node:assert/strict";
import { stringify } from "yaml";
import { encodeModel, decodeModel, MAX_BYTES, MAX_DEPTH } from "../src/portable";
import { newModel, applyIntent } from "../src/context";
import type { Model } from "../src/types";

/** Independently authored fixture: a complete, hand-written System context document. */
const FIXTURE = `%YAML 1.2
---
format: archie-model
version: 1
name: Fixture context
theme: archie-light-1
focalSystem: system-a
elements:
  - id: person-a
    kind: person
    name: Person A
    responsibility: Submits requests
  - id: system-a
    kind: system
    name: System A
    responsibility: Handles requests
relationships:
  - id: arrow-1
    source: person-a
    target: system-a
    label: Uses the system
diagrams:
  - id: context
    kind: context
    title: System context
    placements:
      - element: person-a
        x: 0
        y: 100
      - element: system-a
        x: 200
        y: 100
    relationships:
      - arrow-1
`;

const FIXTURE_MODEL: Model = {
  format: "archie-model",
  version: 1,
  name: "Fixture context",
  theme: "archie-light-1",
  focalSystem: "system-a",
  elements: [
    {
      id: "person-a",
      kind: "person",
      name: "Person A",
      responsibility: "Submits requests",
      shape: "box",
      technology: "",
    },
    {
      id: "system-a",
      kind: "system",
      name: "System A",
      responsibility: "Handles requests",
      shape: "box",
      technology: "",
    },
  ],
  relationships: [
    { id: "arrow-1", source: "person-a", target: "system-a", label: "Uses the system" },
  ],
  diagrams: [
    {
      id: "context",
      kind: "context",
      title: "System context",
      placements: [
        { element: "person-a", x: 0, y: 100 },
        { element: "system-a", x: 200, y: 100 },
      ],
      relationships: ["arrow-1"],
    },
  ],
};

const personA = { id: "person-a", kind: "person" as const, name: "Person A", responsibility: "" };
const systemA = { id: "system-a", kind: "system" as const, name: "System A", responsibility: "" };
const arrow1 = { id: "arrow-1", source: "person-a", target: "system-a", label: "" };
const contextDiagram = {
  id: "context",
  kind: "context" as const,
  title: "System context",
  placements: [] as { element: string; x: number; y: number }[],
  relationships: [] as string[],
};

/** Builds a YAML document from field overrides for reader-rejection cases. */
function docYaml(overrides: Record<string, unknown> = {}): string {
  return stringify({
    format: "archie-model",
    version: 1,
    name: "Fixture context",
    theme: "archie-light-1",
    focalSystem: null,
    elements: [],
    relationships: [],
    diagrams: [contextDiagram],
    ...overrides,
  });
}

/** Builds a document nested `nested` maps deep under an unknown top-level key. */
function deepYaml(nested: number): string {
  let source = "outer:\n";
  for (let i = 0; i < nested; i++) source += "  ".repeat(i + 1) + "k" + i + ":\n";
  return source + "  ".repeat(nested + 1) + "v: 1\n";
}

test("a blank new context round-trips through text and bytes", () => {
  const model = newModel("Blank context");
  const text = encodeModel(model);
  assert.deepEqual(decodeModel(text), model);
  assert.deepEqual(decodeModel(new TextEncoder().encode(text)), model);
  assert.equal(model.diagrams[0].placements.length, 0);
  assert.equal(model.focalSystem, null);
});

test("decodes the independently authored fixture and compares semantics", () => {
  const fromText = decodeModel(FIXTURE);
  const fromBytes = decodeModel(new TextEncoder().encode(FIXTURE));
  assert.deepEqual(fromText, FIXTURE_MODEL);
  assert.deepEqual(fromBytes, FIXTURE_MODEL);
  assert.deepEqual(
    fromText.elements.map((element) => [element.id, element.kind, element.name]),
    [
      ["person-a", "person", "Person A"],
      ["system-a", "system", "System A"],
    ],
    "definitions keep identity, kind and name",
  );
  assert.equal(fromText.relationships[0].source, "person-a");
  assert.equal(fromText.relationships[0].target, "system-a", "graph direction is preserved");
  assert.deepEqual(fromText.diagrams[0].placements, [
    { element: "person-a", x: 0, y: 100 },
    { element: "system-a", x: 200, y: 100 },
  ]);
  assert.equal(fromText.focalSystem, "system-a");
});

test("writer output decodes back to the same authored scene", () => {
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
    type: "addArrow",
    diagramId: "context",
    arrow: arrow1,
  });
  const text = encodeModel(model);
  assert.deepEqual(decodeModel(text), model);
  assert.deepEqual(decodeModel(new TextEncoder().encode(text)), model);
});

test("an unfinished element description and a blank context stay editable through a round-trip", () => {
  let model = newModel("Unfinished");
  model = applyIntent(model, {
    type: "addElement",
    diagramId: "context",
    element: personA,
    position: { x: 0, y: 0 },
    focal: false,
  });
  assert.equal(model.elements[0].responsibility, "");
  assert.equal(model.focalSystem, null);
  assert.deepEqual(decodeModel(encodeModel(model)), model);
  assert.deepEqual(decodeModel(encodeModel(newModel("Unfinished"))), newModel("Unfinished"));
});

test("re-keyed references and geometry survive a round-trip", () => {
  let model = newModel("Model A");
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
    element: personA,
    position: { x: 0, y: 100 },
    focal: false,
  });
  model = applyIntent(model, { type: "addArrow", diagramId: "context", arrow: arrow1 });
  model = applyIntent(model, {
    type: "editElement",
    diagramId: "context",
    previousId: "system-a",
    element: { ...systemA, id: "system-x" },
    position: { x: 200, y: 100 },
    focal: true,
  });
  const decoded = decodeModel(encodeModel(model));
  assert.deepEqual(decoded, model);
  assert.equal(decoded.focalSystem, "system-x");
  assert.equal(decoded.relationships[0].target, "system-x");
  assert.deepEqual(
    decoded.diagrams[0].placements.find((p) => p.element === "system-x"),
    {
      element: "system-x",
      x: 200,
      y: 100,
    },
  );
});

test("rejects malformed YAML: syntax errors, extra documents, empty input and duplicate keys", () => {
  assert.throws(() => decodeModel("format: [broken"));
  assert.throws(() => decodeModel(FIXTURE + "\n---\nformat: archie-model\n"));
  assert.throws(() => decodeModel(""));
  const duplicated = docYaml().replace(
    "format: archie-model\n",
    "format: archie-model\nformat: archie-model\n",
  );
  assert.throws(() => decodeModel(duplicated), /unique/i);
});

test("rejects YAML anchors, aliases and tags", () => {
  assert.throws(() => decodeModel(docYaml().replace("elements: []", "elements: &e []")));
  assert.throws(
    () =>
      decodeModel(
        docYaml()
          .replace("elements: []", "elements: &e []")
          .replace("focalSystem: null", "focalSystem: *e"),
      ),
    /unsupported/i,
  );
  assert.throws(() =>
    decodeModel(docYaml().replace("theme: archie-light-1", "theme: !!str archie-light-1")),
  );
});

test("rejects an unsupported YAML version directive", () => {
  assert.throws(() => decodeModel("%YAML 1.3\n---\n" + docYaml()), /version/i);
});

test("rejects malformed metadata, unknown content and duplicate identifiers", () => {
  const rejects: [string, string][] = [
    ["wrong format", docYaml({ format: "something-else" })],
    ["unsupported version", docYaml({ version: 2 })],
    ["wrong theme", docYaml({ theme: "other-theme" })],
    ["session id in document", docYaml({ session: "abc123" })],
    ["path in document", docYaml({ path: "/tmp/model.yaml" })],
    ["missing name", docYaml({ name: undefined })],
    ["missing diagrams", docYaml({ diagrams: undefined })],
    ["no context diagram", docYaml({ diagrams: [] })],
    [
      "two context diagrams",
      docYaml({
        diagrams: [contextDiagram, { ...contextDiagram, id: "context-2" }],
      }),
    ],
    ["focal person", docYaml({ elements: [personA], focalSystem: "person-a" })],
    ["unknown focal system", docYaml({ focalSystem: "ghost" })],
    [
      "duplicate element identifier",
      docYaml({ elements: [personA, { ...personA, name: "Clone" }] }),
    ],
  ];
  for (const [label, source] of rejects) {
    assert.throws(() => decodeModel(source), `expected rejection: ${label}`);
  }
});

test("rejects malformed identifiers", () => {
  const rejects: [string, string][] = [
    ["empty id", docYaml({ elements: [{ ...personA, id: "" }] })],
    ["id with control characters", docYaml({ elements: [{ ...personA, id: "sys\tid" }] })],
    ["id over 128 characters", docYaml({ elements: [{ ...personA, id: "x".repeat(129) }] })],
  ];
  for (const [label, source] of rejects) {
    assert.throws(() => decodeModel(source), `expected rejection: ${label}`);
  }
});

test("rejects broken references", () => {
  const rejects: [string, string][] = [
    [
      "arrow with unknown source",
      docYaml({ elements: [personA], relationships: [{ ...arrow1, source: "ghost" }] }),
    ],
    [
      "arrow with unknown target",
      docYaml({ elements: [personA], relationships: [{ ...arrow1, target: "ghost" }] }),
    ],
    [
      "placement of unknown element",
      docYaml({
        diagrams: [{ ...contextDiagram, placements: [{ element: "ghost", x: 0, y: 0 }] }],
      }),
    ],
    [
      "diagram listing an unknown arrow",
      docYaml({
        diagrams: [{ ...contextDiagram, relationships: ["arrow-9"] }],
      }),
    ],
    [
      "arrow endpoints missing from the drawing",
      docYaml({
        elements: [personA, systemA],
        relationships: [arrow1],
        diagrams: [
          {
            ...contextDiagram,
            placements: [{ element: "person-a", x: 0, y: 0 }],
            relationships: ["arrow-1"],
          },
        ],
      }),
    ],
  ];
  for (const [label, source] of rejects) {
    assert.throws(() => decodeModel(source), `expected rejection: ${label}`);
  }
});

test("rejects invalid geometry", () => {
  const rejects: [string, unknown][] = [
    ["coordinate out of range", { element: "p", x: 2000000, y: 0 }],
    ["not-a-number coordinate", { element: "p", x: Number.NaN, y: 0 }],
    ["missing coordinate", { element: "p", y: 0 }],
  ];
  for (const [label, placement] of rejects) {
    assert.throws(
      () => decodeModel(docYaml({ diagrams: [{ ...contextDiagram, placements: [placement] }] })),
      `expected rejection: ${label}`,
    );
  }
});

test("bounds portable files by bytes and depth before building structures", () => {
  assert.throws(() => decodeModel("a".repeat(MAX_BYTES + 1)), /4 MiB/);
  assert.throws(
    () => decodeModel("a".repeat(MAX_BYTES)),
    (error: unknown) => error instanceof Error && !/4 MiB/.test(error.message),
    "just below the byte limit reaches the reader, not the byte guard",
  );
  let huge = newModel("Huge");
  for (let i = 0; i < 300; i++)
    huge.elements.push({
      id: "sys-" + i,
      kind: "system",
      name: "System " + i,
      responsibility: "x".repeat(16384),
    });
  assert.throws(() => encodeModel(huge), /4 MiB/);
  assert.throws(() => decodeModel(deepYaml(MAX_DEPTH)), /nesting/);
  assert.throws(
    () => decodeModel(deepYaml(MAX_DEPTH - 3)),
    (error: unknown) => error instanceof Error && !/nesting/.test(error.message),
    "just below the depth limit reaches the reader, not the depth guard",
  );
});
