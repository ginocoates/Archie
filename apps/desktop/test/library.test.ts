import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createLibraryStore } from "../src/library";

// The dedupe key mirrors publish's platform-conditional canonicalisation
// (files.ts:157): raw paths on Linux, NFC-lowercased elsewhere.
const caseInsensitive = process.platform !== "linux";
const dedupeKey = (path: string) =>
  process.platform === "linux" ? path : path.normalize("NFC").toLowerCase();

async function setup() {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "archie-library-")));
  return { folder, file: join(folder, "library.json") };
}
const disk = (file: string) => readFile(file, "utf8").then((text) => JSON.parse(text));

test("remember upserts by path, keeping the newest name and savedAt", async () => {
  const { file } = await setup();
  const store = createLibraryStore(file);
  const first = await store.remember("/tmp/a.yaml", "First");
  assert.equal(first.length, 1);
  assert.equal(first[0].name, "First");
  assert.ok(Date.parse(first[0].savedAt));
  const second = await store.remember("/tmp/a.yaml", "Second");
  assert.equal(second.length, 1);
  assert.equal(second[0].name, "Second");
  const onDisk = (await disk(file)) as { name: string }[];
  assert.deepEqual(
    onDisk.map((e) => e.name),
    ["Second"],
  );
});

test("list returns entries newest-first", async () => {
  const { file } = await setup();
  await writeFile(
    file,
    JSON.stringify([
      { path: "/old.yaml", name: "Old", savedAt: "2020-01-01T00:00:00.000Z" },
      { path: "/new.yaml", name: "New", savedAt: "2024-01-01T00:00:00.000Z" },
      { path: "/mid.yaml", name: "Mid", savedAt: "2022-01-01T00:00:00.000Z" },
    ]),
  );
  const list = await createLibraryStore(file).list();
  assert.deepEqual(
    list.map((e) => e.name),
    ["New", "Mid", "Old"],
  );
});

test("forget removes only its entry and leaves the rest of the file intact", async () => {
  const { file } = await setup();
  const store = createLibraryStore(file);
  await store.remember("/keep.yaml", "Keep");
  await store.remember("/gone.yaml", "Gone");
  const after = await store.forget("/gone.yaml");
  assert.deepEqual(after.map((e) => e.name).sort(), ["Keep"]);
  const onDisk = (await disk(file)) as { name: string }[];
  assert.deepEqual(
    onDisk.map((e) => e.name),
    ["Keep"],
  );
});

test("forget of an unknown path returns the unchanged list", async () => {
  const { file } = await setup();
  const store = createLibraryStore(file);
  await store.remember("/keep.yaml", "Keep");
  const before = await store.list();
  const after = await store.forget("/nope.yaml");
  assert.deepEqual(after, before);
  const onDisk = (await disk(file)) as { name: string }[];
  assert.deepEqual(
    onDisk.map((e) => e.name),
    ["Keep"],
  );
});

test("a non-array store file yields an empty list and the next remember repairs it", async () => {
  const { file } = await setup();
  await writeFile(file, JSON.stringify({ not: "an-array" }));
  const store = createLibraryStore(file);
  assert.deepEqual(await store.list(), []);
  const after = await store.remember("/a.yaml", "A");
  assert.equal(after.length, 1);
  const onDisk = await disk(file);
  assert.ok(Array.isArray(onDisk));
});

test("a missing store file yields an empty list", async () => {
  const { file } = await setup();
  assert.deepEqual(await createLibraryStore(file).list(), []);
});

test("concurrent remember and forget serialise with both effects present", async () => {
  const { file } = await setup();
  const store = createLibraryStore(file);
  await store.remember("/keep.yaml", "Keep");
  await store.remember("/gone.yaml", "Gone");
  const forgetting = store.forget("/gone.yaml");
  const remembering = store.remember("/added.yaml", "Added");
  await Promise.all([forgetting, remembering]);
  const list = await store.list();
  assert.deepEqual(list.map((e) => e.name).sort(), ["Added", "Keep"]);
  const onDisk = (await disk(file)) as { name: string }[];
  assert.deepEqual(onDisk.map((e) => e.name).sort(), ["Added", "Keep"]);
});

test("paths differing only by case dedupe on case-insensitive platforms", async (t) => {
  if (!caseInsensitive) {
    t.skip("Case-sensitive platform keeps distinct paths");
    return;
  }
  const { file } = await setup();
  const store = createLibraryStore(file);
  await store.remember("/Dir/Model.yaml", "Old name");
  const after = await store.remember("/dir/model.yaml", "New name");
  assert.equal(after.length, 1);
  assert.equal(after[0].name, "New name");
  assert.equal(dedupeKey(after[0].path), dedupeKey("/dir/model.yaml"));
});

test("distinct paths stay distinct even when case-insensitive", async () => {
  const { file } = await setup();
  const store = createLibraryStore(file);
  await store.remember("/one.yaml", "One");
  await store.remember("/two.yaml", "Two");
  const list = await store.list();
  assert.equal(list.length, 2);
});
