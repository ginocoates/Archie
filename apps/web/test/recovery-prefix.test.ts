import assert from "node:assert/strict";
import test from "node:test";
import { newModel } from "@archie/model/context";
import type { ModelAction } from "../src/hosted/model-contract";
import type { Journal } from "../src/hosted/recovery/contract";
import { applyPrefix, planPrefix, settleSaveFlight } from "../src/hosted/recovery/reconcile";
import { RecoveryFenceError } from "../src/hosted/recovery/journal";

const base = newModel("Prefix fixture");
const branch = "4594e4bd-86db-407b-8881-ee2bf4b8fbba";
const journal = (actions: ModelAction[]): Journal => ({
  id: branch,
  modelId: branch,
  ownerId: branch,
  holder: branch,
  lease: 1,
  sequence: 5,
  protocol: "v1",
  baseRevision: 4,
  base,
  working: base,
  actions,
  flight: null,
  acknowledged: 5,
});
const restore: ModelAction = { kind: "undo", sourceReceipt: branch, model: base };
const add: ModelAction = {
  kind: "intent",
  intent: {
    type: "addElement",
    diagramId: "context",
    focal: false,
    position: { x: 200, y: 180 },
    element: { id: "system-c", kind: "system", name: "System C", responsibility: "" },
  },
};

test("pending restore and ordinary edit never share a wire batch", async () => {
  const prefix = await planPrefix(journal([restore, add]), branch);
  assert.equal(prefix.count, 1);
  assert.equal(prefix.first, 6);
  assert.deepEqual(prefix.envelope.payload.actions, [restore]);
  const beforeRestore = await planPrefix(journal([add, restore]), branch);
  assert.deepEqual(beforeRestore.envelope.payload.actions, [add]);
});

const style: ModelAction = {
  kind: "intent",
  intent: { type: "setModelPresentation", presentation: { style: "hand-drawn" } },
};

test("a delayed receipt settles only its prefix and never replaces newer local work", async () => {
  const original = journal([add]);
  const first = await planPrefix(original, branch);
  const saved = applyPrefix(base, [add]);
  const working = applyPrefix(saved, [style]);
  const pending = { ...original, flight: first, actions: [add, style], working };
  const receipt = { kind: "saved", revision: 5, model: saved } as const;
  const current = { ...pending, ...settleSaveFlight(pending, first, receipt) };

  assert.equal(current.baseRevision, 5);
  assert.equal(current.acknowledged, 6);
  assert.deepEqual(current.base, saved);
  assert.deepEqual(current.working, working);
  assert.deepEqual(current.actions, [style]);

  const second = await planPrefix(current, branch);
  const newerPending = { ...current, flight: second };
  for (const state of [current, newerPending]) {
    assert.throws(() => settleSaveFlight(state, first, receipt), RecoveryFenceError);
    assert.deepEqual(state.working, working);
  }

  const nextReceipt = { kind: "saved", revision: 6, model: working } as const;
  const done = { ...newerPending, ...settleSaveFlight(newerPending, second, nextReceipt) };
  assert.equal(done.acknowledged, 7);
  assert.equal(done.baseRevision, 6);
  assert.deepEqual(done.base, working);
  assert.deepEqual(done.working, working);
  assert.deepEqual(done.actions, []);
  assert.throws(() => settleSaveFlight(done, second, nextReceipt), RecoveryFenceError);
});

test("failed delivery and out-of-order settlement cannot consume a frozen edit", async () => {
  const original = journal([add]);
  const flight = await planPrefix(original, branch);
  const working = applyPrefix(base, [add]);
  const pending = { ...original, flight, working };
  assert.throws(
    () => settleSaveFlight(pending, flight, { kind: "saved", revision: 6, model: working }),
    RecoveryFenceError,
  );
  assert.throws(
    () => settleSaveFlight({ ...pending, baseRevision: 5 }, flight, { kind: "conflict" }),
    RecoveryFenceError,
  );
  assert.throws(
    () => settleSaveFlight({ ...pending, acknowledged: 6 }, flight, { kind: "conflict" }),
    RecoveryFenceError,
  );
  assert.deepEqual(pending.actions, [add]);
  assert.deepEqual(settleSaveFlight(pending, flight, { kind: "conflict" }), {
    conflict: true,
    flight: null,
  });
  assert.deepEqual(pending.working, working);
  assert.equal(pending.baseRevision, 4);
});
