import { pathPoints } from "../../packages/editor/src/arrow-path";
import { arrowPathSvg } from "../../packages/editor/src/arrow-path-svg";
import assert from "node:assert/strict";
import test from "node:test";
import type { ArrowRoute } from "@archie/model/context";
import { routeArrow } from "../../packages/editor/src/arrow-routing";

const left = { x: 100, y: 150, width: 180, height: 90 };
const right = { x: 500, y: 220, width: 180, height: 90 };
const options: ArrowRoute[] = ["straight", "angled", "curved"];

test("all forced route styles attach to the target and produce finite authored geometry", () => {
  for (const style of options) {
    const route = routeArrow(style, left, right, 0);
    assert.equal(pathPoints(route.path).at(-1)?.x, right.x - right.width / 2);
    assert.ok(pathPoints(route.path).every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)));
    assert.match(arrowPathSvg(route.path), style === "curved" ? /C/ : /L/);
    assert.notDeepEqual(pathPoints(route.path)[0], pathPoints(route.path).at(-1));
  }
});

test("aligned pairs keep authored bends and curvature instead of becoming straight", () => {
  const aligned = { ...right, y: left.y };
  assert.ok(
    pathPoints(routeArrow("angled", left, aligned, 0).path).some((point) => point.y !== left.y),
  );
  assert.ok(
    pathPoints(routeArrow("curved", left, aligned, 0).path).some((point) => point.y !== left.y),
  );
});

test("overlapping and identical endpoints use non-degenerate visible roof ports in every mode", () => {
  for (const style of options) {
    for (const target of [left, { ...left, x: 137, height: 126 }]) {
      const route = routeArrow(style, left, target, -20);
      assert.notDeepEqual(pathPoints(route.path)[0], pathPoints(route.path).at(-1));
      assert.equal(pathPoints(route.path).at(-1)?.y, target.y - target.height / 2);
      assert.ok(pathPoints(route.path).some((point) => point.y < target.y - target.height / 2));
    }
  }
});

test("each angled elbow keeps its sibling and connectors attached across routing orientations", () => {
  for (const [target, roof] of [
    [right, 0],
    [{ ...right, y: left.y }, 0],
    [{ ...right, x: 155, y: 500 }, 0],
    [{ ...left, x: 130, height: 126 }, 0],
    [{ ...right, x: -400 }, 0],
  ] as const) {
    const before = routeArrow("angled", left, target, roof);
    const { handles } = before.elbows!;
    const first = { x: handles[0].x + 20, y: handles[0].y - 35 };
    const second = { x: handles[1].x - 30, y: handles[1].y + 45 };
    const bends = { first: { ...first, free: true } } as const;
    const editedFirst = routeArrow("angled", left, target, roof, bends);
    const editedBoth = routeArrow("angled", left, target, roof, {
      ...bends,
      second: { ...second, free: true },
    });
    assert.deepEqual(editedFirst.elbows!.handles, [first, handles[1]]);
    assert.deepEqual(editedBoth.elbows!.handles, [first, second]);
    assert.deepEqual(pathPoints(editedBoth.path)[0], pathPoints(before.path)[0]);
    assert.deepEqual(pathPoints(editedBoth.path).at(-1), pathPoints(before.path).at(-1));
    assert.ok(
      pathPoints(editedBoth.path)
        .slice(1)
        .every(
          (point, i) =>
            point.x === pathPoints(editedBoth.path)[i].x ||
            point.y === pathPoints(editedBoth.path)[i].y,
        ),
    );
  }
});
