import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createSavedStore } from "../lib/saved.js";

/** A store on a fresh file in its own temp folder, removed after the test. */
async function tempStore(t) {
  const dir = await mkdtemp(join(tmpdir(), "saved-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "nested", "saved.json"); // folder does not exist yet
  return { store: createSavedStore(file), file };
}

test("starts empty when there is no file yet", async (t) => {
  const { store } = await tempStore(t);
  assert.deepEqual(await store.list(), []);
});

test("adds jobs in order and keeps one copy of each", async (t) => {
  const { store } = await tempStore(t);
  assert.equal(await store.add("j2"), true);
  assert.equal(await store.add("j1"), true);
  assert.equal(await store.add("j2"), false);
  assert.deepEqual(await store.list(), ["j2", "j1"]);
});

test("removes a job, and says so when it was not saved", async (t) => {
  const { store } = await tempStore(t);
  await store.add("j1");
  await store.add("j2");
  assert.equal(await store.remove("j1"), true);
  assert.equal(await store.remove("j1"), false);
  assert.deepEqual(await store.list(), ["j2"]);
});

test("writes to the file, so a new store sees the same jobs", async (t) => {
  const { store, file } = await tempStore(t);
  await store.add("j3");
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), ["j3"]);
  assert.deepEqual(await createSavedStore(file).list(), ["j3"]);
});

test("saves made at the same moment are all kept", async (t) => {
  const { store } = await tempStore(t);
  await Promise.all(["j1", "j2", "j3", "j1"].map((id) => store.add(id)));
  assert.deepEqual((await store.list()).sort(), ["j1", "j2", "j3"]);
});

test("a broken file is reported, not silently emptied", async (t) => {
  const { file } = await tempStore(t);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, "{ not json");
  await assert.rejects(createSavedStore(file).list(), SyntaxError);
});
