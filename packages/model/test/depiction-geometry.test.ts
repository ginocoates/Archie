import assert from "node:assert/strict";
import { test } from "node:test";

import { depictionMetrics } from "../src/depiction-geometry";
import type { Element } from "../src/types";

const item: Element = {
  id: "job",
  kind: "container",
  name: "Import job",
  responsibility: "Imports stock",
};

test("cards that fit padded text keep their geometry; silhouettes reserve space for chrome", () => {
  const generic = depictionMetrics(item, "container");
  assert.equal(generic.height, 100);
  assert.equal(generic.baselines.name[0], 32);

  const cylinder = depictionMetrics({ ...item, shape: "cylinder" }, "container");
  assert.equal(cylinder.baselines.name[0], 68);
  assert.ok(cylinder.height > generic.height);
});

test("short authored shapes grow to their wrapped text at the default font without changing width", () => {
  const authored = { width: 120, height: 60 };
  const populated = {
    ...item,
    shape: "browser" as const,
    technology: "Electron",
    responsibility: "Handle file dialogue\nConfirm save access\nWrite recovery copies",
  };
  const short = depictionMetrics(populated, "container", authored);
  const { baselines } = short;
  assert.deepEqual(short.fixed, authored);
  assert.equal(short.width, authored.width);
  assert.ok(short.height > authored.height);
  assert.ok(baselines.name[0] >= 18 + 14 + 16, "text clears browser chrome");
  assert.ok(baselines.technology[0] - baselines.name.at(-1)! >= 24);
  assert.ok(baselines.kind - baselines.technology.at(-1)! >= 22);
  assert.ok(baselines.description[0] - baselines.kind >= 26);
  assert.ok(short.height - baselines.description.at(-1)! >= 19);

  const larger = depictionMetrics(populated, "container", { width: authored.width, height: 600 });
  assert.equal(larger.height, 600);
  assert.deepEqual(larger.baselines, baselines);

  const enlarged = depictionMetrics(populated, "container", authored, 1.25);
  assert.ok(enlarged.height > short.height);
  assert.equal(enlarged.width, authored.width);
  assert.ok(enlarged.height - enlarged.baselines.description.at(-1)! >= 20);
});

test("populated component cards separate metadata and use relaxed description leading", () => {
  for (const scale of [0.75, 1, 1.25]) {
    const { height, baselines } = depictionMetrics(
      {
        ...item,
        kind: "component",
        name: "Account and Session Service",
        technology: "Node.js\nOIDC",
        responsibility: "Validates sign-in sessions, request proofs and hosted access",
      },
      "component",
      undefined,
      scale,
    );
    assert.ok(baselines.name.length > 1);
    assert.equal(baselines.technology.length, 2);
    assert.ok(baselines.technology[0] - baselines.name.at(-1)! >= 28 * scale);
    assert.ok(baselines.kind - baselines.technology.at(-1)! >= 26 * scale);
    assert.ok(baselines.description[0] - baselines.kind >= 30 * scale);
    assert.ok(baselines.description[1] - baselines.description[0] >= 22 * scale);
    assert.ok(height - baselines.description.at(-1)! >= 14 + 5 * scale);
  }
});
