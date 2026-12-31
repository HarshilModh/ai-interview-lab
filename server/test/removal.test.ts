import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { patience } from "../src/removal.js";
import type { Sandbox } from "../src/sandbox/Sandbox.js";
import { fakeAssistant, stubSandbox } from "./helpers.js";
import { hostedApp, OneRun, reading } from "./hostedApp.js";
import type { Browser } from "./people.js";

/** Deleting one round, and deleting an account. */

// Each test starts a database, a server and sign-ins, which takes long while other tests run.
vi.setConfig({ testTimeout: 30_000 });

type App = Awaited<ReturnType<typeof hostedApp>>;
let app: App;
let logged: string[];
const waits = patience.stepMs;
const stopped: string[] = [];
const begin = async (box: Partial<Sandbox> = {}, env = {}, more = {}) => {
  app = await hostedApp({ sandbox: { ...stubSandbox(), stop: async (id) => void stopped.push(id), ...box }, ...more }, env);
  return app;
};
beforeEach(() => {
  logged = [];
  stopped.length = 0;
  vi.spyOn(console, "error").mockImplementation((...a) => void logged.push(a.join(" ")));
});
afterEach(async () => {
  patience.stepMs = waits;
  await app?.close();
  app = undefined as any;
  vi.restoreAllMocks();
});

const away = () => Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
const answer = async (r: Response | Promise<Response>) => { const x = await r; return { status: x.status, text: await x.text() }; };
const deleteRound = (b: Browser, id: string) => answer(b.go(`/api/attempts/${id}/record`, undefined, {}, "DELETE"));
const deleteAccount = (b: Browser) => answer(b.go("/api/account", undefined, {}, "DELETE"));
const abandon = async (b: Browser, id: string) => expect((await b.go(`/api/attempts/${id}`, undefined, {}, "DELETE")).status).toBe(200);
const save = (b: Browser, id: string) => answer(b.go(`/api/attempts/${id}/file?path=words/text.py`, { content: "# mine\n", baseVersion: null, force: true }, {}, "PUT"));
const list = async (b: Browser) => ((await (await b.go("/api/attempts")).json()) as { rounds: { id: string }[] }).rounds.map((r) => r.id);
const left = async (b: Browser) => ((await (await b.go("/api/limits")).json()) as { roundsLeft: number }).roundsLeft;
const me = async (b: Browser) => ((await (await b.go("/api/me")).json()) as { user: unknown }).user;
/** Everything in the database, by table. */
const everything = async () => {
  const tables = await app.db.query<{ name: string }>("select table_name as name from information_schema.tables where table_schema = 'public' order by 1");
  return Object.fromEntries(await Promise.all(tables.map(async ({ name }) => [name, await app.db.query(`select * from "${name}"`)] as const)));
};
const folder = (id: string) => app.deps.store.attemptDir(id);
const NONE = { status: 404, text: JSON.stringify({ error: "attempt not found" }) };
const DONE = { status: 200, text: JSON.stringify({ deleted: true }) };

describe("deleting a round", () => {
  it("leaves no row, file or sandbox, and the round still counts for its day", async () => {
    await begin({}, { LIMIT_ROUNDS_PER_DAY: "3" });
    const b = await app.signedIn();
    const [id, other] = [await app.round(b), await app.round(b)];
    for (const r of [id, other]) {
      expect((await save(b, r)).status).toBe(200);
      await abandon(b, r);
      expect((await b.go(`/api/attempts/${r}/report`)).status).toBe(200);
    }
    expect(stopped).toEqual([id, other]);
    expect(JSON.stringify(await everything())).toContain(id);
    expect(fs.existsSync(folder(id))).toBe(true);

    expect(await deleteRound(b, id)).toEqual(DONE);
    expect(JSON.stringify(await everything())).not.toContain(id);
    expect(fs.existsSync(folder(id))).toBe(false);
    for (const p of ["", "/report", "/replay", "/narrative", "/file?path=words/text.py"]) expect(await answer(b.go(`/api/attempts/${id}${p}`))).toEqual(NONE);
    expect(await deleteRound(b, id)).toEqual(NONE);
    expect(await list(b)).toEqual([other]);
    expect((await b.go(`/api/attempts/${other}/report`)).status).toBe(200);
    expect(await left(b)).toBe(1);
    expect(logged).toEqual([]);
  });

  it("is refused while the round is open, and changes nothing", async () => {
    await begin();
    const b = await app.signedIn();
    const id = await app.round(b);
    const refused = { status: 409, text: JSON.stringify({ error: "This round is still open. End it first, then delete it." }) };
    expect(await deleteRound(b, id)).toEqual(refused);
    expect((await save(b, id)).status, "the round goes on").toBe(200);
    await app.deps.store.update(id, { status: "finishing" });
    expect(await deleteRound(b, id)).toEqual(refused);
    expect(stopped).toEqual([]);
  });

  it("is possible for an open round whose challenge is no longer installed, because nothing else is", async () => {
    await begin();
    const b = await app.signedIn();
    const id = await app.round(b);
    await app.db.query(`update rounds set record = record || '{"challengeId":"not-here"}' where id = $1`, [id]);
    expect(await deleteRound(b, id)).toEqual(DONE);
    expect(stopped).toEqual([id]);
    expect(await list(b)).toEqual([]);
  });

  it("answers about somebody else's round as about none, and leaves it", async () => {
    await begin();
    const [one, two] = [await app.signedIn(1), await app.signedIn(2)];
    const id = await app.round(one);
    await abandon(one, id);
    const before = await everything();
    expect(await deleteRound(two, id)).toEqual(NONE);
    expect(await deleteRound(two, "nosuchround")).toEqual(NONE);
    expect(await everything()).toEqual(before);
  });

  it("can be tried again when the database does not answer", async () => {
    await begin();
    const b = await app.signedIn();
    const id = await app.round(b);
    await abandon(b, id);
    await list(b); // the browser has its copy of the sign-in now
    app.database.away = away();
    expect((await deleteRound(b, id)).status).toBe(503);
    app.database.away = null;
    expect(await list(b)).toEqual([id]);
    expect(app.deps.store.isShut(id)).toBe(false);
    expect(await deleteRound(b, id)).toEqual(DONE);
  });

  it("stores nothing that comes later, and does not report it as an error", async () => {
    await begin();
    const b = await app.signedIn();
    const id = await app.round(b);
    await abandon(b, id);
    const { store } = app.deps;
    const waiting = store.appendEvent(id, "before", {});
    await deleteRound(b, id);
    await waiting.catch(() => {});
    const late = [store.appendEvent(id, "x", {}), store.putSnapshot(id, "x"), store.putReport(id, {}, ""), store.putNarrative(id, {}, ""), store.update(id, {}), store.putRun(id, 1, { output: "", result: null })];
    for (const l of late) await expect(l).rejects.toThrow("attempt not found");
    expect(JSON.stringify(await everything())).not.toContain(id);
    expect(logged).toEqual([]);
  });
});

describe("deleting an account", () => {
  it("during a round with a test run and a terminal: all of it stops, nothing of the person is left, and the day's rounds stay used", async () => {
    const run = new OneRun();
    await begin({ runOnce: run.runOnce }, { LIMIT_ROUNDS_PER_DAY: "2", LIMIT_OPEN_ROUNDS: "1" });
    const [b, second, stranger] = [await app.signedIn(1), await app.signedIn(1), await app.signedIn(2)];
    const [ended, theirs] = [await app.round(b), await app.round(stranger)];
    await save(b, ended);
    await abandon(b, ended);
    const id = await app.round(b);
    await save(b, id);
    await app.db.query(`insert into ai_keys (owner, provider, sealed) select id, 'gemini', '\\x00' from "user"`);
    const terminal = await app.terminal(b, id);
    await vi.waitFor(() => expect(app.terminals.count(id)).toBe(1));
    expect(await me(second)).toMatchObject({ email: "1@example.com" });
    const page = reading(await (async () => { const r = b.go(`/api/attempts/${id}/test-runs`, {}); await run.begun; run.print("begun\n"); return r; })());
    await page.until("begun");
    const [{ id: person }] = await app.db.query<{ id: string }>(`select id from "user" where email = '1@example.com'`);

    expect(await deleteAccount(b)).toEqual(DONE);
    expect(await page.until()).toContain(`event: error\ndata: ${JSON.stringify({ message: "This round was deleted." })}`);
    await terminal.closed;
    expect(terminal.seen.messages.at(-1)!.message).toContain("deleted");
    expect(stopped).toContain(id);
    // Also in a browser that still has its own copy of the sign-in.
    for (const other of [b, second]) {
      expect(await me(other)).toBeNull();
      expect((await other.go("/api/attempts")).status).toBe(401);
    }
    run.fail(new Error("too late"));
    await app.deps.flush!();
    await new Promise((r) => setTimeout(r, 100));

    const all = await everything();
    const text = JSON.stringify(all);
    for (const gone of [person, id, ended, "1@example.com"]) expect(text, gone).not.toContain(gone);
    expect([all.user.length, all.account.length, all.ai_keys.length, all.rounds.length], "only the other person's").toEqual([1, 1, 1, 1]);
    for (const r of [id, ended]) expect(fs.existsSync(folder(r))).toBe(false);
    expect((await stranger.go(`/api/attempts/${theirs}`)).status).toBe(200);
    expect(logged).toEqual([]);

    // The same person comes back.
    const again = await app.signedIn(1);
    expect(await list(again)).toEqual([]);
    expect(await left(again)).toBe(0);
    const start = await answer(again.go("/api/attempts", { challengeId: "word-tools", assistant: { enabled: false } }));
    expect([start.status, JSON.parse(start.text).limit]).toEqual([429, "rounds"]);
    expect(await app.db.query(`select id from "user" where id = $1`, [person])).toEqual([]);
  });

  it("ends a reply that is being written, and keeps nothing of it", async () => {
    const assistant = fakeAssistant({ id: "gemini", script: [{ text: ["one ", "two ", "three"], delayMs: 400 }] as any });
    await begin({}, {}, { assistant });
    const b = await app.signedIn();
    const id = await app.round(b, { enabled: true });
    const page = reading(await b.go(`/api/attempts/${id}/assistant/turns`, { text: "What does this do?" }));
    await page.until("one");
    expect(await deleteAccount(b)).toEqual(DONE);
    expect(await page.until()).not.toContain("three");
    expect((await everything()).round_events).toEqual([]);
  });

  it("does not wait for a sandbox service that does not answer", async () => {
    patience.stepMs = 200;
    await begin({ stop: () => new Promise(() => {}) });
    const b = await app.signedIn();
    const id = await app.round(b);
    const from = Date.now();
    expect(await deleteAccount(b)).toEqual(DONE);
    expect(Date.now() - from).toBeLessThan(3000);
    expect((await everything()).user).toEqual([]);
    expect(fs.existsSync(folder(id))).toBe(false);
  });

  it("a round that is being started at that moment does not begin", async () => {
    let go!: () => void;
    let starting!: (id: string) => void;
    const begun = new Promise<string>((r) => { starting = r; });
    await begin({ start: (spec) => new Promise((r) => { go = r; starting(spec.attemptId); }) });
    const b = await app.signedIn();
    const started = answer(b.go("/api/attempts", { challengeId: "word-tools", assistant: { enabled: false } }));
    const id = await begun;
    expect(await deleteAccount(b)).toEqual(DONE);
    stopped.length = 0;
    go();
    expect(await started).toEqual(NONE);
    expect(stopped, "the sandbox that came too late").toEqual([id]);
    expect(fs.existsSync(folder(id))).toBe(false);
    expect((await everything()).rounds).toEqual([]);
  });

  it("changes nothing when the database does not answer: signed in as before, and the round goes on", async () => {
    await begin();
    const b = await app.signedIn();
    const id = await app.round(b);
    await me(b);
    app.database.away = away();
    expect((await deleteAccount(b)).status).toBe(503);
    app.database.away = null;
    expect(await me(b)).toMatchObject({ email: "1@example.com" });
    expect((await save(b, id)).status).toBe(200);
    expect(await deleteAccount(b)).toEqual(DONE);
  });

  it("takes more rounds than one page of the list", async () => {
    await begin();
    const b = await app.signedIn();
    const id = await app.round(b);
    await abandon(b, id);
    await app.db.query(
      `insert into rounds (id, record) select 'copy' || n || 'x', record || jsonb_build_object('id', 'copy' || n || 'x') from rounds, generate_series(10, 80) n where rounds.id = $1`, [id],
    );
    const old = folder("copy77x");
    fs.mkdirSync(path.join(old, "workspace"), { recursive: true });
    expect(await deleteAccount(b)).toEqual(DONE);
    expect((await everything()).rounds).toEqual([]);
    expect(fs.existsSync(old)).toBe(false);
  });
});

it("local mode has neither", async () => {
  const { createApp } = await import("../src/app.js");
  const { noAssistant } = await import("./helpers.js");
  const routes = (createApp({ sandbox: stubSandbox(), store: {} as any, assistant: noAssistant() })._router.stack as any[]).map((l) => l.route?.path);
  expect(routes).toContain("/api/attempts/:id");
  expect(routes).not.toContain("/api/attempts/:id/record");
  expect(routes).not.toContain("/api/account");
});
