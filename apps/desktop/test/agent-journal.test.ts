import test from "node:test";
import assert from "node:assert/strict";
import { MutationJournal, mutationInput } from "../src/agent/journal";

test("the live journal never evicts rejected requests when capacity is reached", async () => {
  const journal = new MutationJournal<number>(2);
  const rejected = journal.reserve("refused", "hash", async () => {
    throw Error("Earlier conflict");
  });
  await assert.rejects(rejected.result, /earlier conflict/i);
  assert.equal(await journal.reserve("accepted", "second", async () => 7).result, 7);
  assert.throws(() => journal.reserve("next", "new", async () => 12), /editing limit/i);
  const duplicate = journal.reserve("refused", "hash", async () => 2);
  assert.equal(duplicate.replay, true);
  await assert.rejects(duplicate.result, /earlier conflict/i);
  assert.throws(
    () => journal.reserve("accepted", "changed", async () => 14),
    /different mutation/i,
  );
});

test("explicit application ids and RPC fallback ids use distinct typed namespaces", () => {
  const explicit = mutationInput(
    "archie_add_person",
    { name: "Actor", requestId: "1", inspectionId: "proof" },
    1,
  );
  const fallback = mutationInput("archie_add_person", { name: "Actor", inspectionId: "proof" }, 1);
  const string = mutationInput("archie_add_person", { name: "Actor", inspectionId: "proof" }, "1");
  assert.notEqual(explicit.key, fallback.key);
  assert.notEqual(fallback.key, string.key);
  assert.equal(explicit.digest, fallback.digest);
  assert.notEqual(
    explicit.digest,
    mutationInput("archie_add_person", { name: "Actor", inspectionId: "different" }, 1).digest,
  );
});
