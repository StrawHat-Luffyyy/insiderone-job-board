// The saved-jobs API, called over HTTP against a real server on a free port.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.js";

/** Start a server with its own saved file. Returns a helper to call it. */
async function startServer(t, savedFile) {
  if (!savedFile) {
    const dir = await mkdtemp(join(tmpdir(), "saved-api-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    savedFile = join(dir, "saved.json");
  }
  const server = createApp({ savedFile });
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://localhost:${server.address().port}`;

  async function call(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  return { call, savedFile };
}

const savedIds = async (call) => (await call("GET", "/api/saved")).body.map((j) => j.id);

test("GET /api/saved is empty at first", async (t) => {
  const { call } = await startServer(t);
  assert.deepEqual(await call("GET", "/api/saved"), { status: 200, body: [] });
});

test("POST saves a job and GET lists it with its details", async (t) => {
  const { call } = await startServer(t);
  const res = await call("POST", "/api/saved", { jobId: "j2" });
  assert.equal(res.status, 201);
  assert.equal(res.body.company, "Kite Learning");

  const list = await call("GET", "/api/saved");
  assert.equal(list.status, 200);
  assert.deepEqual(list.body, [
    { id: "j2", title: "Frontend Developer Intern", company: "Kite Learning", location: "Pune", stipend: 15000 },
  ]);
});

test("saving the same job twice keeps one copy", async (t) => {
  const { call } = await startServer(t);
  assert.equal((await call("POST", "/api/saved", { jobId: "j1" })).status, 201);
  assert.equal((await call("POST", "/api/saved", { jobId: "j1" })).status, 200);
  assert.deepEqual(await savedIds(call), ["j1"]);
});

test("an unknown job id gets a 404 with a clear message", async (t) => {
  const { call } = await startServer(t);
  const res = await call("POST", "/api/saved", { jobId: "j999" });
  assert.equal(res.status, 404);
  assert.match(res.body.error, /j999/);
  assert.deepEqual(await savedIds(call), []);
});

test("bad request bodies get a 400, not a crash", async (t) => {
  const { call } = await startServer(t);
  for (const body of [{}, { jobId: "" }, { jobId: 5 }, "not json", "null"]) {
    const res = await call("POST", "/api/saved", body);
    assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
    assert.ok(res.body.error);
  }
  // The server still works afterwards.
  assert.equal((await call("POST", "/api/saved", { jobId: "j1" })).status, 201);
});

test("DELETE removes a saved job", async (t) => {
  const { call } = await startServer(t);
  await call("POST", "/api/saved", { jobId: "j1" });
  await call("POST", "/api/saved", { jobId: "j3" });
  assert.deepEqual(await call("DELETE", "/api/saved/j1"), { status: 204, body: null });
  assert.deepEqual(await savedIds(call), ["j3"]);
});

test("DELETE of a job that is not saved gets a 404", async (t) => {
  const { call } = await startServer(t);
  const res = await call("DELETE", "/api/saved/j1");
  assert.equal(res.status, 404);
  assert.match(res.body.error, /not in your saved jobs/);
  assert.equal((await call("DELETE", "/api/saved/%E0")).status, 400); // malformed URL escape
});

test("saved jobs survive a server restart", async (t) => {
  const first = await startServer(t);
  await first.call("POST", "/api/saved", { jobId: "j4" });
  const second = await startServer(t, first.savedFile);
  assert.deepEqual(await savedIds(second.call), ["j4"]);
});

test("wrong methods get a 405", async (t) => {
  const { call } = await startServer(t);
  assert.equal((await call("PUT", "/api/saved")).status, 405);
  assert.equal((await call("GET", "/api/saved/j1")).status, 405);
});
