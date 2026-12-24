import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, realpath, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { emptyView, type View } from "@archie/editor/authority";
import { applyIntent, newModel } from "@archie/model/context";
import { encodeModel } from "@archie/model/portable";
import { DesktopSession } from "../src/session";
import { readBound } from "../src/files";
import { AgentAccess } from "../src/agent/access";
import { jsonLines, respond } from "../src/agent/protocol";
import { serveAgent } from "../src/agent/transport";

function defer() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release, ready };
}
const argsFor = (modelId: string, generation: unknown, revision = 0) => ({
  modelId,
  revision,
  navigationGeneration: generation,
  diagramId: "context",
  name: "System A",
  x: 180,
  y: 130,
});
function fixture() {
  let view = emptyView();
  const state = {
    grants: 0,
    commits: 0,
    approval: async (_signal: AbortSignal) => true,
    beforeCreate: () => {},
    beforeDelivery: async () => {},
  };
  const change = (next: Partial<View>) => {
    view = { ...view, ...next };
    access.observe(view);
  };
  const access = new AgentAccess({
    read: () => structuredClone(view),
    initialModel: (name, permit) => {
      state.beforeCreate();
      if (!permit() || view.model) return false;
      change({ model: newModel(name), session: name, switching: false });
      return true;
    },
    edit: (stamp, intent) => {
      assert.equal(view.session, stamp.session);
      assert.equal(view.revision, stamp.revision);
      state.commits++;
      change({ model: applyIntent(view.model!, intent), revision: stamp.revision + 1 });
    },
    approve: ({ signal }) => {
      state.grants++;
      return state.approval(signal);
    },
    changed: () => {},
    beforeDelivery: () => state.beforeDelivery(),
    frameTimeout: 35,
  });
  const activate = (name: string) => {
    const model = newModel(name);
    model.diagrams.push({
      id: "other",
      kind: "landscape",
      title: "Another drawing",
      placements: [],
      relationships: [],
    });
    change({ model, session: name, revision: 0, switching: false });
    access.activate(name, "context");
  };
  return { access, state, activate, change };
}

test("the first approved MCP connection follows; later approvals do not override control", async () => {
  const { access, activate } = fixture();
  activate("A");
  const first = access.accept(() => {});
  const second = access.accept(() => {});
  const third = access.accept(() => {});
  assert.deepEqual(access.connections(), []);
  await access.authorize(first, "First");
  assert.equal(access.connections()[0].following, true);
  await access.authorize(second, "Second");
  assert.deepEqual(
    access.connections().map(({ following }) => following),
    [true, false],
  );
  access.control(first.id, "take-over");
  await access.authorize(third, "Third");
  assert.deepEqual(
    access.connections().map(({ following }) => following),
    [false, false, false],
  );
});

test("the first agent keeps Follow when its approved creation opens the initial model", async () => {
  const { access } = fixture();
  const peer = access.accept(() => {});
  await access.authorize(peer, "Creator");
  access.call(peer, "archie_create_model", { name: "Created by agent" });
  assert.equal(access.connections()[0].following, true);
});

test("a stale edit stays rejected after A to B to A without a revision change", async () => {
  const { access, activate, state } = fixture();
  activate("A");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Client");
  const original = access.call(peer, "archie_inspect", {}) as {
    navigationGeneration: number;
    revision: number;
  };
  access.navigating("A", "other");
  access.activate("A", "other");
  assert.throws(
    () => access.call(peer, "archie_add_system", argsFor("A", original.navigationGeneration)),
    /drawing changed/i,
  );
  access.navigating("A", "context");
  access.activate("A", "context");
  assert.throws(
    () => access.call(peer, "archie_add_system", argsFor("A", original.navigationGeneration)),
    /drawing changed/i,
  );
  const current = access.call(peer, "archie_inspect", {}) as typeof original;
  assert.equal(current.revision, original.revision);
  assert.ok(current.navigationGeneration > original.navigationGeneration);
  access.call(peer, "archie_add_system", argsFor("A", current.navigationGeneration));
  assert.equal(state.commits, 1);
});

test("both model switch and an attempted switch from blank invalidate a pending native approval", async () => {
  for (const startsOpen of [false, true]) {
    const { access, activate, change, state } = fixture();
    if (startsOpen) activate("A");
    const wait = defer();
    state.approval = async (signal) => {
      await wait.ready;
      assert.equal(signal.aborted, true);
      return true;
    };
    const peer = access.accept(() => {});
    const pending = access.authorize(peer, "Pending client");
    change({ switching: true });
    if (startsOpen) activate("B");
    else change({ switching: false });
    wait.release();
    await assert.rejects(pending, /not approved/i);
    assert.deepEqual(access.connections(), []);
  }
});

test("a no-model grant can be consumed once and cannot create after revocation at the commit", async () => {
  const { access, state } = fixture();
  const first = access.accept(() => {});
  const other = access.accept(() => {});
  await access.authorize(first, "First");
  await access.authorize(other, "Other");
  let refusals = 0;
  state.beforeCreate = () => {
    assert.throws(
      () => access.call(other, "archie_create_model", { name: "Not the reserved model" }),
      /not available/i,
    );
    refusals++;
  };
  const created = access.call(first, "archie_create_model", { name: "New model" });
  assert.equal(refusals, 1);
  assert.deepEqual(created, { modelId: "New model", name: "New model", revision: 0, saved: false });
  assert.throws(
    () => access.call(first, "archie_create_model", { name: "Another model" }),
    /not available/i,
  );
  assert.equal(other.open, false);

  const revoked = fixture();
  const peer = revoked.access.accept(() => {});
  await revoked.access.authorize(peer, "Revoked");
  revoked.state.beforeCreate = () => revoked.access.disconnect(peer.id);
  assert.throws(
    () => revoked.access.call(peer, "archie_create_model", { name: "Never created" }),
    /not available/i,
  );
  assert.deepEqual(revoked.access.connections(), []);

  const human = fixture();
  const blocked = human.access.accept(() => {});
  await human.access.authorize(blocked, "Cannot displace human model");
  human.state.beforeCreate = () => human.change({ switching: true });
  assert.throws(
    () => human.access.call(blocked, "archie_create_model", { name: "Never created" }),
    /not available/i,
  );
});

test("revocation before delivery never returns the prepared model payload", async () => {
  const { access, activate, state } = fixture();
  activate("Private model");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Client");
  peer.initialized = true;
  const delay = defer();
  state.beforeDelivery = () => delay.ready;
  const pending = respond(access, peer, {
    jsonrpc: "2.0",
    id: 22,
    method: "tools/call",
    params: { name: "archie_inspect", arguments: {} },
  });
  access.disconnect(peer.id);
  delay.release();
  const answer = await pending;
  assert.match(JSON.stringify(answer), /not available/i);
  assert.doesNotMatch(JSON.stringify(answer), /Private model/);
});

test("the local endpoint refuses malformed or wrong transport proof before prompting", async () => {
  const profile = await mkdtemp(join(tmpdir(), "archie-agent-test-"));
  const { access, state } = fixture();
  const stop = await serveAgent(profile, access);
  try {
    const { socket: endpoint } = JSON.parse(
      await readFile(join(profile, "local-agent/endpoint.json"), "utf8"),
    );
    const connection = createConnection(endpoint);
    await once(connection, "connect");
    const closed = once(connection, "close");
    connection.resume();
    connection.write(JSON.stringify({ archieLocalProof: "0".repeat(64) }) + "\n");
    connection.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", clientInfo: { name: "Not approved" } },
      }) + "\n",
    );
    await closed;
    assert.equal(state.grants, 0);
  } finally {
    await stop();
    await rm(profile, { recursive: true, force: true });
  }
});

test("line framer respects byte bounds and splits Unicode across incoming chunks", async () => {
  const utf8 = Buffer.from('{"name":"東京"}\n{"ok":true}\n');
  const chunks = Array.from(utf8, (byte) => Buffer.from([byte]));
  const all = [];
  for await (const line of jsonLines(Readable.from(chunks), 64)) all.push(line);
  assert.deepEqual(all, [{ name: "東京" }, { ok: true }]);
  await assert.rejects(async () => {
    for await (const _line of jsonLines(Readable.from([Buffer.alloc(20), Buffer.alloc(20)]), 24)) {
      assert.fail("oversized frame must not be delivered");
    }
  }, /too large/i);
});

test("a real File Open that is cancelled still invalidates an approval captured on the blank desktop", async () => {
  const pickerEntered = defer(),
    closePicker = defer(),
    approve = defer();
  let observedSignal: AbortSignal | undefined;
  const session = new DesktopSession({
    locks: "unused",
    chooseOpen: async () => {
      pickerEntered.release();
      await closePicker.ready;
      return null;
    },
    chooseSave: async () => null,
    decision: async () => "return",
    openingChanged: (active) => access.openingChanged(active),
    updated: (view) => access.observe(view),
  });
  const access = new AgentAccess({
    read: () => session.read(),
    approve: async ({ signal }) => {
      observedSignal = signal;
      await approve.ready;
      return true;
    },
    initialModel: (name, guard) => session.createInitialFromAgent(name, guard),
    edit: (stamp, intent) => session.edit(stamp, intent),
    changed: () => {},
  });
  const peer = access.accept(() => {});
  const consent = access.authorize(peer, "Waiting agent");
  const opening = session.open();
  await pickerEntered.ready;
  assert.equal(observedSignal?.aborted, true);
  closePicker.release();
  assert.equal(await opening, false);
  assert.equal(session.read().model, null);
  approve.release();
  await assert.rejects(consent, /not approved/i);
  assert.deepEqual(access.connections(), []);
});

test("an existing grant cannot edit A or deliver its contents while a real Open Recent is reading B", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "archie-agent-ownership-")));
  const a = join(scratch, "A.archie.yaml"),
    b = join(scratch, "B.archie.yaml");
  await writeFile(a, encodeModel(newModel("A")));
  await writeFile(b, encodeModel(newModel("B")));
  const readingB = defer(),
    finishRead = defer(),
    finishDelivery = defer();
  const session = new DesktopSession({
    locks: join(scratch, "locks"),
    chooseOpen: async () => null,
    chooseSave: async () => null,
    decision: async () => "return",
    read: async (file) => {
      if (file === b) {
        readingB.release();
        await finishRead.ready;
      }
      return readBound(file);
    },
    openingChanged: (active) => access.openingChanged(active),
    updated: (view) => access.observe(view),
  });
  const access = new AgentAccess({
    read: () => session.read(),
    approve: async () => true,
    initialModel: (name, guard) => session.createInitialFromAgent(name, guard),
    edit: (stamp, intent) => session.edit(stamp, intent),
    changed: () => {},
    beforeDelivery: () => finishDelivery.ready,
  });
  try {
    assert.equal(await session.open(a), true);
    access.activate(session.read().session, "context");
    const peer = access.accept(() => {});
    await access.authorize(peer, "Local agent");
    const first = access.call(peer, "archie_inspect", {}) as {
      modelId: string;
      navigationGeneration: number;
    };
    const pendingPayload = access.deliver(peer, first);
    const opening = session.open(b, true);
    await readingB.ready;
    assert.throws(
      () =>
        access.call(peer, "archie_add_system", argsFor(first.modelId, first.navigationGeneration)),
      /not available/i,
    );
    finishDelivery.release();
    await assert.rejects(pendingPayload, /not available/i);
    assert.equal(session.read().model?.name, "A");
    assert.equal(session.read().revision, 0);
    finishRead.release();
    assert.equal(await opening, true);
    assert.equal(session.read().model?.name, "B");
    assert.equal(peer.open, false);
  } finally {
    access.close();
    await rm(scratch, { recursive: true, force: true });
  }
});

test("same-revision navigation and a late paint cannot satisfy an older frame or report an older save", async () => {
  const { access, activate, change } = fixture();
  activate("A");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Live");
  const initial = access.call(peer, "archie_inspect", {}) as { navigationGeneration: number };
  const result = access.call(peer, "archie_add_system", argsFor("A", initial.navigationGeneration));
  const receipt = access.presentation(peer, result);
  // The previous disk receipt is for revision 0, not the accepted addition.
  change({
    path: "/test/A.archie.yaml",
    fileResult: {
      session: "A",
      revision: 0,
      operation: "save",
      outcome: "saved",
      path: "/test/A.archie.yaml",
      savedRevision: 0,
    },
  });
  access.painted({
    session: "A",
    diagramId: "context",
    revision: 1,
    navigationGeneration: initial.navigationGeneration + 100,
  });
  access.navigating("A", "other");
  assert.ok(access.activate("A", "other"));
  access.navigating("A", "context");
  const returnedGeneration = access.activate("A", "context")!;
  access.painted({
    session: "A",
    diagramId: "context",
    revision: 1,
    navigationGeneration: initial.navigationGeneration,
  });
  access.painted({
    session: "A",
    diagramId: "context",
    revision: 1,
    navigationGeneration: returnedGeneration,
  });
  assert.deepEqual(await receipt, {
    modelId: "A",
    diagramId: "context",
    systemId: "system-a",
    elementId: "system-a",
    revision: 1,
    presented: false,
    saved: false,
  });
});

test("only the exact painted frame and matching verified disk receipt are marked presented and saved", async () => {
  const { access, activate, change } = fixture();
  activate("A");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Live");
  const generation = access.activate("A", "context")!;
  const first = access.call(peer, "archie_add_system", argsFor("A", generation));
  access.painted({
    session: "A",
    diagramId: "context",
    revision: 1,
    navigationGeneration: generation,
  });
  change({
    path: "/test/A.archie.yaml",
    fileResult: {
      session: "A",
      revision: 1,
      operation: "save",
      outcome: "saved",
      path: "/test/A.archie.yaml",
      savedRevision: 1,
    },
  });
  assert.deepEqual(await access.presentation(peer, first), {
    modelId: "A",
    diagramId: "context",
    systemId: "system-a",
    elementId: "system-a",
    revision: 1,
    presented: true,
    saved: true,
  });
  const second = access.call(peer, "archie_add_person", {
    ...argsFor("A", generation, 1),
    name: "Person A",
  });
  access.painted({
    session: "A",
    diagramId: "other",
    revision: 2,
    navigationGeneration: generation,
  });
  assert.deepEqual(await access.presentation(peer, second), {
    modelId: "A",
    diagramId: "context",
    elementId: "person-a",
    revision: 2,
    presented: false,
    saved: false,
  });
});

test("sequence creation already accepted remains one edit when the architect vetoes later navigation", async () => {
  const { access, activate, state } = fixture();
  activate("A");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Live");
  access.control(peer.id, "follow");
  const generation = access.activate("A", "context")!;
  const create = {
    modelId: "A",
    diagramId: "context",
    revision: 0,
    navigationGeneration: generation,
    title: "New sequence",
  };
  const accepted = access.call(peer, "archie_create_sequence", create);
  const pending = access.route()!;
  assert.equal(pending.target, "new-sequence");
  const receipt = access.presentation(peer, accepted);
  access.control(peer.id, "take-over");
  assert.equal(access.claim(pending), false);
  assert.equal(access.route(), null);
  assert.equal(state.commits, 1);
  const outcome = await receipt;
  assert.deepEqual(outcome, {
    modelId: "A",
    diagramId: "new-sequence",
    createdDiagramId: "new-sequence",
    revision: 1,
    presented: false,
    saved: false,
  });
  assert.throws(() => access.call(peer, "archie_create_sequence", create), /drawing changed/i);
  assert.equal(state.commits, 1);
});

test("a renderer route claim racing a human drawing selection cannot move the canvas back", async () => {
  const { access, activate } = fixture();
  activate("A");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Live");
  access.control(peer.id, "follow");
  const generation = access.activate("A", "context")!;
  const pending = access.call(peer, "archie_activate_diagram", {
    modelId: "A",
    diagramId: "context",
    revision: 0,
    navigationGeneration: generation,
    targetDiagramId: "other",
  });
  const route = access.route()!;
  const result = access.presentation(peer, pending);
  assert.equal(access.claim(route), true);
  access.control(peer.id, "take-over");
  assert.equal(access.commitRoute(route), null);
  assert.equal(
    access.activate("A", "other", { token: route.token, generation: generation + 1 }),
    null,
  );
  assert.equal(access.activate("A", "other"), null);
  assert.deepEqual(await result, {
    modelId: "A",
    diagramId: "other",
    revision: 0,
    navigationOnly: true,
    presented: false,
    saved: false,
  });
  assert.equal(
    (access.call(peer, "archie_inspect", {}) as { activeDrawing: { id: string } }).activeDrawing.id,
    "context",
  );
});

test("a genuine agent route proof cannot activate after its transport is revoked", async () => {
  const { access, activate } = fixture();
  activate("A");
  const first = access.accept(() => {});
  const observer = access.accept(() => {});
  await access.authorize(first, "Following agent");
  await access.authorize(observer, "Observer");
  access.control(first.id, "follow");
  const generation = access.activate("A", "context")!;
  access.call(first, "archie_activate_diagram", {
    modelId: "A",
    diagramId: "context",
    revision: 0,
    navigationGeneration: generation,
    targetDiagramId: "other",
  });
  const route = access.route()!;
  assert.equal(access.claim(route), true);
  const proof = access.commitRoute(route);
  assert.ok(proof);
  access.disconnect(first.id);
  assert.equal(access.activate("A", "other", proof), null);
  assert.equal(access.activate("A", "other"), null);
  assert.equal(
    (access.call(observer, "archie_inspect", {}) as { activeDrawing: { id: string } }).activeDrawing
      .id,
    "context",
  );
});

test("one application request reserves in-flight ownership and replays without another edit", async () => {
  const { access, activate, state } = fixture();
  activate("A");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Live");
  const inspected = access.call(peer, "archie_inspect", {}) as {
    inspectionId: string;
    navigationGeneration: number;
  };
  const args = {
    ...argsFor("A", inspected.navigationGeneration),
    inspectionId: inspected.inspectionId,
    requestId: "operation-first",
  };
  const first = access.request(peer, "archie_add_system", args, 11);
  const duplicate = access.request(
    peer,
    "archie_add_system",
    Object.fromEntries(Object.entries(args).reverse()),
    12,
  );
  await Promise.resolve();
  assert.equal(state.commits, 1);
  access.painted({
    session: "A",
    revision: 1,
    diagramId: "context",
    navigationGeneration: inspected.navigationGeneration,
  });
  const original = await first;
  assert.deepEqual(await duplicate, original);
  assert.deepEqual(await access.request(peer, "archie_add_system", args, 13), original);
  await assert.rejects(
    access.request(peer, "archie_add_system", { ...args, name: "Different" }, 14),
    /different mutation/,
  );
  assert.equal(state.commits, 1);
});

test("reconnection requires a new inspection and cannot revive a rejected stamp", async () => {
  const { access, activate, state } = fixture();
  activate("A");
  const first = access.accept(() => {});
  await access.authorize(first, "Old connection");
  const old = access.call(first, "archie_inspect", {}) as {
    inspectionId: string;
    navigationGeneration: number;
  };
  const stale = {
    ...argsFor("A", old.navigationGeneration),
    inspectionId: old.inspectionId,
    requestId: "old-request",
  };
  access.disconnect(first.id);
  await assert.rejects(access.request(first, "archie_add_system", stale, 1), /not available/i);
  const second = access.accept(() => {});
  await access.authorize(second, "New connection");
  const fresh = access.call(second, "archie_inspect", {}) as typeof old;
  assert.notEqual(fresh.inspectionId, old.inspectionId);
  await assert.rejects(access.request(second, "archie_add_system", stale, 2), /fresh inspection/i);
  await assert.rejects(access.request(second, "archie_add_system", stale, 3), /fresh inspection/i);
  assert.equal(state.commits, 0);
  await access.request(
    second,
    "archie_add_system",
    {
      ...stale,
      requestId: "new-request",
      inspectionId: fresh.inspectionId,
    },
    4,
  );
  assert.equal(state.commits, 1);
});

test("an operation rejected during a real File Open stays rejected after the cancelled chooser", async () => {
  const pickerEntered = defer(),
    cancelPicker = defer();
  const session = new DesktopSession({
    locks: "unused",
    chooseOpen: async () => {
      pickerEntered.release();
      await cancelPicker.ready;
      return null;
    },
    chooseSave: async () => null,
    decision: async () => "return",
    openingChanged: (active) => access.openingChanged(active),
    updated: (view) => access.observe(view),
  });
  const access = new AgentAccess({
    read: () => session.read(),
    approve: async () => true,
    initialModel: (name, guard) => session.createInitialFromAgent(name, guard),
    edit: (stamp, intent) => session.edit(stamp, intent),
    changed: () => {},
    frameTimeout: 20,
  });
  await session.create("Working model");
  access.activate(session.read().session, "context");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Agent");
  const fresh = access.call(peer, "archie_inspect", {}) as {
    inspectionId: string;
    navigationGeneration: number;
    modelId: string;
  };
  const args = {
    ...argsFor(fresh.modelId, fresh.navigationGeneration),
    inspectionId: fresh.inspectionId,
    requestId: "rejected-while-open",
  };
  const opening = session.open();
  await pickerEntered.ready;
  await assert.rejects(access.request(peer, "archie_add_system", args, 10), /not available/i);
  cancelPicker.release();
  await opening;
  await assert.rejects(access.request(peer, "archie_add_system", args, 11), /not available/i);
  assert.equal(session.read().revision, 0);
  assert.equal(session.read().undoLabel, null);
  await access.request(peer, "archie_add_system", { ...args, requestId: "genuinely-new" }, 12);
  assert.equal(session.read().revision, 1);
  assert.match(session.read().undoLabel ?? "", /add.*System A/i);
});

test("two live transports starting at one revision admit a single winner", async () => {
  const { access, activate, state } = fixture();
  activate("A");
  const first = access.accept(() => {});
  const second = access.accept(() => {});
  await access.authorize(first, "First");
  await access.authorize(second, "Second");
  const one = access.call(first, "archie_inspect", {}) as {
    inspectionId: string;
    navigationGeneration: number;
  };
  const two = access.call(second, "archie_inspect", {}) as typeof one;
  const winner = access.request(
    first,
    "archie_add_system",
    {
      ...argsFor("A", one.navigationGeneration),
      inspectionId: one.inspectionId,
      requestId: "winner",
    },
    33,
  );
  const old = {
    ...argsFor("A", two.navigationGeneration),
    name: "Other system",
    inspectionId: two.inspectionId,
    requestId: "loser",
  };
  const refused = access.request(second, "archie_add_system", old, 34);
  await assert.rejects(refused, /revision conflict/i);
  access.painted({
    session: "A",
    diagramId: "context",
    revision: 1,
    navigationGeneration: one.navigationGeneration,
  });
  assert.match(JSON.stringify(await winner), /system-a/);
  assert.equal(state.commits, 1);
  await assert.rejects(access.request(second, "archie_add_system", old, 35), /revision conflict/i);
  assert.equal(state.commits, 1);
});

test("held first delivery identifies a committed old frame as historical after same-revision navigation", async () => {
  const { access, activate, state } = fixture();
  activate("A");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Held receipt");
  const first = access.call(peer, "archie_inspect", {}) as {
    inspectionId: string;
    navigationGeneration: number;
  };
  const gate = defer(),
    reached = defer();
  state.beforeDelivery = async () => {
    reached.release();
    await gate.ready;
  };
  const request = {
    ...argsFor("A", first.navigationGeneration),
    inspectionId: first.inspectionId,
    requestId: "older-presented",
  };
  const pending = access.request(peer, "archie_add_system", request, 50);
  await Promise.resolve();
  access.painted({
    session: "A",
    diagramId: "context",
    revision: 1,
    navigationGeneration: first.navigationGeneration,
  });
  await reached.ready;
  access.navigating("A", "other");
  access.activate("A", "other");
  access.navigating("A", "context");
  access.activate("A", "context");
  gate.release();
  assert.deepEqual(await pending, {
    modelId: "A",
    diagramId: "context",
    elementId: "system-a",
    systemId: "system-a",
    revision: 1,
    presented: false,
    saved: false,
    historical: true,
  });
  await assert.rejects(access.request(peer, "archie_add_system", request, 51), /not available/i);
  assert.equal(state.commits, 1);
});

test("a cached rejection does not expose its old drawing details across a navigation generation", async () => {
  const { access, activate } = fixture();
  activate("A");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Scoped error");
  const first = access.call(peer, "archie_inspect", {}) as {
    modelId: string;
    inspectionId: string;
    navigationGeneration: number;
  };
  const args = {
    ...argsFor("A", first.navigationGeneration),
    requestId: "rejected-arrow",
    inspectionId: first.inspectionId,
    source: "absent",
    target: "missing",
    label: "Bad arrow",
  };
  const { name: _name, x: _x, y: _y, ...arrow } = args;
  await assert.rejects(access.request(peer, "archie_add_arrow", arrow, 61), /choose two/i);
  access.navigating("A", "other");
  access.activate("A", "other");
  access.navigating("A", "context");
  access.activate("A", "context");
  await assert.rejects(
    access.request(peer, "archie_add_arrow", arrow, 62),
    (error: Error) => /not available/i.test(error.message) && !/choose two/i.test(error.message),
  );
});

test("an accepted operation interrupted by File Open can acknowledge its one Undo after the chooser cancels", async () => {
  const pickerEntered = defer(),
    cancelPicker = defer();
  const session = new DesktopSession({
    locks: "unused",
    chooseOpen: async () => {
      pickerEntered.release();
      await cancelPicker.ready;
      return null;
    },
    chooseSave: async () => null,
    decision: async () => "return",
    openingChanged: (active) => access.openingChanged(active),
    updated: (view) => access.observe(view),
  });
  const access = new AgentAccess({
    read: () => session.read(),
    approve: async () => true,
    initialModel: (name, guard) => session.createInitialFromAgent(name, guard),
    edit: (stamp, intent) => session.edit(stamp, intent),
    changed: () => {},
  });
  await session.create("Working model");
  access.activate(session.read().session, "context");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Agent");
  const inspection = access.call(peer, "archie_inspect", {}) as {
    inspectionId: string;
    navigationGeneration: number;
    modelId: string;
  };
  const args = {
    ...argsFor(inspection.modelId, inspection.navigationGeneration),
    inspectionId: inspection.inspectionId,
    requestId: "interrupted-receipt",
  };
  const admitted = access.request(peer, "archie_add_system", args, 10);
  await Promise.resolve();
  assert.equal(session.read().revision, 1);
  const opening = session.open();
  await pickerEntered.ready;
  await assert.rejects(admitted, /not available/i);
  cancelPicker.release();
  assert.equal(await opening, false);
  assert.deepEqual(await access.request(peer, "archie_add_system", args, 11), {
    modelId: inspection.modelId,
    diagramId: "context",
    elementId: "system-a",
    systemId: "system-a",
    revision: 1,
    presented: false,
    saved: false,
  });
  assert.equal(session.read().revision, 1);
  assert.equal(session.read().undoLabel, "Add System A");
  session.undo();
  assert.equal(session.read().model!.elements.length, 0);
  assert.equal(session.read().undoLabel, null);
});

async function deletionFixture() {
  const state = { beforeDelivery: async () => {}, chooseOpen: async () => null };
  const session = new DesktopSession({
    locks: "unused",
    chooseOpen: () => state.chooseOpen(),
    chooseSave: async () => null,
    decision: async () => "return",
    openingChanged: (active) => access.openingChanged(active),
    updated: (view) => access.observe(view),
  });
  const access = new AgentAccess({
    read: () => session.read(),
    approve: async () => true,
    initialModel: (name, guard) => session.createInitialFromAgent(name, guard),
    edit: (stamp, intent) => session.edit(stamp, intent),
    deletion: {
      preview: (actor, stamp, diagram, element) => {
        session.activateDeletionScope(actor, stamp.session, diagram);
        return session.previewDeletion(actor, stamp, diagram, element);
      },
      confirm: (actor, token) => session.confirmDeletion(actor, token),
      release: (actor) => session.releaseDeletionScope(actor),
    },
    beforeDelivery: () => state.beforeDelivery(),
    changed: () => {},
    frameTimeout: 20,
  });
  await session.create("Review model");
  session.edit(session.read(), {
    type: "addElement",
    diagramId: "context",
    element: { id: "system-a", name: "System A", kind: "system", responsibility: "" },
    position: { x: 300, y: 120 },
    focal: false,
  });
  access.activate(session.read().session, "context");
  const peer = access.accept(() => {});
  await access.authorize(peer, "Agent");
  function stamp() {
    const inspected = access.call(peer, "archie_inspect", {}) as {
      modelId: string;
      revision: number;
      navigationGeneration: number;
      inspectionId: string;
    };
    return {
      modelId: inspected.modelId,
      revision: inspected.revision,
      navigationGeneration: inspected.navigationGeneration,
      inspectionId: inspected.inspectionId,
      diagramId: "context",
    };
  }
  const preview = (id: number) =>
    access.request(
      peer,
      "archie_preview_model_deletion",
      { ...stamp(), elementId: "system-a" },
      id,
    ) as Promise<{ token: string }>;
  const confirm = (token: string, id: number) =>
    access.request(peer, "archie_confirm_model_deletion", { ...stamp(), token }, id);
  return { session, state, preview, confirm };
}

test("a held deletion preview is not delivered after a model edit or newer preview", async () => {
  for (const invalidateBy of ["edit", "new preview"]) {
    const { session, state, preview } = await deletionFixture();
    const reached = defer();
    const gate = defer();
    state.beforeDelivery = async () => {
      reached.release();
      await gate.ready;
    };
    const delayed = preview(1);
    const rejection = assert.rejects(delayed, /deletion review changed/i);
    await reached.ready;
    state.beforeDelivery = async () => {};
    if (invalidateBy === "edit") {
      session.edit(session.read(), {
        type: "moveElement",
        diagramId: "context",
        elementId: "system-a",
        position: { x: 210, y: 200 },
      });
    } else {
      assert.ok((await preview(2)).token);
    }
    gate.release();
    await rejection;
    assert.ok(session.read().model?.elements.some((element) => element.id === "system-a"));
  }
});

test("File Open and Return invalidate the desktop agent's deletion review at the same revision", async () => {
  const { session, state, preview, confirm } = await deletionFixture();
  const first = await preview(1);
  const revision = session.read().revision;
  const entered = defer();
  const cancel = defer();
  state.chooseOpen = async () => {
    entered.release();
    await cancel.ready;
    return null;
  };
  const opening = session.open();
  await entered.ready;
  cancel.release();
  await opening;
  assert.equal(session.read().revision, revision);
  await assert.rejects(confirm(first.token, 2), /fresh review/i);
  assert.ok(session.read().model?.elements.some((element) => element.id === "system-a"));
  const fresh = await preview(3);
  assert.notEqual(first.token, fresh.token);
  await confirm(fresh.token, 4);
  assert.ok(!session.read().model?.elements.some((element) => element.id === "system-a"));
  assert.equal(session.read().undoLabel, "Delete System A from model");
});

test("a frame-fenced geometry read refuses delivery after a revision, navigation or preview change", async () => {
  for (const changeKind of ["revision", "navigation", "preview"]) {
    const { access, state, activate, change } = fixture();
    activate("A");
    const peer = access.accept(() => {});
    await access.authorize(peer, "Geometry reader");
    const scope = access.call(peer, "archie_inspect", {}) as { navigationGeneration: number };
    const frame = {
      session: "A",
      diagramId: "context",
      revision: 0,
      navigationGeneration: scope.navigationGeneration,
    };
    access.painted(frame);
    access.geometry(frame, []);
    const entered = defer();
    const release = defer();
    state.beforeDelivery = async () => {
      entered.release();
      await release.ready;
    };
    const read = access.request(
      peer,
      "archie_inspect_geometry",
      { modelId: "A", diagramId: "context" },
      1,
    );
    const refused = assert.rejects(read, /active drawing changed/i);
    await entered.ready;
    if (changeKind === "revision") change({ revision: 1 });
    else if (changeKind === "navigation") {
      access.navigating("A", "other");
      access.activate("A", "other");
    } else access.geometry(frame, null);
    release.release();
    await refused;
  }
});

test("an agent move preserves the attached arrow label offset through Undo and Redo", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-agent-move-label-"));
  const file = join(scratch, "arrow-layout.archie.yaml");
  await writeFile(file, await readFile("tests/acceptance/arrow-layout.yaml"));
  const session = new DesktopSession({
    locks: join(scratch, "locks"),
    chooseOpen: async () => null,
    chooseSave: async () => null,
    decision: async () => "return",
    updated: (view) => access.observe(view),
  });
  const access = new AgentAccess({
    read: () => session.read(),
    approve: async () => true,
    initialModel: (name, guard) => session.createInitialFromAgent(name, guard),
    edit: (stamp, intent) => session.edit(stamp, intent),
    changed: () => {},
  });
  try {
    assert.equal(await session.open(file), true);
    const drawing = "containers-system-b";
    const before = session.read();
    access.activate(before.session, drawing);
    const peer = access.accept(() => {});
    await access.authorize(peer, "Local agent");
    const inspected = access.call(peer, "archie_inspect", {}) as {
      modelId: string;
      revision: number;
      navigationGeneration: number;
      inspectionId: string;
    };
    await access.request(
      peer,
      "archie_move_element",
      {
        modelId: inspected.modelId,
        revision: inspected.revision,
        navigationGeneration: inspected.navigationGeneration,
        inspectionId: inspected.inspectionId,
        requestId: "move-application-b",
        diagramId: drawing,
        elementId: "application-b",
        x: 720,
        y: 320,
      },
      1,
    );
    const moved = session.read();
    assert.equal(moved.revision, before.revision + 1);
    const layout = moved.model!.diagrams.find(({ id }) => id === drawing)!;
    assert.deepEqual(
      layout.arrowLayouts![0].label,
      { x: 425, y: 180 },
      "moving Application B through MCP carries its manually placed label by the same offset",
    );
    assert.deepEqual(
      moved.model!.diagrams.find(({ id }) => id === "landscape-a"),
      before.model!.diagrams.find(({ id }) => id === "landscape-a"),
    );
    session.undo();
    assert.deepEqual(session.read().model, before.model);
    session.redo();
    assert.deepEqual(session.read().model, moved.model);
  } finally {
    await session.dispose();
    await rm(scratch, { recursive: true, force: true });
  }
});
