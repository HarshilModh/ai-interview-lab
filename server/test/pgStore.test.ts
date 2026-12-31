import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { logEvent } from "../src/attempts.js";
import { HttpError } from "../src/errors.js";
import { DatabaseError, databaseOn, openPool, secretsOf, type Db } from "../src/store/db.js";
import { checkVersion, migrate, migrationsIn } from "../src/store/migrate.js";
import { PgStore } from "../src/store/PgStore.js";
import { contentHash } from "../src/store/Store.js";
import { pglitePool } from "./pglitePool.js";
import { addOwners, OWNERS, record, storeContract } from "./storeContract.js";

// Postgres runs inside the test process (PGlite): no network, no Docker.

storeContract("PgStore", async () => {
  const pg = new PGlite();
  const db = databaseOn(pglitePool(pg));
  await migrate(db);
  await addOwners(db);
  return { store: new PgStore(db, "/nowhere"), again: () => new PgStore(db, "/nowhere"), close: () => pg.close() };
});

describe("PgStore", () => {
  let pg: PGlite, db: Db, store: PgStore;
  beforeAll(async () => {
    pg = new PGlite();
    db = databaseOn(pglitePool(pg));
    await migrate(db);
    await addOwners(db);
    store = new PgStore(db, "/nowhere");
  });
  afterAll(() => pg.close());
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  it("needs an owner that exists, and deletes everything with the account", async () => {
    await expect(store.create(record("noowner", { owner: undefined }))).rejects.toThrow(HttpError);
    await expect(store.create(record("stranger", { owner: "nobody" }))).rejects.toThrow(HttpError);
    await db.query(`insert into "user" ("id", "name", "email", "emailVerified") values ('leaving', 'x', 'x@example.com', true)`);
    await store.create(record("leaving1", { owner: "leaving" }), Buffer.from("files"));
    await store.appendEvent("leaving1", "t", {});
    await store.putSnapshot("leaving1", "x");
    await store.putRun("leaving1", 1, { output: "", result: null });
    await store.putReport("leaving1", {}, "");
    await db.query(`delete from "user" where id = 'leaving'`);
    for (const t of ["rounds", "round_events", "round_contents", "round_start", "round_runs", "round_documents"]) {
      expect(await db.query(`select 1 from ${t} where ${t === "rounds" ? "id" : "round"} = 'leaving1'`), t).toEqual([]);
    }
  });

  it("stores a round and its starting files together, or neither, and replaces both together", async () => {
    await store.create(record("starting"), Buffer.from("one"));
    expect((await store.getStart("starting"))!.toString()).toBe("one");
    await store.update("starting", { status: "finishing" });
    expect((await store.getStart("starting"))!.toString(), "left alone").toBe("one");
    await store.update("starting", { status: "ended" }, Buffer.from("two"));
    expect([(await store.get("starting"))!.status, (await store.getStart("starting"))!.toString()]).toEqual(["ended", "two"]);
    const broken: Db = { ...db, transaction: (work) => db.transaction((query) => work((sql, values) => {
      if (/round_start/.test(sql)) throw new DatabaseError(false);
      return query(sql, values);
    })) };
    const other = new PgStore(broken, "/nowhere");
    await expect(other.create(record("halfway1"), Buffer.from("x"))).rejects.toThrow(DatabaseError);
    expect(await store.get("halfway1")).toBeNull();
    await expect(other.update("starting", { status: "active" }, Buffer.from("three"))).rejects.toThrow(DatabaseError);
    expect([(await store.get("starting"))!.status, (await store.getStart("starting"))!.toString()]).toEqual(["ended", "two"]);
    await expect(store.update("nobody1", {}, Buffer.from("x"))).rejects.toThrow("not found");
  });

  it("counts all use of a round's sandboxes, also when the database is slower with the first report", async () => {
    await store.create(record("usage001"));
    let first = true;
    const slow = new PgStore({ ...db, transaction: async (work) => {
      if (first) await new Promise((r) => setTimeout(r, 30, (first = false)));
      return db.transaction(work);
    } }, "/nowhere");
    const minute = (n: number) => ({ from: n * 60_000, to: (n + 1) * 60_000, vcpu: 2, gib: 1 });
    await Promise.all([0, 1, 2].map((n) => slow.addCloudUse("usage001", "runs", minute(n))));
    expect((await store.get("usage001"))!.cloudUsage!.runs!.seconds).toBe(180);
  });

  it("does not add an entry twice when it was stored and only the answer got lost", async () => {
    await store.create(record("lostanswer"));
    let lose = true;
    const lossy: Db = {
      ...db,
      query: async (sql, values) => {
        const rows = await db.query(sql, values);
        if (lose && /^insert into round_events/.test(sql)) {
          lose = false;
          throw new DatabaseError(true);
        }
        return rows as any;
      },
    };
    const s = new PgStore(lossy, "/nowhere");
    await Promise.all([s.appendEvent("lostanswer", "a", { x: 1 }), s.appendEvent("lostanswer", "b", {})]);
    expect((await s.readEvents("lostanswer")).map((e) => [e.seq, e.type])).toEqual([[1, "a"], [2, "b"]]);
  });

  it("goes on after an entry with a number that is taken by another server", async () => {
    await store.create(record("twoservers"));
    const other = new PgStore(db, "/nowhere");
    await store.appendEvent("twoservers", "a", {});
    await other.appendEvent("twoservers", "b", {});
    await store.appendEvent("twoservers", "c", {});
    expect((await store.readEvents("twoservers")).map((e) => [e.seq, e.type])).toEqual([[1, "a"], [2, "b"], [3, "c"]]);
  });

  it("does not try again what the database refuses", async () => {
    let calls = 0;
    const counting: Db = { ...db, query: (sql, values) => (calls++, db.query(sql, values)) };
    await expect(new PgStore(counting, "/nowhere").appendEvent("unknown1", "a", {})).rejects.toThrow(HttpError);
    expect(calls).toBe(2); // the last number, then the entry
  });
});

const realTimeout = setTimeout;

describe("the database does not answer", () => {
  let pg: PGlite, pool: any, db: Db, store: PgStore, logged: string[];
  let down = false, queries = 0;
  beforeAll(async () => {
    pg = new PGlite();
    const real = pglitePool(pg);
    pool = {
      connect: async () => {
        if (down) throw Object.assign(new Error("connect ECONNREFUSED 203.0.113.7:5432"), { code: "ECONNREFUSED" });
        queries++;
        return real.connect();
      },
    };
    db = databaseOn(pool);
    await migrate(db);
    await addOwners(db);
  });
  afterAll(() => pg.close());
  beforeEach(async () => {
    db = databaseOn(pool); // which has logged nothing yet
    store = new PgStore(db, "/nowhere");
    await store.create(record("away001"));
    logged = [];
    vi.spyOn(console, "error").mockImplementation((...a) => void logged.push(a.join(" ")));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    down = false;
    await db.query("delete from rounds");
  });
  /** Compressing takes real time, also while the clock is a pretend one. */
  const compressed = () => new Promise<void>((r) => realTimeout(r, 30));
  const types = async () => (await store.readEvents("away001")).map((e) => [e.seq, e.type]);

  it("for 5 seconds: every entry is stored, in order, with the time it happened", async () => {
    const start = Date.now();
    await store.appendEvent("away001", "before", {});
    down = true;
    const all = [store.appendEvent("away001", "one", {})];
    await vi.advanceTimersByTimeAsync(2000);
    all.push(store.appendEvent("away001", "two", {}));
    await vi.advanceTimersByTimeAsync(3000);
    down = false;
    all.push(store.appendEvent("away001", "three", {}));
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all(all);
    expect(await types()).toEqual([[1, "before"], [2, "one"], [3, "two"], [4, "three"]]);
    const seconds = (await store.readEvents("away001")).slice(1).map((e) => Math.round((Date.parse(e.ts) - start) / 1000));
    expect(seconds).toEqual([0, 2, 5]);
  });

  it("for 60 seconds: what could not be stored is reported, and later entries follow without a gap", async () => {
    await store.appendEvent("away001", "before", {});
    down = true;
    const results: Record<string, string> = {};
    const add = (type: string) => store.appendEvent("away001", type, {}).then(() => (results[type] = "stored"), () => (results[type] = "failed"));
    for (let i = 0; i < 60; i += 10) {
      void add(`at ${i}`);
      await vi.advanceTimersByTimeAsync(10_000);
    }
    down = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(results).toEqual({ "at 0": "failed", "at 10": "failed", "at 20": "failed", "at 30": "failed", "at 40": "stored", "at 50": "stored" });
    expect(await types()).toEqual([[1, "before"], [2, "at 40"], [3, "at 50"]]);
  });

  it("an action waits 2 seconds for its log entry and goes on; reading the log waits for all of it", async () => {
    down = true;
    let went = false;
    void logEvent(store, "away001", "save", {}).then(() => (went = true));
    await vi.advanceTimersByTimeAsync(1900);
    expect(went).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(went).toBe(true);
    let read: unknown;
    void types().then((t) => (read = t));
    await vi.advanceTimersByTimeAsync(3000);
    expect(read).toBeUndefined();
    down = false;
    await vi.advanceTimersByTimeAsync(2500);
    await vi.waitFor(() => expect(read).toEqual([[1, "save"]]));
  });

  it("a version of a file waits like the log, and is there before the entry that names it", async () => {
    down = true;
    const both = [store.putSnapshot("away001", "text"), store.appendEvent("away001", "file-save", { snapshot: contentHash("text") })];
    await vi.advanceTimersByTimeAsync(20_000);
    down = false;
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all(both);
    const [e] = await store.readEvents("away001");
    expect((await store.getSnapshot("away001", e.data.snapshot as string))!.toString()).toBe("text");
  });

  /** Everything that somebody waits for. */
  const waitedFor: [string, () => Promise<unknown>][] = [
    ["get", () => store.get("away001")], ["update", () => store.update("away001", { status: "ended" })], ["putRun", () => store.putRun("away001", 1, { output: "", result: null })],
    ["getRun", () => store.getRun("away001", 1)], ["lastRun", () => store.lastRun("away001")], ["putReport", () => store.putReport("away001", {}, "")],
    ["getReport", () => store.getReport("away001")], ["unfinished", () => store.unfinished()], ["listFor", () => store.listFor(OWNERS[0])],
    ["readEvents", () => store.readEvents("away001")], ["getSnapshot", () => store.getSnapshot("away001", contentHash("x"))],
  ];
  /** Nobody waits for this one, so it is tried for as long as a log entry. */
  const use = () => store.addCloudUse("away001", "runs", { from: 0, to: 1000, vcpu: 1, gib: 1 });
  it.each([...waitedFor, ["addCloudUse", use] as const])("for 5 seconds: %s waits and works", async (_name, f) => {
    down = true;
    const done = f();
    await compressed();
    await vi.advanceTimersByTimeAsync(5000);
    down = false;
    await vi.advanceTimersByTimeAsync(2000);
    await done;
  });
  it.each(waitedFor)("for 60 seconds: %s fails after a few with a message for people, and nothing is changed", async (_name, f) => {
    const before = await store.get("away001");
    down = true;
    const failed = expect(f()).rejects.toMatchObject({ status: 503, message: "The service cannot be reached right now. Try again in a moment." });
    await compressed();
    await vi.advanceTimersByTimeAsync(7000);
    await failed;
    await vi.advanceTimersByTimeAsync(53_000);
    down = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await store.get("away001")).toEqual(before);
    expect(await store.lastRun("away001")).toBe(0);
    expect(logged.join("\n")).toContain("ECONNREFUSED");
    expect(logged.join("\n")).not.toContain("203.0.113.7");
  });
  it("for 60 seconds: the use of a sandbox is given up after 30, and later work goes on", async () => {
    down = true;
    const failed = expect(use()).rejects.toMatchObject({ status: 503 });
    await vi.advanceTimersByTimeAsync(31_000);
    await failed;
    down = false;
    await store.appendEvent("away001", "a", {});
    expect((await store.get("away001"))!.cloudUsage).toBeUndefined();
  });
  it("a new round fails at once, and does not exist afterwards", async () => {
    down = true;
    await expect(store.create(record("away002"))).rejects.toMatchObject({ status: 503 });
    down = false;
    expect(await store.get("away002")).toBeNull();
  });

  it("asks nothing while nobody does anything", async () => {
    await store.appendEvent("away001", "a", {});
    const before = queries;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(queries).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("what goes wrong is not given away", () => {
  const url = "postgresql://some_owner:s3cret%2Fpass@ep-quiet-lake-123.region.example.invalid/roundsdb?sslmode=require";
  it("keeps address, user, password and name out of the message and the log", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a) => void logged.push(a.join(" ")));
    const bad = (message: string) => databaseOn({ connect: async () => { throw new Error(message); } } as any, secretsOf(url));
    for (const m of [
      'password authentication failed for user "some_owner"', "getaddrinfo ENOTFOUND ep-quiet-lake-123.region.example.invalid",
      "endpoint ep-quiet-lake-123 is disabled", 'database "roundsdb" does not exist', "bad s3cret/pass s3cret%2Fpass", "connect ETIMEDOUT 2001:db8:0:1::7:5432 10.0.0.1:5432",
    ]) {
      const e: any = await bad(m).query("select 1").catch((x) => x);
      expect(e.message).toBe("The service cannot be reached right now. Try again in a moment.");
    }
    // And once with the real library, which finds no such computer.
    const pool = openPool(url);
    await expect(databaseOn(pool, secretsOf(url)).query("select 1")).rejects.toMatchObject({ status: 503, unreachable: true });
    await pool.end();
    const all = logged.join("\n");
    expect(logged.length).toBeGreaterThanOrEqual(6);
    expect(all).not.toMatch(/some_owner|s3cret|quiet-lake|roundsdb|2001:db8|10\.0\.0\.1/);
    expect(all).toMatch(/password authentication failed/);
    vi.restoreAllMocks();
  }, 20_000);
});

describe("the structure of the database", () => {
  let pg: PGlite, db: Db;
  beforeEach(() => {
    pg = new PGlite();
    db = databaseOn(pglitePool(pg));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await pg.close();
  });
  const tables = async () => (await db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public' order by 1")).map((r) => r.t);
  const step = (number: number, sql: string) => ({ number, name: `${String(number).padStart(3, "0")}-x.sql`, sql });

  it("applies every file once; a second run, or two at once, change nothing", async () => {
    const names = migrationsIn().map((m) => m.name);
    expect((await Promise.all([migrate(db), migrate(db)])).flat().sort()).toEqual(names);
    const before = await db.query("select * from schema_version order by number");
    expect(await migrate(db)).toEqual([]);
    expect(await db.query("select * from schema_version order by number")).toEqual(before);
    await checkVersion(db);
  });
  it("a file that fails leaves nothing behind, and the ones before it stay", async () => {
    const steps = [step(1, "create table a (x int)"), step(2, "create table b (x int); insert into b values (1); select 1/0")];
    await expect(migrate(db, steps)).rejects.toThrow();
    expect(await tables()).toEqual(["a", "schema_version"]);
    steps[1] = step(2, "create table b (x int)");
    expect(await migrate(db, steps)).toEqual(["002-x.sql"]);
  });
  it("the start reports a wrong number and changes nothing", async () => {
    const steps = [step(1, "create table a (x int)"), step(2, "create table b (x int)")];
    await expect(checkVersion(db, steps)).rejects.toThrow("is not prepared yet. Run `npm run setup:hosted`");
    expect(await tables()).toEqual([]);
    await migrate(db, steps.slice(0, 1));
    await expect(checkVersion(db, steps)).rejects.toThrow("is at step 1, and this version needs 2. Run `npm run setup:hosted`");
    expect(await tables()).toEqual(["a", "schema_version"]);
    await migrate(db, steps);
  });
  it("an older version starts on a newer structure, and leaves it as it is", async () => {
    const steps = [step(1, "create table a (x int)"), step(2, "create table b (x int)")];
    await migrate(db, steps);
    await checkVersion(db, steps.slice(0, 1));
    expect(await migrate(db, steps.slice(0, 1))).toEqual([]);
    expect(await tables()).toEqual(["a", "b", "schema_version"]);
  });
  it("refuses files whose numbers are not 1, 2, 3 …", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-sql-"));
    for (const f of ["001-a.sql", "003-b.sql"]) fs.writeFileSync(path.join(dir, f), "");
    expect(() => migrationsIn(dir)).toThrow("003-b.sql: expected a file named 002-<name>.sql");
    fs.renameSync(path.join(dir, "003-b.sql"), path.join(dir, "001-b.sql"));
    expect(() => migrationsIn(dir)).toThrow("001-b.sql");
    fs.rmSync(dir, { recursive: true });
  });
});
