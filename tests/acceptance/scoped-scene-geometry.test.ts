import { pathPoints } from "../../packages/editor/src/arrow-path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeModel, encodeModel } from "@archie/model/portable";
import {
  applyIntent,
  parentDiagramId,
  type ArrowLayoutPatch,
  type Diagram,
  type Element,
  type Intent,
  type Model,
  type Point,
} from "@archie/model/context";
import { anchoredPort, anchorForPoint } from "../../packages/editor/src/arrow-anchors";
import { routeFixedAnchors } from "../../packages/editor/src/arrow-anchor-routing";

import { buildScene, cardWidth, projectConnectorEdit } from "../../packages/editor/src/scene";
import { prepareDrawingEdit } from "@archie/editor/drawing-edit";

// Ticket #9 (component authoring and interface connections) — scene-geometry
// unit suite: the render-time ghost displacement from ADR 0015, exercised
// against pure buildScene output. Parent shapes that would overlap a scope
// boundary are displaced along the axis of least penetration until they clear
// with a 24px gap, while the model keeps its authored placements.
//
// Geometry expectations were verified against the real buildScene output
// before being pinned here; card heights follow scene.ts (58 + 21 per text
// line, names wrap at 19 columns, responsibilities at 21), so every string
// below is deliberately short enough to keep the expected heights exact.

type Rect = { left: number; top: number; right: number; bottom: number };

function fixture(): Model {
  return decodeModel(readFileSync("tests/acceptance/component-systems.yaml", "utf8"));
}

function diagram(model: Model, id: string): Diagram {
  return model.diagrams.find((d) => d.id === id)!;
}

function ghost(model: Model, drawingId: string, elementId: string) {
  const scene = buildScene(model, diagram(model, drawingId));
  return scene.ghosts.find((g) => g.item.id === elementId)!;
}

function cardBox(g: { x: number; y: number; height: number }): Rect {
  return {
    left: g.x - cardWidth / 2,
    top: g.y - g.height / 2,
    right: g.x + cardWidth / 2,
    bottom: g.y + g.height / 2,
  };
}

function boundaryBox(b: { left: number; top: number; width: number; height: number }): Rect {
  return { left: b.left, top: b.top, right: b.left + b.width, bottom: b.top + b.height };
}

function disjoint(a: Rect, b: Rect): boolean {
  return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
}

// A minimal two-system model whose containers-system-a view is empty, so the
// scope boundary is the default-geometry box anchored on System A's context
// position (200, 140): x -80..480, y -30..310. System B is placed anywhere in
// the context view and becomes the drill view's ghost.
function drillModel(neighbour: Point, responsibility = "Provides a service"): Model {
  const elements: Element[] = [
    { id: "system-a", kind: "system", name: "System A", responsibility: "Hosts the service" },
    { id: "system-b", kind: "system", name: "System B", responsibility },
  ];
  return {
    format: "archie-model",
    version: 1,
    name: "Scene fixture",
    theme: "archie-light-1",
    focalSystem: "system-a",
    elements,
    relationships: [{ id: "depends", source: "system-b", target: "system-a", label: "Uses" }],
    diagrams: [
      {
        id: "context",
        kind: "context",
        title: "System context",
        placements: [
          { element: "system-a", x: 200, y: 140 },
          { element: "system-b", x: neighbour.x, y: neighbour.y },
        ],
        relationships: ["depends"],
      },
      {
        id: "containers-system-a",
        kind: "container",
        title: "System A containers",
        scope: { element: "system-a" },
        placements: [],
        relationships: [],
      },
    ],
  };
}

// The :83/:88/:93 authoring flow as scene input: two components authored into
// the empty Application A view and a labelled interface arrow between them.
function authoredApplicationA(model: Model): Model {
  const clone = structuredClone(model);
  clone.elements.push(
    {
      id: "component-a",
      kind: "component",
      name: "Component A",
      responsibility: "Receives requests",
    },
    { id: "component-b", kind: "component", name: "Component B", responsibility: "Stores data" },
  );
  clone.relationships.push({
    id: "arrow",
    source: "component-a",
    target: "component-b",
    label: "Passes data",
    protocol: "Interface A",
  });
  const target = clone.diagrams.find((d) => d.id === "components-application-a")!;
  target.placements.push(
    { element: "component-a", x: 200, y: 160 },
    { element: "component-b", x: 520, y: 160 },
  );
  target.relationships.push("arrow");
  return clone;
}

test("drilling into System A displaces the neighbouring system clear of the boundary", () => {
  const model = fixture();
  const scene = buildScene(model, diagram(model, "containers-system-a"));
  // System B was authored at (560, 140); the grown container boundary spans
  // x -120..668, so the ghost is pushed right until its card clears by 24px.
  const g = scene.ghosts.find((x) => x.item.id === "system-b")!;
  assert.equal(g.x, 800);
  assert.equal(g.y, 140);
  assert.ok(disjoint(cardBox(g), boundaryBox(scene.boundary!)));
});

test("drilling into the empty Application A view displaces Data Store A right", () => {
  const model = fixture();
  const scene = buildScene(model, diagram(model, "components-application-a"));
  // The empty component boundary is the default box anchored on Application
  // A's position (200, 160): x -80..480. Data Store A (520, 160) overlaps it
  // and is pushed right to clear with the 24px gap.
  const g = scene.ghosts.find((x) => x.item.id === "data-store-a")!;
  assert.equal(g.x, 612);
  assert.equal(g.y, 160);
  assert.ok(disjoint(cardBox(g), boundaryBox(scene.boundary!)));
  // The parent boundary wraps the displaced position, not the authored one.
  assert.ok(scene.parentBoundary!.left <= cardBox(g).left - 40);
  assert.ok(scene.parentBoundary!.left + scene.parentBoundary!.width >= cardBox(g).right + 40);
});

test("a grown boundary still displaces the ghost clear of it", () => {
  const model = authoredApplicationA(fixture());
  const scene = buildScene(model, diagram(model, "components-application-a"));
  // Boundary grew to x -120..668 around both authored components; Data Store
  // A is pushed further right than in the empty view.
  const g = scene.ghosts.find((x) => x.item.id === "data-store-a")!;
  assert.equal(g.x, 800);
  assert.ok(disjoint(cardBox(g), boundaryBox(scene.boundary!)));
});

test("a ghost already clear of the boundary never moves", () => {
  const model = drillModel({ x: 1200, y: 140 });
  const g = ghost(model, "containers-system-a", "system-b");
  assert.equal(g.x, 1200);
  assert.equal(g.y, 140);
});

test("vertical overlap takes the least-penetration axis upward", () => {
  // System B sits directly above the empty boundary; a one-line
  // responsibility keeps the card 100 tall so the expected push is exact.
  const model = drillModel({ x: 200, y: -20 }, "Provides service");
  const scene = buildScene(model, diagram(model, "containers-system-a"));
  const g = scene.ghosts.find((x) => x.item.id === "system-b")!;
  // Card bottom (30) clears boundary top (-30) minus the 24px gap at y -104.
  assert.equal(g.x, 200);
  assert.equal(g.y, -104);
  assert.ok(disjoint(cardBox(g), boundaryBox(scene.boundary!)));
});

test("a ghost overlapping the boundary's left edge is pushed left", () => {
  const model = drillModel({ x: -40, y: 140 }, "Provides service");
  const scene = buildScene(model, diagram(model, "containers-system-a"));
  const g = scene.ghosts.find((x) => x.item.id === "system-b")!;
  // Card left (-148) penetrates the boundary left edge (-80); pushing left by
  // 172 lands the card right edge at -104, exactly the 24px clearance.
  assert.equal(g.x, -212);
  assert.equal(g.y, 140);
  assert.ok(disjoint(cardBox(g), boundaryBox(scene.boundary!)));
});

test("buildScene never mutates the model's authored placements", () => {
  const model = fixture();
  const before = JSON.stringify(
    model.diagrams.map((d) => ({
      id: d.id,
      placements: d.placements,
      relationships: d.relationships,
    })),
  );
  for (const drawing of model.diagrams) buildScene(model, drawing);
  const authored = authoredApplicationA(model);
  buildScene(
    authored,
    authored.diagrams.find((d) => d.id === "components-application-a")!,
  );
  const after = JSON.stringify(
    model.diagrams.map((d) => ({
      id: d.id,
      placements: d.placements,
      relationships: d.relationships,
    })),
  );
  assert.equal(after, before);
});

test("the interface arrow renders its protocol as a second label line", () => {
  const model = fixture();
  const scene = buildScene(model, diagram(model, "components-application-b"));
  const edge = scene.edges.find((e) => e.arrow.id === "component-c-interface")!;
  // Protocol-only arrows render no label line of their own, just the protocol.
  assert.deepEqual(edge.label, ["[Interface B]"]);
  assert.equal(edge.description, "Component C to Component D, protocol Interface B");
});

test("a labelled interface arrow renders both lines and a combined description", () => {
  const model = authoredApplicationA(fixture());
  const scene = buildScene(model, diagram(model, "components-application-a"));
  const edge = scene.edges.find((e) => e.arrow.id === "arrow")!;
  assert.deepEqual(edge.label, ["Passes data", "[Interface A]"]);
  assert.equal(edge.arrow.protocol, "Interface A");
  assert.equal(edge.description, "Component A to Component B, Passes data, protocol Interface A");
});

test("existing brackets are retained without wrapping the relationship label itself", () => {
  const model = authoredApplicationA(fixture());
  const arrow = model.relationships.find((item) => item.id === "arrow")!;
  arrow.protocol = "[HTTPS]";
  const scene = buildScene(model, diagram(model, "components-application-a"));
  const edge = scene.edges.find((item) => item.arrow.id === "arrow")!;
  assert.deepEqual(edge.label, ["Passes data", "[HTTPS]"]);
  assert.equal(arrow.protocol, "[HTTPS]");
});

test("automatic labels on independent rows do not share a top-of-drawing lane", () => {
  const model = drillModel({ x: 900, y: 80 });
  const containers = diagram(model, "containers-system-a");
  for (const [id, x, y] of [
    ["editor", 220, 180],
    ["host", 555, 180],
    ["web", 220, 685],
    ["api", 555, 685],
  ] as const) {
    model.elements.push({ id, kind: "container", name: id, responsibility: "Handles requests" });
    containers.placements.push({ element: id, x, y, size: { width: 232, height: 92 } });
  }
  model.relationships.push(
    { id: "desktop-path", source: "editor", target: "host", label: "Typed preload IPC" },
    { id: "hosted-path", source: "web", target: "api", label: "HTTPS model operations" },
  );
  containers.relationships.push("desktop-path", "hosted-path");
  const [desktop, hosted] = buildScene(model, containers).edges;
  assert.ok(
    hosted.centre.y - desktop.centre.y > (desktop.labelHeight + hosted.labelHeight) / 2,
    JSON.stringify({ desktop: desktop.centre, hosted: hosted.centre }),
  );
  assert.deepEqual(buildScene(model, containers).edges, [desktop, hosted]);

  containers.arrowLayouts = [{ arrow: "desktop-path", label: { x: 390, y: 610 } }];
  const [authored, next] = buildScene(model, containers).edges;
  assert.deepEqual(authored.centre, { x: 390, y: 610 });
  assert.ok(
    Math.abs(next.centre.y - authored.centre.y) > (authored.labelHeight + next.labelHeight) / 2,
  );
});

test("drill-down only depicts linked parent neighbors and existing child arrow endpoints", () => {
  const model = drillModel({ x: 950, y: 150 });
  const parent = diagram(model, "context");
  const child = diagram(model, "containers-system-a");
  for (const [id, x] of [
    ["outbound", 500],
    ["unrelated", 1250],
    ["child-only", 1550],
  ] as const) {
    model.elements.push({ id, kind: "system", name: id, responsibility: "" });
    parent.placements.push({ element: id, x, y: 120 });
  }
  model.elements.push({ id: "app", kind: "container", name: "App", responsibility: "" });
  child.placements.push({ element: "app", x: 300, y: 240 });
  model.relationships.push(
    { id: "out", source: "system-a", target: "outbound", label: "Calls" },
    { id: "not-owner", source: "outbound", target: "unrelated", label: "Calls" },
    { id: "child-link", source: "app", target: "child-only", label: "Queries" },
  );
  parent.relationships.push("out", "not-owner");
  child.relationships.push("child-link");
  const before = structuredClone(model);
  const scene = buildScene(model, child);
  assert.deepEqual(
    scene.ghosts.map((ghost) => ghost.item.id),
    ["system-b", "outbound", "child-only"],
  );
  assert.deepEqual(
    scene.edges.map((edge) => edge.arrow.id),
    ["child-link"],
  );
  assert.deepEqual(model, before);
});

test("code views fit connected parent context without pulling in earlier levels", () => {
  const model = decodeModel(readFileSync("tests/acceptance/code-design.yaml", "utf8"));
  const code = diagram(model, "code-component-g");
  const parent = diagram(model, "components-container-a");
  const unrelated = parent.placements.find((placement) => placement.element === "component-a")!;
  const before = buildScene(model, code);
  // A disconnected depiction must not influence the rendered parent boundary.
  unrelated.x = -10000;
  const snapshot = structuredClone(model);
  const scene = buildScene(model, code);
  assert.deepEqual(
    scene.ghosts.map((card) => card.item.id),
    ["component-c", "component-f"],
  );
  assert.equal(scene.width, before.width);
  assert.equal(scene.height, before.height);
  assert.deepEqual(scene.parentBoundary, before.parentBoundary);
  assert.ok(scene.width < 1400, "the distant context diagram does not grow the frame");
  assert.deepEqual(model, snapshot);
});

test("a component code boundary contains every local construct and note but not a connected parent card", () => {
  const model = decodeModel(readFileSync("tests/acceptance/code-design.yaml", "utf8"));
  const drawing = diagram(model, "code-component-g");
  for (const [index, kind] of (
    ["class", "interface", "function", "type", "table"] as const
  ).entries()) {
    const id = "construct-" + kind;
    model.elements.push({ id, kind, name: kind, responsibility: "" });
    drawing.placements.push({ element: id, x: 900 + index * 240, y: 730 });
  }
  drawing.notes = [{ id: "implementation-note", x: 1500, y: 950, text: "Implementation notes" }];
  const before = structuredClone(model);
  const scene = buildScene(model, drawing);
  const scope = boundaryBox(scene.boundary!);
  const contains = (entry: Rect) =>
    scope.left < entry.left &&
    scope.top < entry.top &&
    scope.right > entry.right &&
    scope.bottom > entry.bottom;
  for (const card of scene.cards) assert.ok(contains(cardBox(card)), card.item.id);
  assert.ok(contains(boundaryBox(scene.notes[0].bounds)), "note is inside its code scope");
  for (const ghost of scene.ghosts) assert.ok(disjoint(cardBox(ghost), scope), ghost.item.id);
  const parent = boundaryBox(scene.parentBoundary!);
  assert.ok(parent.left < scope.left && parent.bottom > scope.bottom, "nested scope stays intact");
  assert.deepEqual(model, before);
});

test("a code view made up only of a note still fits its scope", () => {
  const model = decodeModel(readFileSync("tests/acceptance/code-design.yaml", "utf8"));
  const drawing = diagram(model, "code-component-g");
  drawing.notes = [{ id: "contract-note", x: 1020, y: 600, text: "Contracts" }];
  const { boundary, notes } = buildScene(model, drawing);
  assert.ok(boundary!.left <= notes[0].bounds.left);
  assert.ok(boundary!.top + boundary!.height > notes[0].bounds.top + notes[0].bounds.height);
});

test("a child deployment connector attaches to the illustrated container instance", () => {
  const model = decodeModel(readFileSync("tests/acceptance/deployment-instances.yaml", "utf8"));
  model.elements.push(
    { id: "host-a", kind: "node", name: "Host A", responsibility: "" },
    { id: "host-b", kind: "node", name: "Host B", responsibility: "" },
  );
  model.diagrams.push(
    {
      id: "environment",
      title: "Environment",
      kind: "deployment",
      placements: [
        { element: "host-a", x: 200, y: 100 },
        { element: "host-b", x: 1000, y: 500 },
      ],
      relationships: [],
    },
    {
      id: "deployment-host-a",
      title: "Host A deployment",
      kind: "deployment",
      scope: { element: "host-a" },
      placements: [],
      relationships: ["instance-path"],
      instances: [
        { id: "app-instance", element: "app-b", count: 3, x: 200, y: 500 },
        { id: "another-replica", element: "app-b", count: 1, x: 300, y: 720 },
      ],
    },
  );
  model.relationships.push({
    id: "instance-path",
    source: "app-b",
    target: "host-b",
    label: "Sends job",
  });
  const validated = decodeModel(JSON.stringify(model));
  const draw = diagram(validated, "deployment-host-a");
  const scene = buildScene(validated, draw);
  assert.equal(scene.edges.length, 1);
  const path = scene.edges[0];
  const app = scene.instanceCards[0];
  const instancePort = path.points[0];
  assert.deepEqual(instancePort, { x: app.x + app.width / 2, y: app.y });
  assert.equal(path.arrow.id, "instance-path");
  assert.equal(path.description, "Application B to Host B, Sends job");
  assert.equal(buildScene(validated, diagram(validated, "environment")).edges.length, 0);
  const anchored = applyIntent(validated, {
    type: "editArrow",
    diagramId: draw.id,
    arrow: path.arrow,
    layout: { anchors: { start: { side: "left", offset: 0.5 } } },
  });
  const changed = buildScene(anchored, diagram(anchored, draw.id)).edges[0];
  assert.deepEqual(changed.start, { x: app.x - app.width / 2, y: app.y });
  assert.ok(changed.points[1].x < changed.start.x);
  assert.equal(changed.startCard.item.id, app.item.id);
  assert.deepEqual(changed.end, path.end);
  assert.equal(buildScene(anchored, diagram(anchored, "environment")).edges.length, 0);

  const manual = applyIntent(anchored, {
    type: "editArrow",
    diagramId: draw.id,
    arrow: path.arrow,
    layout: { label: { x: 500, y: 440 } },
  });
  const moveReplica = {
    type: "moveInstance",
    diagramId: draw.id,
    instanceId: "another-replica",
    position: { x: 365, y: 700 },
  } as const;
  const unaffected = prepareDrawingEdit(manual, moveReplica).intent;
  assert.equal(unaffected, moveReplica);
  assert.throws(
    () =>
      applyIntent(manual, {
        ...moveReplica,
        labelMoves: [{ arrowId: path.arrow.id, position: { x: 700, y: 440 } }],
      }),
    /manually placed arrow labels/,
  );
  const moved = prepareDrawingEdit(manual, {
    ...moveReplica,
    instanceId: "app-instance",
  }).model;
  const manualEdge = buildScene(manual, diagram(manual, draw.id)).edges[0];
  const movedEdge = buildScene(moved, diagram(moved, draw.id)).edges[0];
  assert.notDeepEqual(movedEdge.centre, manualEdge.centre);
  assert.deepEqual(movedEdge.centre, {
    x: manualEdge.centre.x + (movedEdge.labelOrigin.x - manualEdge.labelOrigin.x),
    y: manualEdge.centre.y + (movedEdge.labelOrigin.y - manualEdge.labelOrigin.y),
  });

  const withPlacement = structuredClone(manual);
  diagram(withPlacement, draw.id).placements.push({ element: "app-b", x: 410, y: 500 });
  const decoded = decodeModel(encodeModel(withPlacement));
  const localScene = buildScene(decoded, diagram(decoded, draw.id));
  assert.equal(localScene.instanceCards.length, 2, "the placement does not hide any replica");
  assert.equal(localScene.edges[0].startCard, localScene.cards[0]);
  const translatedInstance = prepareDrawingEdit(decoded, {
    ...moveReplica,
    instanceId: "app-instance",
  }).model;
  assert.deepEqual(
    diagram(translatedInstance, draw.id).arrowLayouts,
    diagram(decoded, draw.id).arrowLayouts,
    "moving a replica cannot move a label on the ordinary depiction’s arrow",
  );
});

test("a local depiction replaces the same element's parent ghost without losing its child arrow", () => {
  const model = drillModel({ x: 9000, y: 150 });
  const child = diagram(model, "containers-system-a");
  model.elements.push({ id: "app", kind: "container", name: "App", responsibility: "" });
  child.placements.push(
    { element: "app", x: 300, y: 250 },
    { element: "system-b", x: 750, y: 250 },
  );
  model.relationships.push({ id: "child", source: "app", target: "system-b", label: "Uses" });
  child.relationships.push("child");
  const validated = decodeModel(JSON.stringify(model));
  const scene = buildScene(validated, diagram(validated, child.id));
  assert.equal(scene.ghosts.length, 0);
  const local = scene.cards.find((c) => c.item.id === "system-b")!;
  assert.deepEqual(scene.edges[0].points.at(-1), { x: local.x - local.width / 2, y: local.y });
  assert.ok(scene.width < 1400);
  assert.equal(diagram(validated, "context").placements[1].x, 9000);
});

test("an inherited arrow remains indexed without its invisible label changing the fitted canvas", () => {
  const model = drillModel({ x: 950, y: 150 });
  const child = diagram(model, "containers-system-a");
  const before = buildScene(model, child);
  model.relationships[0].label = "Inherited details ".repeat(70);
  const after = buildScene(model, child);
  assert.equal(after.subduedEdges[0].arrow.id, "depends");
  assert.equal(after.edges.length, 0);
  assert.deepEqual(
    [after.left, after.top, after.width, after.height],
    [before.left, before.top, before.width, before.height],
  );
});

test("manual connector ends follow a rounded shape, then move and resize with it", () => {
  const original = decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
  const drawingId = "containers-system-b";
  const arrow = original.relationships.find((item) => item.id === "records")!;
  const anchoring = applyIntent(original, {
    type: "editArrow",
    diagramId: drawingId,
    arrow,
    layout: { route: "angled", anchors: { start: { side: "top", offset: 0.35 } } },
  });
  const anchor = buildScene(anchoring, diagram(anchoring, drawingId)).edges.find(
    (item) => item.arrow.id === arrow.id,
  )!;
  const sameRouteWithoutAnchor = applyIntent(anchoring, {
    type: "editArrow",
    diagramId: drawingId,
    arrow,
    layout: { anchors: null },
  });
  const automatic = buildScene(
    sameRouteWithoutAnchor,
    diagram(sameRouteWithoutAnchor, drawingId),
  ).edges.find((item) => item.arrow.id === arrow.id)!;
  assert.deepEqual(anchor.end, automatic.end);
  assert.deepEqual(anchor.start, {
    x: anchor.startCard.x - anchor.startCard.width * 0.15,
    y: anchor.startCard.y - anchor.startCard.height / 2,
  });
  assert.ok(anchor.points[1].y < anchor.start.y, "the first leg leaves from the chosen side");
  assert.ok(
    anchor.points
      .slice(1)
      .every((p, i) => p.x === anchor.points[i].x || p.y === anchor.points[i].y),
  );
  const projected = projectConnectorEdit(
    anchoring,
    diagram(anchoring, drawingId),
    buildScene(anchoring, diagram(anchoring, drawingId)),
    arrow.id,
    { anchors: { end: { side: "bottom", offset: 0.5 } } },
  );
  const preview = projected.scene.edges.find((item) => item.arrow.id === arrow.id)!;
  assert.ok(!("label" in projected.layout), "automatic label stays automatic");
  assert.deepEqual(preview.start, anchor.start);
  assert.deepEqual(preview.end, {
    x: preview.endCard.x,
    y: preview.endCard.y + preview.endCard.height / 2,
  });
  assert.deepEqual(anchoring.diagrams.find((d) => d.id === drawingId)!.arrowLayouts?.[0]?.anchors, {
    start: { side: "top", offset: 0.35 },
  });
  const layout = diagram(anchoring, drawingId);
  const card = layout.placements.find((p) => p.element === arrow.source)!;
  card.x += 48;
  card.y += 29;
  card.size = { width: 300, height: 120 };
  const moved = buildScene(anchoring, layout).edges.find((item) => item.arrow.id === arrow.id)!;
  assert.deepEqual(moved.start, { x: card.x - 45, y: card.y - 60 });
});

test("end anchors snap to the painted crown on a cylinder and the head on a person", () => {
  const at = { x: 400, y: 200, width: 216, height: 100 };
  const cylinder = { ...at, shape: "cylinder", kind: "container" } as const;
  const person = { ...at, shape: "box", kind: "person" } as const;
  const top = { side: "top", offset: 0.5 } as const;
  assert.deepEqual(anchoredPort(cylinder, top), { x: 400, y: 150 });
  assert.deepEqual(anchoredPort(cylinder, { ...top, offset: 0 }), { x: 292, y: 168 });
  assert.deepEqual(anchoredPort(cylinder, { ...top, offset: 0 }, true), { x: 292, y: 162 });
  assert.deepEqual(anchoredPort(person, top), { x: 400, y: 130 });
  assert.deepEqual(anchorForPoint(person, { x: 400, y: 127 }), top);
  assert.deepEqual(anchorForPoint(cylinder, { x: 509, y: 210 }), { side: "right", offset: 0.6 });
});

test("the model-wide style chooses the painted cylinder edge when rendering a local anchor", () => {
  const original = decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
  const drawingId = "containers-system-b";
  const arrow = original.relationships.find((item) => item.id === "records")!;
  const end = { side: "top", offset: 0 } as const;
  const anchored = applyIntent(original, {
    type: "editArrow",
    diagramId: drawingId,
    arrow,
    layout: { anchors: { end } },
  });
  const child = diagram(anchored, drawingId);
  child.presentation = { style: "clean" };
  const plain = buildScene(anchored, child).edges.find((edge) => edge.arrow.id === arrow.id)!;
  const inked = applyIntent(anchored, {
    type: "setModelPresentation",
    presentation: { style: "hand-drawn" },
  });
  const rerouted = buildScene(inked, diagram(inked, drawingId)).edges.find(
    (edge) => edge.arrow.id === arrow.id,
  )!;
  assert.deepEqual(plain.end, anchoredPort(plain.endCard, end));
  assert.deepEqual(rerouted.end, anchoredPort(rerouted.endCard, end, true));
  assert.notDeepEqual(rerouted.end, plain.end);
  assert.deepEqual(inked.diagrams, anchored.diagrams);
});

test("a Component copied to an earlier diagram stays outside its scope and keeps its original code parent on reopen", () => {
  const original = fixture();
  const before = applyIntent(original, {
    type: "expandElement",
    diagramId: "components-application-b",
    elementId: "component-c",
  });
  const borrowed = applyIntent(before, {
    type: "placeExisting",
    diagramId: "components-application-a",
    elementId: "component-c",
    position: { x: 200, y: 160 },
  });
  const reopened = decodeModel(encodeModel(borrowed));
  assert.equal(parentDiagramId(reopened, "code-component-c"), "components-application-b");
  const drawing = diagram(reopened, "components-application-a");
  assert.deepEqual(drawing.placements, [
    { element: "component-c", reference: true, x: 200, y: 160 },
  ]);
  const scene = buildScene(reopened, drawing);
  assert.ok(disjoint(cardBox(scene.cards[0]), boundaryBox(scene.boundary!)));
});

test("portable legacy deployment uses the same parent for navigation, endpoint validation and drawing", () => {
  const fromFixture = fixture();
  let model = applyIntent(fromFixture, { type: "addDeployment", title: "Environment A" });
  function node(diagramId: string, id: string, name: string, x: number) {
    model = applyIntent(model, {
      type: "addElement",
      diagramId,
      element: { id, kind: "node", name, responsibility: "" },
      position: { x, y: 100 },
      focal: false,
    });
  }
  node("environment-a", "host-a", "Host A", 200);
  node("environment-a", "host-b", "Host B", 660);
  node("deployment-host-a", "runtime", "Runtime", 220);
  delete diagram(model, "deployment-host-a").scope;
  model = decodeModel(encodeModel(model));

  model = applyIntent(model, {
    type: "addArrow",
    diagramId: "deployment-host-a",
    arrow: { id: "runtime-peer", source: "runtime", target: "host-b", label: "Contacts" },
  });
  model = decodeModel(encodeModel(model));
  const active = diagram(model, "deployment-host-a");
  assert.equal(active.scope, undefined, "reading a legacy deployment does not change its file");
  assert.equal(parentDiagramId(model, active.id), "environment-a");
  const scene = buildScene(model, active);
  assert.equal(scene.scopeLabel, "Host A");
  assert.ok(scene.boundary);
  assert.deepEqual(
    scene.ghosts.map((card) => card.item.id),
    ["host-b"],
  );
  assert.deepEqual(
    scene.edges.map((edge) => edge.arrow.id),
    ["runtime-peer"],
  );
});

test("component connectors meet the painted body for Auto, straight, angled and curved routes", () => {
  const model = fixture();
  const view = diagram(model, "components-application-b");
  // No label collision: the automatic route takes the direct horizontal path.
  const relationship = model.relationships.find(({ id }) => id === "component-c-interface")!;
  delete relationship.protocol;
  for (const route of [undefined, "straight", "angled", "curved"] as const) {
    view.arrowLayouts = route ? [{ arrow: "component-c-interface", route }] : [];
    const scene = buildScene(model, view);
    const [from, to] = scene.cards;
    const [edge] = scene.edges;
    assert.equal(edge.start.x, from.x + from.width / 2, route ?? "Auto");
    assert.equal(edge.end.x, to.x - to.width / 2 + 24, route ?? "Auto");
  }
});

test("Straight uses a single segment even when both manual attachments face away", () => {
  const original = decodeModel(readFileSync("tests/acceptance/arrow-layout.yaml"));
  const drawingId = "containers-system-b";
  const arrow = original.relationships.find((item) => item.id === "sends")!;
  const anchors = {
    start: { side: "left", offset: 0.25 },
    end: { side: "right", offset: 0.75 },
  } as const;
  const withAnchors = applyIntent(original, {
    type: "editArrow",
    diagramId: drawingId,
    arrow,
    layout: { route: "straight", anchors },
  });
  const child = diagram(withAnchors, drawingId);
  const edge = buildScene(withAnchors, child).edges.find((item) => item.arrow.id === arrow.id)!;
  const start = anchoredPort(edge.startCard, anchors.start);
  const end = anchoredPort(edge.endCard, anchors.end);
  assert.deepEqual(edge.points, [start, end]);
  assert.equal(edge.overlay, false, "the shaft stays behind unrelated cards");
  assert.equal(edge.tipOverlay, true, "the far-edge tip is visible above the target");
  assert.equal(edge.labelOrigin.x, (start.x + end.x) / 2);

  const auto = applyIntent(withAnchors, {
    type: "editArrow",
    diagramId: drawingId,
    arrow,
    layout: { route: null },
  });
  const rerouted = buildScene(auto, diagram(auto, drawingId)).edges.find(
    (item) => item.arrow.id === arrow.id,
  )!;
  assert.ok(rerouted.points.length > 2, "Auto still routes around the endpoint shapes");
  assert.equal(rerouted.overlay, false);
  assert.equal(rerouted.tipOverlay, false);
  assert.deepEqual(rerouted.start, start);
  assert.deepEqual(rerouted.end, end);
});

test("authored Angled elbows survive reopening and reset on conversion from Straight", () => {
  const model = decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
  const drawingId = "containers-system-b";
  const arrow = model.relationships.find((item) => item.id === "records")!;
  const edit = (source: Model, layout: ArrowLayoutPatch) =>
    applyIntent(source, { type: "editArrow", diagramId: drawingId, arrow, layout });
  const edge = (source: Model) =>
    buildScene(source, diagram(source, drawingId)).edges.find(
      (item) => item.arrow.id === arrow.id,
    )!;
  const fixed = applyIntent(model, {
    type: "editArrow",
    diagramId: drawingId,
    arrow,
    layout: { route: "angled", anchors: { end: { side: "bottom", offset: 0.65 } } },
  });
  const baseline = edge(fixed);
  const inside = { x: baseline.startCard.x - 16, y: baseline.startCard.y + 17 };
  const outside = { x: baseline.startCard.x - 220, y: baseline.startCard.y + 160 };
  const authored = edit(fixed, {
    bends: { first: { ...inside, free: true }, second: { ...outside, free: true } },
  });
  const routed = edge(authored);
  assert.deepEqual(
    routed.elbows!.handles,
    [inside, outside],
    "free elbow handles keep their authored coordinates",
  );
  assert.deepEqual(routed.start, baseline.start, "editing free elbows preserves the source anchor");
  assert.deepEqual(routed.end, baseline.end, "editing free elbows preserves the target anchor");
  assert.ok(routed.points.some((p) => p.x === inside.x && p.y === inside.y));
  assert.ok(routed.points.some((p) => p.x === outside.x && p.y === outside.y));
  assert.ok(
    routed.points
      .slice(1)
      .every((p, i) => p.x === routed.points[i].x || p.y === routed.points[i].y),
  );
  const reopened = decodeModel(encodeModel(authored));
  assert.deepEqual(
    edge(reopened).path,
    routed.path,
    "reopening the model restores the exact Angled route",
  );
  const straightModel = edit(reopened, { route: "straight" });
  const straight = edge(straightModel);
  assert.equal(straight.elbows, undefined, "Straight hides the elbow handles");
  const converted = edge(edit(straightModel, { route: "angled" }));
  assert.deepEqual(
    converted.path,
    straight.path,
    "switching from Straight to Angled keeps the visible line until an elbow moves",
  );
  assert.equal(converted.elbows?.handles.length, 2, "Angled exposes two fresh elbow handles");
  assert.notDeepEqual(
    converted.elbows?.handles,
    routed.elbows?.handles,
    "converting from Straight does not reuse the previous authored elbows",
  );
  assert.deepEqual(
    edge(edit(reopened, { bends: null })).path,
    baseline.path,
    "resetting free elbows restores the original automatic Angled route",
  );
});

test("an Angled connector does not double back at or between authored elbows", () => {
  const a = { x: 149, y: 193, width: 200, height: 100, kind: "system", shape: "box" } as const;
  const b = { x: 640, y: 203, width: 200, height: 100, kind: "system", shape: "box" } as const;
  const start = { x: 249, y: 193 };
  const end = { x: 540, y: 203 };
  const cases = [
    // The screenshot: the route dips to the low elbow, then retraces its stem.
    [
      { x: 312, y: 48 },
      { x: 368, y: 330 },
    ],
    // A detour around the source may not overshoot a later required point and
    // then retrace its own path to satisfy the join constraint.
    [
      { x: 70, y: 48 },
      { x: 263, y: 253 },
    ],
    [
      { x: 70, y: 143 },
      { x: 526, y: 48 },
    ],
  ];
  for (const bends of cases) {
    const { path } = routeFixedAnchors(
      a,
      b,
      { end: { side: "left", offset: 0.5 } },
      { start, end },
      "angled",
      false,
      bends,
    );
    const points = pathPoints(path);
    assert.deepEqual(points[0], start);
    assert.deepEqual(points.at(-1), end);
    const indices = bends.map((bend) => points.findIndex((p) => p.x === bend.x && p.y === bend.y));
    assert.ok(indices[0] > 0 && indices[1] > indices[0]);
    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1];
      const at = points[i];
      const following = points[i + 1];
      assert.ok(previous.x === at.x || previous.y === at.y);
      if (following) {
        assert.ok(
          (at.x - previous.x) * (following.x - at.x) + (at.y - previous.y) * (following.y - at.y) >=
            0,
          JSON.stringify(points),
        );
      }
    }
  }
});

test("moving a shape shifts only attached manual label positions and persists their original offset", () => {
  const original = decodeModel(readFileSync("tests/acceptance/arrow-layout.yaml"));
  const id = "containers-system-b";
  const unrelated = {
    id: "unrelated",
    source: "application-c",
    target: "data-store-b",
    label: "Writes",
  };
  const withOther = applyIntent(original, { type: "addArrow", diagramId: id, arrow: unrelated });
  const model = applyIntent(withOther, {
    type: "editArrow",
    diagramId: id,
    arrow: unrelated,
    layout: { label: { x: 420, y: 80 } },
  });
  const move = {
    type: "moveElement",
    diagramId: id,
    elementId: "application-b",
    position: { x: 720, y: 320 },
  } as const;
  const before = buildScene(model, diagram(model, id)).edges.find((e) => e.arrow.id === "sends")!;
  const unadjusted = applyIntent(model, move);
  const projected = buildScene(unadjusted, diagram(unadjusted, id)).edges.find(
    (e) => e.arrow.id === "sends",
  )!;
  const edited = prepareDrawingEdit(model, move);
  assert.deepEqual(applyIntent(model, edited.intent), edited.model, "hosted replay is exact");
  const updated = decodeModel(encodeModel(edited.model));
  const after = buildScene(updated, diagram(updated, id)).edges.find(
    (e) => e.arrow.id === "sends",
  )!;
  const following = {
    x: before.centre.x + projected.labelOrigin.x - before.labelOrigin.x,
    y: before.centre.y + projected.labelOrigin.y - before.labelOrigin.y,
  };
  assert.deepEqual(after.centre, following);
  assert.notDeepEqual(after.centre, before.centre);
  assert.deepEqual(
    diagram(updated, id).arrowLayouts?.find((item) => item.arrow === "unrelated")?.label,
    { x: 420, y: 80 },
  );
  assert.throws(
    () =>
      applyIntent(model, {
        ...move,
        labelMoves: [{ arrowId: unrelated.id, position: following }],
      }),
    /manually placed arrow labels/,
  );
  assert.throws(() =>
    applyIntent(model, {
      ...move,
      labelMoves: [{ arrowId: "sends", position: { x: 1_000_001, y: 0 } }],
    }),
  );
});

test("group and ungrouped selection moves carry a manual label once and leave automatic labels unset", () => {
  const model = decodeModel(readFileSync("tests/acceptance/arrow-layout.yaml"));
  const id = "containers-system-b";
  const elements = ["application-c", "application-b"];
  const automatic = {
    id: "unplaced-auto",
    source: "application-b",
    target: "data-store-b",
    label: "Persists",
  };
  const augmented = applyIntent(model, { type: "addArrow", diagramId: id, arrow: automatic });
  const grouped = applyIntent(augmented, {
    type: "addVisualGroup",
    diagramId: id,
    group: { id: "pair", label: "Pair", members: elements },
  });
  const layout = diagram(grouped, id).arrowLayouts!.find((item) => item.arrow === "sends")!;
  const delta = { x: 100, y: 90 };
  const intents = [
    { type: "layoutSelection", diagramId: id, elements, layout: { type: "move", delta } },
    { type: "moveVisualGroup", diagramId: id, groupId: "pair", delta },
  ] satisfies Intent[];
  for (const intent of intents) {
    const moved = prepareDrawingEdit(grouped, intent).model;
    assert.deepEqual(diagram(moved, id).arrowLayouts, [
      {
        ...layout,
        label: { x: layout.label!.x + delta.x, y: layout.label!.y + delta.y },
      },
      { arrow: automatic.id, route: "straight" },
    ]);
  }
});

test("text growth expands a fixed card's boundary and keeps its pinned port on the painted edge", () => {
  const original = decodeModel(readFileSync("tests/acceptance/canvas-layout.yaml"));
  const drawingId = "containers-system-b";
  const arrow = original.relationships.find((item) => item.id === "records")!;
  const model = applyIntent(original, {
    type: "editArrow",
    diagramId: drawingId,
    arrow,
    layout: { anchors: { start: { side: "top", offset: 0.5 } } },
  });
  const before = buildScene(model, diagram(model, drawingId));
  const seen = before.cards.find((card) => card.item.id === arrow.source)!;
  model.elements.find((item) => item.id === arrow.source)!.responsibility =
    "Save pending changes to disk and keep all committed updates.\n".repeat(11);
  const after = buildScene(model, diagram(model, drawingId));
  const grown = after.cards.find((card) => card.item.id === arrow.source)!;
  const edge = after.edges.find((edge) => edge.arrow.id === arrow.id)!;
  assert.equal(grown.width, seen.width);
  assert.deepEqual({ x: grown.x, y: grown.y }, { x: seen.x, y: seen.y });
  assert.ok(grown.height > seen.height);
  assert.deepEqual(edge.start, { x: grown.x, y: grown.y - grown.height / 2 });
  assert.ok(after.boundary!.top < grown.y - grown.height / 2);
  assert.ok(after.top < after.boundary!.top);
  assert.ok(after.top + after.height >= after.boundary!.top + after.boundary!.height);
});

test("an unpinned label on a straight connector clears an intervening card without bending the line", () => {
  const model = drillModel({ x: 560, y: 140 });
  model.elements.push({
    id: "system-c",
    kind: "system",
    name: "System C",
    responsibility: "Stores changes",
  });
  const view = diagram(model, "context");
  view.placements.push({ element: "system-c", x: 940, y: 140 });
  model.relationships = [
    {
      id: "reads",
      source: "system-a",
      target: "system-c",
      label: "Reads and commits model changes",
    },
  ];
  view.relationships = ["reads"];
  view.arrowLayouts = [{ arrow: "reads", route: "straight" }];
  const scene = buildScene(model, view);
  const edge = scene.edges[0]!;
  const middle = scene.cards.find((card) => card.item.id === "system-b")!;
  const { labelWidth: width, labelHeight: height, centre } = edge;
  assert.equal(edge.path.segments.length, 1);
  assert.equal(edge.path.segments[0]?.kind, "line");
  assert.ok(
    disjoint(cardBox(middle), {
      left: centre.x - width / 2,
      right: centre.x + width / 2,
      top: centre.y - height / 2,
      bottom: centre.y + height / 2,
    }),
  );
  assert.notDeepEqual(centre, edge.labelOrigin);
  assert.equal(centre.y + height / 2, edge.start.y - 5);
  view.arrowLayouts[0]!.label = { x: middle.x, y: middle.y };
  const pinned = buildScene(model, view).edges[0]!;
  assert.deepEqual(pinned.centre, { x: middle.x, y: middle.y });
  assert.deepEqual(pinned.path, edge.path);
});
