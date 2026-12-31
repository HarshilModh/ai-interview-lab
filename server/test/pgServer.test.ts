import fs from "node:fs";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { requireAttempt, type Deps } from "../src/attempts.js";
import { config } from "../src/config.js";
import { regenerateReport } from "../src/finish.js";
import { databaseOn, type Db } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { FsStore } from "../src/store/FsStore.js";
import { PgStore } from "../src/store/PgStore.js";
import { noAssistant, stubSandbox } from "./helpers.js";
import { pglitePool } from "./pglitePool.js";
import { addOwners, OWNERS } from "./storeContract.js";

// The server with rounds in Postgres (PGlite) and a stand-in for the sandbox.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-pg-")));
const savedDir = config.challengesDir;
let pg: PGlite, db: Db, pool: ReturnType<typeof pglitePool>;
let logged: string[] = [];
const servers: http.Server[] = [];

/** What a test does to its own server. */
class Weather {
  /** The database does not answer. */
  down = false;
  duringRun = () => {};
  writesReport = true;
}
const sandboxIn = (w: Weather) => ({
  ...stubSandbox(),
  available: async () => ({ engine: true, image: "current" as const, todo: null }),
  runOnce: async (spec: { outDir: string }) => {
    w.duringRun();
    if (w.writesReport) fs.writeFileSync(path.join(spec.outDir, "junit.xml"), `<testsuites><testsuite name="pytest" tests="1"><testcase classname="tests.test_base" name="test_one_word" time="0"/></testsuite></testsuites>`);
    return { exitCode: 0, timedOut: false, output: "" };
  },
});

async function serve(store: Deps["store"], w = new Weather()) {
  const server = createApp({ sandbox: sandboxIn(w), store, assistant: noAssistant() }).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  };
  const start = async (): Promise<string> => {
    const r = await call("POST", "/attempts", { challengeId: "word-tools", assistant: { enabled: false } });
    expect(r.status, r.text).toBe(201);
    return JSON.parse(r.text).id;
  };
  return { call, start };
}

beforeAll(async () => {
  config.challengesDir = path.join(import.meta.dirname, "fixtures/staged");
  pg = new PGlite();
  pool = pglitePool(pg);
  db = databaseOn(pool);
  await migrate(db);
  await addOwners(db);
});
beforeAll(() => void vi.spyOn(console, "error").mockImplementation((...a) => void logged.push(a.join(" "))));
afterAll(async () => {
  vi.restoreAllMocks();
  config.challengesDir = savedDir;
  for (const s of servers) s.close();
  await pg.close();
  fs.rmSync(root, { recursive: true, force: true });
});
/** These tests are not about signing in (gate.test.ts is), so rounds get their owner here. */
class OwnedStore extends PgStore {
  create = (rec: Parameters<PgStore["create"]>[0]) => PgStore.prototype.create.call(this, { ...rec, owner: OWNERS[0] });
}
const pgServer = async () => {
  const w = new Weather();
  const own = databaseOn({ connect: async () => { if (w.down) throw new Error("connect ECONNREFUSED 203.0.113.7:5432"); return pool.connect(); } } as any);
  const store = new OwnedStore(own, path.join(root, "pg"));
  return { w, store, ...(await serve(store, w)) };
};

describe.concurrent("the database is away for 3 seconds", () => {
  it("a save succeeds, and its entry and version are stored in the right order", async () => {
    const { w, call, start, store } = await pgServer();
    const id = await start();
    // It goes away after the file was written, when only the version and the entry are missing.
    const put = store.putSnapshot;
    store.putSnapshot = (...a) => ((w.down = true), put.apply(store, a));
    setTimeout(() => (w.down = false), 3000);
    const saved = await call("PUT", `/attempts/${id}/file?path=words/text.py`, { content: "# mine\n" });
    expect(saved.status, saved.text).toBe(200);
    expect(w.down, "it did not wait for the database").toBe(true);
    store.putSnapshot = put;
    const next = await call("PUT", `/attempts/${id}/file?path=words/text.py`, { content: "# mine too\n" });
    expect(next.status, next.text).toBe(200);
    const saves = (await store.readEvents(id)).filter((e) => e.type === "file-save");
    const texts = await Promise.all(saves.map(async (e) => (await store.getSnapshot(id, e.data.snapshot as string))!.toString()));
    expect(texts).toEqual(["# mine\n", "# mine too\n"]);
  }, 20_000);
});

describe.concurrent("the database stays away", () => {
  it.each(["before the run", "during the run"])("%s: a test run says so, without an address, and is not counted", async (when) => {
    const { w, call, start, store } = await pgServer();
    const id = await start();
    if (when === "before the run") w.down = true;
    else w.duringRun = () => (w.down = true);
    const r = await call("POST", `/attempts/${id}/test-runs`);
    expect(r.text).toContain("The service cannot be reached right now. Try again in a moment.");
    expect(r.text).not.toMatch(/event: result|ECONNREFUSED|203\.0/);
    if (when === "before the run") expect(r.status).toBe(503);
    expect(logged.join(" ")).toContain("ECONNREFUSED");
    expect(logged.join(" ")).not.toContain("203.0");
    w.down = false;
    w.duringRun = () => {};
    expect((await store.get(id))!.lastScore).toBeNull();
    const again = await call("POST", `/attempts/${id}/test-runs`);
    expect(again.text).toContain("event: result");
    expect((await store.readEvents(id)).filter((e) => e.type === "test-run").map((e) => e.data.run)).toEqual([1]);
  }, 30_000);
});

it("a run with changed files is not held up for each of them while the database is away", async () => {
  const { w, call, start, store } = await pgServer();
  const id = await start();
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(store.attemptDir(id), "workspace", `extra_${i}.py`), `# ${i}\n`);
  w.duringRun = () => (w.down = true);
  w.writesReport = false; // such a run asks the database for nothing before it lists the files
  const from = Date.now();
  const r = await call("POST", `/attempts/${id}/test-runs`);
  expect(r.text).toContain("The service cannot be reached right now.");
  expect(Date.now() - from).toBeLessThan(10_000);

  // Back again: the next run has every file, and each version can be read.
  w.down = false;
  w.writesReport = true;
  w.duringRun = () => {};
  await call("POST", `/attempts/${id}/test-runs`);
  const files = (await store.readEvents(id)).filter((e) => e.type === "test-run").at(-1)!.data.changedFiles as { path: string; hash: string }[];
  expect(files.map((f) => f.path)).toEqual([0, 1, 2, 3, 4].map((i) => `extra_${i}.py`));
  expect(await Promise.all(files.map(async (f) => (await store.getSnapshot(id, f.hash))?.toString()))).toEqual([0, 1, 2, 3, 4].map((i) => `# ${i}\n`));
}, 60_000);

it("a run never takes the results that a run cut short has left under the same number", async () => {
  const { w, call, start, store } = await pgServer();
  const id = await start();
  const out = path.join(store.attemptDir(id), "meta", "runs", "1", "out");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "junit.xml"), `<testsuites><testsuite name="pytest" tests="1"><testcase classname="tests.test_base" name="test_one_word" time="0"/></testsuite></testsuites>`);
  w.writesReport = false;
  const r = await call("POST", `/attempts/${id}/test-runs`);
  expect(r.text).toContain('"status":"errored"');
});

it("the same log and files give the same report as with files on this computer", async () => {
  const local = new FsStore(path.join(root, "fs"));
  const { call, start } = await serve(local);
  const id = await start();
  await call("PUT", `/attempts/${id}/file?path=words/text.py`, { content: "# mine\n" });
  await call("POST", `/attempts/${id}/test-runs`);
  await call("POST", `/attempts/${id}/finish`);
  await call("POST", `/attempts/${id}/explanations`, { skip: true });

  const hosted = new OwnedStore(db, path.join(root, "pg"));
  await hosted.create((await local.get(id))!);
  fs.cpSync(local.attemptDir(id), hosted.attemptDir(id), { recursive: true, verbatimSymlinks: true });
  fs.rmSync(path.join(hosted.attemptDir(id), "meta"), { recursive: true }); // all of this comes from the database
  for (const e of await local.readEvents(id)) {
    if (typeof e.data.snapshot === "string") await hosted.putSnapshot(id, (await local.getSnapshot(id, e.data.snapshot))!);
    await db.query("insert into round_events (round, seq, ts, type, data) values ($1, $2, $3, $4, $5::json)", [id, e.seq, e.ts, e.type, JSON.stringify(e.data)]);
  }

  const [a, b] = await Promise.all([local, hosted].map(async (store) => {
    const deps: Deps = { sandbox: sandboxIn(new Weather()), store, assistant: noAssistant() };
    const { rec, challenge } = await requireAttempt(deps, id);
    return regenerateReport(deps, rec, challenge);
  }));
  expect({ ...b, generatedAt: "" }).toEqual({ ...a, generatedAt: "" });
  expect({ ...(await hosted.getReport(id)) as object, generatedAt: "" }).toEqual({ ...(await local.getReport(id)) as object, generatedAt: "" });
});
