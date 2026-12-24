import assert from "node:assert/strict";
import test from "node:test";
import { newModel } from "@archie/model/context";
import { hasExportContent } from "../../packages/editor/src/export/content";
import { encodeDiagram, encodeModelPdf } from "../../packages/editor/src/export/encode";
import { THEMES } from "../../packages/editor/src/themes";
import { verifySceneBudget } from "../../packages/editor/src/export/scene-budget";
import { exportFilename, verifyExportRequest } from "../../packages/editor/src/export/contract";
import {
  modelPdfPage,
  pageOverlap,
  pdfPages,
  printMargin,
  rasterSize,
  rasterTiles,
} from "../../packages/editor/src/export/geometry";

test("PNG tiles cover all output pixels including partial edge tiles without double allocation", () => {
  assert.deepEqual(rasterSize({ width: 510.2, height: 550 }, 2), { width: 1021, height: 1100 });
  const size = rasterSize({ width: 513, height: 520 }, 2);
  const tiles = [...rasterTiles(size)];
  assert.equal(tiles.length, 4);
  assert.deepEqual(tiles[3], { x: 1024, y: 1024, width: 2, height: 16 });
  assert.equal(
    tiles.reduce((pixels, tile) => pixels + tile.width * tile.height, 0),
    size.width * size.height,
  );
  assert.throws(() => rasterSize({ width: 4000, height: 2200 }, 3), /large/i);
});

test("physical A4 page tiles keep scale and margins, overlap, and reject excessive page counts", () => {
  const tiled = pdfPages({ width: 1500, height: 2000 }, "portrait", "tile");
  assert.deepEqual(tiled.sheet, { width: 210, height: 297 });
  const [a, b] = tiled.tiles;
  assert.equal(a.width * tiled.scale, 210 - 2 * printMargin);
  assert.ok(Math.abs((a.width - b.x) * tiled.scale - pageOverlap) < 0.001);
  assert.ok(tiled.tiles.length > 1);
  const fit = pdfPages({ width: 1500, height: 2000 }, "landscape", "fit");
  assert.equal(fit.tiles.length, 1);
  assert.ok(2000 * fit.scale <= 210 - 2 * printMargin);
  assert.throws(() => pdfPages({ width: 60000, height: 60000 }, "portrait", "tile"), /24 pages/);
});

test("export requests reject the wrong extension/signal and sanitise suggested names", () => {
  assert.equal(exportFilename("../Test: quotes/file", "svg"), "-Test- quotes-file.svg");
  assert.throws(
    () =>
      verifyExportRequest({
        name: "document.archie.yaml",
        format: "svg",
        bytes: new TextEncoder().encode("<svg />"),
      }),
    /invalid/,
  );
  assert.throws(
    () =>
      verifyExportRequest({
        name: "ok.png",
        format: "png",
        bytes: new TextEncoder().encode("<svg />"),
      }),
    /selected format/,
  );
  assert.doesNotThrow(() =>
    verifyExportRequest({
      name: "ok.svg",
      format: "svg",
      bytes: new TextEncoder().encode("<svg />"),
    }),
  );
});

test("pagination overlaps a clipped text band enough to print its full label on another page", () => {
  const label = { x: 650, y: 955, width: 145, height: 125 };
  const pages = pdfPages({ width: 1400, height: 2000 }, "portrait", "tile", [label]);
  assert.ok(
    pages.tiles.some(
      (tile) =>
        tile.x <= label.x &&
        tile.y <= label.y &&
        tile.x + tile.width >= label.x + label.width &&
        tile.y + tile.height >= label.y + label.height,
    ),
  );
});

test("a small number of heavily wrapped cards fails before mounting the export SVG", () => {
  const card = { name: ["System"], description: Array<string>(575).fill("Responsibility") };
  const scene = {
    cards: Array(250).fill(card),
    ghosts: [],
    instanceCards: [],
    edges: [],
    stepEdges: [],
    notes: [],
    groups: [],
    lifelines: [],
    width: 1000,
    height: 12000,
  } as Parameters<typeof verifySceneBudget>[0];
  assert.doesNotThrow(() => verifySceneBudget({ ...scene, cards: scene.cards.slice(0, 2) }, 13));
  assert.throws(() => verifySceneBudget(scene, 13), /too many export objects/i);
});

test("empty views reject both encoder entry points before accessing rendering or PDF APIs", async () => {
  const model = newModel("Blank architecture");
  const diagram = { ...model.diagrams[0], title: "Named but empty", scopeText: "Heading only" };
  const snapshot = { model: { ...model, diagrams: [diagram] }, theme: THEMES[0], revision: 0 };
  assert.equal(hasExportContent(diagram), false);
  await assert.rejects(encodeDiagram({ ...snapshot, diagram }, { format: "svg" }), /empty drawing/);
  await assert.rejects(
    encodeModelPdf(snapshot, {
      paper: "auto",
      appearance: "print",
      grayscale: false,
    }),
    /no populated drawings/,
  );
  assert.equal(
    hasExportContent({
      ...diagram,
      notes: [{ id: "note", text: "A real authored annotation", x: 10, y: 10 }],
    }),
    true,
  );
});

test("the model PDF chooses the better orientation and centers each vector drawing", () => {
  const portrait = modelPdfPage({ width: 700, height: 1800 }, "auto");
  const landscape = modelPdfPage({ width: 1800, height: 700 }, "auto");
  assert.equal(portrait.paper, "portrait");
  assert.equal(landscape.paper, "landscape");
  assert.equal(portrait.height, 297 - 2 * printMargin);
  assert.equal(landscape.width, 297 - 2 * printMargin);
  assert.ok(Math.abs(2 * portrait.x + portrait.width - 210) < 0.001);
  assert.ok(Math.abs(2 * landscape.y + landscape.height - 210) < 0.001);
  assert.equal(modelPdfPage({ width: 700, height: 1800 }, "landscape").paper, "landscape");
});
