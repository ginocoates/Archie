import assert from "node:assert/strict";
import test from "node:test";
import { projectArrowLayout, type ArrowRoute, type Diagram } from "@archie/model/context";
import type { AnchorCard } from "../../packages/editor/src/arrow-anchors";
import { anchoredPort } from "../../packages/editor/src/arrow-anchors";
import { pathPoints } from "../../packages/editor/src/arrow-path";
import { arrowPathSvg } from "../../packages/editor/src/arrow-path-svg";
import { resolveArrowPath } from "../../packages/editor/src/resolve-arrow-path";

const from: AnchorCard = { x: 100, y: 150, width: 180, height: 90, kind: "system", shape: "box" };
const to = { ...from, x: 500, y: 220 };
const request = {
  from,
  to,
  obstacles: [],
  labelSize: { width: 40, height: 20 },
  roof: 0,
  self: false,
  avoidObstacles: true,
  inked: false,
};
const end = { side: "bottom", offset: 0.63 } as const;

test("Auto, Straight, Angled and Curved return typed finite geometry with fixed or automatic ports", () => {
  const routes: (ArrowRoute | undefined)[] = [undefined, "straight", "angled", "curved"];
  for (const route of routes) {
    for (const anchors of [undefined, { end }]) {
      const result = resolveArrowPath({ ...request, layout: { route, anchors } });
      const points = pathPoints(result.path);
      assert.ok(points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
      assert.notDeepEqual(points[0], points.at(-1));
      if (anchors) assert.deepEqual(points.at(-1), anchoredPort(to, end));
      assert.equal(result.path.segments[0].kind, route === "curved" ? "cubic" : "line");
      if (route === "straight") assert.equal(result.path.segments.length, 1);
      if (route === "curved") assert.ok(result.curveBody);
      assert.equal(Boolean(result.elbows), route === "angled");
    }
  }
  const farSide = resolveArrowPath({ ...request, layout: { route: "straight", anchors: { end } } });
  assert.equal(farSide.tipOverlay, true);
  assert.equal(
    arrowPathSvg(farSide.path)
      .split(" ")
      .filter((item) => /^[MLC]/.test(item)).length,
    2,
  );
});

test("Auto moves into a requested lane without changing explicit route geometry", () => {
  const auto = resolveArrowPath({ ...request, lane: 20 });
  assert.equal(auto.labelOrigin.y, 5);
  assert.equal(auto.authoredRoute, false);
  const layout = { route: "straight" } as const;
  assert.deepEqual(
    resolveArrowPath({ ...request, layout, lane: 20 }),
    resolveArrowPath({ ...request, layout }),
  );
});

test("fixed angled elbows remain on the routed body and a curved control owns the label origin", () => {
  const first = { x: 280, y: 70, free: true } as const;
  const second = { x: 550, y: 345, free: true } as const;
  const elbow = resolveArrowPath({
    ...request,
    layout: { route: "angled", anchors: { end }, bends: { first, second } },
  });
  const points = pathPoints(elbow.path);
  for (const control of elbow.elbows!.handles)
    assert.ok(points.some((p) => p.x === control.x && p.y === control.y));
  const curve = { x: 333, y: 41 };
  const curved = resolveArrowPath({
    ...request,
    layout: { route: "curved", anchors: { end }, curve },
  });
  assert.deepEqual(curved.curveBody, curve);
  assert.deepEqual(curved.path.segments[0].end, curve);
  assert.deepEqual(curved.labelOrigin, { x: 333, y: 26 });
  assert.deepEqual(curved.path.segments.at(-1)?.end, anchoredPort(to, end));
});

test("a curved overlap still leaves the roof and exposes a handle that can be moved", () => {
  const overlap = { ...request, to: { ...from, x: 130 } };
  const initial = resolveArrowPath({ ...overlap, layout: { route: "curved" } });
  assert.equal(initial.overlay, true);
  assert.equal(initial.path.segments[0].kind, "cubic");
  assert.ok(initial.curveBody && initial.curveBody.y < from.y - from.height / 2);
  const curve = { x: 40, y: -80 };
  const moved = resolveArrowPath({ ...overlap, layout: { route: "curved", curve } });
  assert.deepEqual(moved.path.segments[0].end, curve);
  assert.deepEqual(moved.labelOrigin, { x: 40, y: -95 });
});

test("switching a straight connector to angled leaves its path intact and seeds two on-line elbows", () => {
  for (const anchors of [undefined, { end }]) {
    const drawing: Diagram = {
      id: "context",
      title: "Context",
      kind: "context",
      placements: [],
      relationships: ["request"],
      arrowLayouts: [{ arrow: "request", route: "straight", anchors }],
    };
    const straight = resolveArrowPath({ ...request, layout: drawing.arrowLayouts?.[0] });
    const layout = projectArrowLayout(drawing, "request", { route: "angled" })?.[0];
    const angled = resolveArrowPath({ ...request, layout });
    assert.deepEqual(angled.path, straight.path);
    assert.deepEqual(angled.labelOrigin, straight.labelOrigin);
    assert.equal(angled.tipOverlay, straight.tipOverlay);
    const left = straight.path.start;
    const right = straight.path.segments.at(-1)!.end;
    const [first, second] = angled.elbows!.handles;
    for (const [point, fraction] of [
      [first, 1 / 3],
      [second, 2 / 3],
    ] as const) {
      assert.ok(Math.abs(point.x - (left.x + (right.x - left.x) * fraction)) < 1e-8);
      assert.ok(Math.abs(point.y - (left.y + (right.y - left.y) * fraction)) < 1e-8);
    }
    const dragTo = { x: first.x - 34, y: first.y + 58, free: true } as const;
    const edited = resolveArrowPath({
      ...request,
      layout: { ...layout, bends: { first: dragTo } },
    });
    assert.deepEqual(edited.path.start, left);
    assert.deepEqual(edited.path.segments.at(-1)?.end, right);
    assert.deepEqual(edited.elbows!.handles[1], second);
    assert.deepEqual(edited.elbows!.handles[0], dragTo);
    for (const handle of edited.elbows!.handles)
      assert.ok(
        pathPoints(edited.path).some((point) => point.x === handle.x && point.y === handle.y),
      );
  }
});

test("curved-to-angled follows the original curve through its edited body and keeps its endpoints", () => {
  const curvedLayout = {
    arrow: "request",
    route: "curved",
    curve: { x: 340, y: 28 },
    anchors: { end },
  } as const;
  const drawing: Diagram = {
    id: "context",
    title: "Context",
    kind: "context",
    placements: [],
    relationships: ["request"],
    arrowLayouts: [curvedLayout],
  };
  const curved = resolveArrowPath({ ...request, layout: curvedLayout });
  const layout = projectArrowLayout(drawing, "request", { route: "angled" })?.[0];
  const angled = resolveArrowPath({ ...request, layout });
  assert.deepEqual(angled.path.start, curved.path.start);
  assert.deepEqual(angled.path.segments.at(-1)?.end, curved.path.segments.at(-1)?.end);
  const points = pathPoints(angled.path);
  assert.ok(points.some((point) => Math.abs(point.y - 28) < 4 && Math.abs(point.x - 340) < 18));
  assert.ok(
    angled.path.segments.every(
      (segment, i) =>
        segment.kind === "line" && (points[i].x === segment.end.x || points[i].y === segment.end.y),
    ),
  );
  for (const handle of angled.elbows!.handles)
    assert.ok(points.some((point) => point.x === handle.x && point.y === handle.y));
});
