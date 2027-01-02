import fs from "node:fs";
import { get } from "node:http";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { clock } from "../src/clock.js";
import { config, readHostedSettings, secretFor } from "../src/config.js";
import { createServices } from "../src/services.js";
import { databaseOn, type Db } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { attachTerminals } from "../src/terminal.js";
import { noAssistant, stubSandbox } from "./helpers.js";
import { NO_LIMITS } from "./hostedApp.js";
import { Browser, standIn, TOKEN, URL_, type AtGitHub } from "./people.js";
import { pglitePool } from "./pglitePool.js";

// The server as hosted mode puts it together, with Postgres in the test process and stand-ins for
// GitHub and the sandbox.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-gate-")));
const saved = { challengesDir: config.challengesDir, hostedAttemptsDir: config.hostedAttemptsDir };
const env = {
  DATABASE_URL: "postgresql://a-user:a-password@db.example.com/a-name", GITHUB_CLIENT_ID: "github-id",
  GITHUB_CLIENT_SECRET: "github-secret", REHEARSE_SECRET: "s".repeat(43),
};
const ONE: AtGitHub = { id: 1, email: "one@example.com", verified: true, name: "Person One" };
const TWO: AtGitHub = { id: 2, email: "two@example.com", verified: true, name: "Person Two" };
const who = { github: ONE };

let pg: PGlite, db: Db, app: ReturnType<typeof createApp>, server: http.Server, deps: Deps, port: number;
let logged: string[] = [];
let statements = 0;
/** What the database does instead of answering. */
let away: Error | null = null;
const box = { started: [] as string[], stopped: [] as string[], print: (_: string) => {}, shells: 0 };

beforeAll(async () => {
  config.challengesDir = path.join(import.meta.dirname, "fixtures/staged");
  config.hostedAttemptsDir = root;
  for (const level of ["error", "warn"] as const) vi.spyOn(console, level).mockImplementation((...a) => void logged.push(a.join(" ")));
  standIn(who);
  pg = new PGlite();
  const pool = pglitePool(pg);
  db = databaseOn(pool);
  await migrate(db);
  const counted = {
    connect: async () => {
      if (away) throw away;
      const client = await pool.connect();
      return { release: client.release, query: (...a: [any, any]) => (statements++, client.query(...a)) };
    },
  } as any;
  deps = {
    ...(await createServices("hosted", { ...env, SIGN_UPS: "open", ...NO_LIMITS }, { pool: counted })),
    assistant: noAssistant(),
    requests: undefined,
    sandbox: {
      ...stubSandbox(),
      start: async (spec) => void box.started.push(spec.attemptId),
      stop: async (id) => void box.stopped.push(id),
      runOnce: async (spec) => {
        fs.writeFileSync(path.join(spec.outDir, "junit.xml"), `<testsuites><testsuite name="pytest" tests="1"><testcase classname="tests.test_base" name="test_one_word" time="0"/></testsuite></testsuites>`);
        return { exitCode: 0, timedOut: false, output: "it ran" };
      },
      openShell: async () => ({ onData: (l) => { box.shells++; box.print = (t) => l(Buffer.from(t)); }, onExit: () => {}, write: () => {}, resize: () => {}, kill: () => {} }),
    },
  };
  app = createApp(deps);
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  port = (server.address() as AddressInfo).port;
  const terminals = attachTerminals(server, deps);
  deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
  deps.onSignOut = (s) => terminals.closeSignIn(s);
});
beforeEach(() => { logged = []; });
afterEach(() => { away = null; clock.now = () => Date.now(); });
afterAll(async () => {
  Object.assign(config, saved);
  server.closeAllConnections();
  server.close();
  await pg.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const browser = () => new Browser((p, init) => fetch(`http://127.0.0.1:${port}${p}`, init));
const signedIn = async (as: AtGitHub) => {
  const b = browser();
  who.github = as;
  expect((await b.signIn("github")).location).toBe("/app/#/attempt/abc123");
  return b;
};
const text = async (r: Response | Promise<Response>) => { const x = await r; return { status: x.status, text: await x.text() }; };
const start = async (b: Browser): Promise<string> => {
  const r = await text(b.go("/api/attempts", { challengeId: "word-tools", assistant: { enabled: false } }));
  expect(r.status, r.text).toBe(201);
  return JSON.parse(r.text).id;
};
/** Everything in the database about rounds. */
const rounds = async () => {
  const out: Record<string, unknown> = {};
  for (const t of ["rounds", "round_events", "round_contents", "round_runs", "round_documents"]) out[t] = await db.query(`select * from ${t} order by 1, 2`);
  return JSON.stringify(out);
};

describe("signing in at the server", () => {
  it("says the mode and who is signed in, and nothing else, before and after", async () => {
    const b = browser();
    expect(await (await b.go("/api/me")).json()).toEqual({ mode: "hosted", user: null });
    who.github = ONE;
    const { url, location } = await b.signIn("github");
    expect(url.origin).toBe("https://github.com");
    expect(url.searchParams.get("redirect_uri")).toBe(`${URL_}/api/auth/callback/github`);
    expect(location).toBe("/app/#/attempt/abc123");
    expect(await (await b.go("/api/me")).json()).toEqual({ mode: "hosted", user: { name: "Person One", email: "one@example.com" } });
  });

  it("a second sign-in opens the same account, with its rounds", async () => {
    const id = await start(await signedIn(ONE));
    const again = await signedIn(ONE);
    expect((await again.go(`/api/attempts/${id}`)).status).toBe(200);
    expect(await db.query(`select count(*)::int n from "user" where email = 'one@example.com'`)).toEqual([{ n: 1 }]);
  });

  it.each([
    ["the person refuses", "error=access_denied", ONE],
    ["the address is not confirmed", "code=abc", { id: 77, email: "unconfirmed@example.com", verified: false }],
  ])("%s: nobody is signed in, no account is made, and the page is told", async (_, back, as) => {
    const before = await db.query(`select id from "user" order by id`);
    const b = browser();
    who.github = as;
    const { location } = await b.signIn("github", back);
    expect(location).toContain("/app/?signin=failed");
    expect((await b.go("/api/challenges")).status).toBe(401);
    expect(await db.query(`select id from "user" order by id`)).toEqual(before);
    expect(logged.join("\n")).not.toContain("unconfirmed@");
  });

  it("keeps no access key, picture, IP address or browser", async () => {
    await signedIn(ONE);
    const all = JSON.stringify([await db.query(`select * from "user"`), await db.query("select * from account"), await db.query("select * from session"), await db.query("select * from verification")]);
    expect(all).toContain("one@example.com");
    expect(all).not.toContain(TOKEN);
    expect(all).not.toMatch(/pictures|127\.0\.0\.1|undici|node/);
  });

  it("after signing out the browser reaches nothing, and the round goes on", async () => {
    const b = await signedIn(ONE);
    const id = await start(b);
    const old = new Map(b.cookies);
    expect((await b.go("/api/auth/sign-out", {})).status).toBe(200);
    expect((await b.go(`/api/attempts/${id}`)).status).toBe(401);
    // The copy in the cookie lasts 5 minutes. Without it the old sign-in is worth nothing.
    b.cookies = old;
    b.cookies.delete("rehearse.session_data");
    expect((await b.go(`/api/attempts/${id}`)).status).toBe(401);
    expect((await deps.store.get(id))!.status).toBe("active");
  });

  it("renews the copy in the cookie, so that most requests ask the database nothing about the person", async () => {
    const b = await signedIn(ONE);
    b.cookies.delete("rehearse.session_data");
    expect((await b.go("/api/challenges")).status).toBe(200);
    expect(b.cookies.has("rehearse.session_data")).toBe(true);
    const before = statements;
    expect((await b.go("/api/challenges")).status).toBe(200);
    expect(statements).toBe(before);
  });

  it("refuses another host name, also for signing in", async () => {
    const ask = (host: string, p: string) => new Promise((resolve) => get({ host: "127.0.0.1", port, path: p, headers: { host } }, (res) => (res.resume(), resolve(res.statusCode))));
    for (const p of ["/api/me", "/api/auth/get-session", "/api/challenges"]) expect(await ask("evil.example", p)).toBe(403);
    expect(await ask("localhost:5173", "/api/me")).toBe(200);
  });

  it("answers only the addresses the app uses", async () => {
    const b = await signedIn(ONE);
    for (const p of ["update-user", "revoke-sessions", "list-sessions", "link-social", "get-access-token", "sign-up/email", "ok", "error", "callback/google"]) {
      expect((await b.go(`/api/auth/${p}`, {})).status, p).toBe(404);
      expect((await b.go(`/api/auth/${p}`)).status, p).toBe(404);
    }
  });

  it("nothing is kept by the browser for the way back", async () => {
    const b = await signedIn(ONE);
    expect((await b.go(`/api/attempts/${await start(b)}`)).headers.get("cache-control")).toBe("no-store");
  });
});

/** Every route of the app: [method, path]. */
const routes = () => (app._router.stack as any[]).filter((l) => l.route).flatMap((l) =>
  // `app.all` lists every method there is; one that changes something stands for them.
  (Object.keys(l.route.methods).length > 5 ? ["post"] : Object.keys(l.route.methods)).map((m) => [m.toUpperCase(), l.route.path as string] as const));
const OPEN = ["/api/me", "/api/auth/*", "/api/health/live"];

describe("every route", () => {
  it("is refused without a sign-in, with the same words", async () => {
    const id = await start(await signedIn(ONE));
    const closed = routes().filter(([, p]) => !OPEN.includes(p));
    expect(closed.length).toBeGreaterThan(25);
    expect(routes().length - closed.length, "only these exceptions are open").toBe(OPEN.length);
    const before = await rounds();
    for (const [method, p] of [...closed, ["GET", "/api/does-not-exist"], ["POST", "/api/ATTEMPTS"], ["GET", "/API/attempts/:id"]] as const) {
      expect(p).toMatch(/^\/api\//i);
      const r = await text(browser().go(p.replace(":id", id), method === "GET" ? undefined : {}, {}, method));
      expect([method, p, r]).toEqual([method, p, { status: 401, text: JSON.stringify({ error: "Sign in to continue." }) }]);
    }
    expect(await rounds()).toBe(before);
  });

  it("answers a stranger as if the round did not exist, and leaves it as it is", async () => {
    const id = await start(await signedIn(ONE));
    const stranger = await signedIn(TWO);
    const own = routes().filter(([, p]) => p.startsWith("/api/attempts/:id"));
    expect(own.length).toBeGreaterThanOrEqual(20);
    const before = await rounds();
    const bodies: Record<string, unknown> = { "/api/attempts/:id/file": { content: "x" }, "/api/attempts/:id/events": { type: "focus" } };
    for (const [method, p] of [...own, ["GET", "/api/attempts/:id/not-a-route"], ["GET", "/api/ATTEMPTS/:id"]] as const) {
      const ask = (round: string) => text(stranger.go(p.replace(":id", round) + "?path=words/text.py&at=1", method === "GET" ? undefined : bodies[p] ?? {}, {}, method));
      const [theirs, none] = [await ask(id), await ask("nosuchround")];
      expect([method, p, theirs]).toEqual([method, p, none]);
      expect(theirs).toEqual({ status: 404, text: JSON.stringify({ error: "attempt not found" }) });
    }
    // The other routes belong to nobody's round, and do not name one.
    for (const [method, p] of routes().filter(([m, p]) => m === "GET" && !p.includes(":id") && !OPEN.includes(p))) {
      expect((await text(stranger.go(p, undefined, {}, method))).text).not.toContain(id);
    }
    expect(await rounds()).toBe(before);
  });

  it("that changes something is refused when another website sent it, also for the owner", async () => {
    const b = await signedIn(ONE);
    const id = await start(b);
    const before = await rounds();
    const changing = routes().filter(([m]) => m !== "GET");
    expect(changing.length).toBeGreaterThan(8);
    for (const [method, p] of changing) {
      const url = p.replace(":id", id).replace("*", "sign-out");
      for (const origin of ["https://evil.example", "null", "", "http://localhost:4000", "http://127.0.0.1:5173", `${URL_}.evil.example`]) {
        const r = await b.go(url, {}, { origin }, method);
        expect([method, p, origin, r.status]).toEqual([method, p, origin, 403]);
      }
    }
    expect(await rounds()).toBe(before);
    expect((await b.go(`/api/attempts/${id}`)).status, "still signed in, and the round goes on").toBe(200);
  });
});

it("a round is played from start to report by one account, and does not exist for another", async () => {
  const [one, two] = [await signedIn(ONE), await signedIn(TWO)];
  const id = await start(one);
  const at = `/api/attempts/${id}`;
  expect(await db.query("select r.owner = u.id as yes from rounds r, \"user\" u where r.id = $1 and u.email = 'one@example.com'", [id])).toEqual([{ yes: true }]);
  expect((await one.go(`${at}/file?path=words/text.py`, { content: "# mine\n" }, {}, "PUT")).status).toBe(200);
  expect((await text(one.go(`${at}/test-runs`, {}))).text).toContain("event: result");
  expect((await text(one.go(`${at}/finish`, {}))).text).toContain("event: result");
  const report = await text(one.go(`${at}/report`));
  expect(report.status, report.text).toBe(200);
  expect((await one.go(`${at}/replay`)).status).toBe(200);
  // Whose round it is stays with the server.
  const [{ owner }] = await db.query<{ owner: string }>("select owner from rounds where id = $1", [id]);
  for (const p of ["", "/report", "/replay", "/assistant/conversation"]) expect((await text(one.go(at + p))).text).not.toContain(owner);
  for (const p of ["", "/report", "/replay", "/file?path=words/text.py"]) expect((await two.go(at + p)).status).toBe(404);
  expect((await deps.store.listFor(owner)).map((r) => r.id)).toContain(id);
});

it("the list has the rounds of whoever asks, on any computer, and names nothing hidden of an open one", async () => {
  const [one, two] = [await signedIn(ONE), await signedIn(TWO)];
  const id = await start(one);
  const theirs = await start(two);
  const list = async (b: Browser, before = "") => JSON.parse((await text(b.go(`/api/attempts${before}`))).text) as { rounds: any[]; more: boolean };
  const { rounds: mine, more } = await list(await signedIn(ONE));
  expect(more).toBe(false);
  expect(mine[0]).toEqual({
    id, title: "Word Tools", stackName: null, template: null, startedAt: (await deps.store.get(id))!.createdAt, state: "open", score: null, opens: true,
  });
  expect(mine.map((r) => r.id)).not.toContain(theirs);
  expect((await list(two)).rounds.map((r) => r.id)).not.toContain(id);
  expect((await list(one, `?before=${id}`)).rounds.map((r) => r.id)).toEqual(mine.slice(1).map((r) => r.id));
  expect((await list(one, `?before=${theirs}`)).rounds).toEqual([]);
  expect((await list(one, "?before=a&before=b")).rounds[0].id).toBe(id);
});

it("a round that cannot be stored is not started: the person is told, and no sandbox or folder is left", async () => {
  const b = await signedIn(ONE);
  const folders = fs.readdirSync(root);
  await db.query("alter table rounds add constraint full_up check (id = '') not valid");
  box.started = [];
  try {
    const r = await text(b.go("/api/attempts", { challengeId: "word-tools", assistant: { enabled: false } }));
    expect(r).toEqual({ status: 503, text: JSON.stringify({ error: "The service cannot be reached right now. Try again in a moment." }) });
  } finally {
    await db.query("alter table rounds drop constraint full_up");
  }
  expect(box.started).toEqual([]);
  expect(fs.readdirSync(root)).toEqual(folders);
});

describe("the terminal", () => {
  /** Open one, and collect what it says until it is closed or `enough` was seen. */
  const terminal = (id: string, cookie: string, origin = URL_, enough = /^$/) => new Promise<string>((resolve) => {
    let said = "";
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/attempts/${id}/terminal?cols=80&rows=24`, { origin, headers: { cookie } });
    ws.on("message", (d) => { said += d.toString(); if (enough.test(said)) ws.close(); });
    ws.on("unexpected-response", (_r, res) => resolve(`refused ${res.statusCode}`));
    ws.on("error", () => {});
    ws.on("close", (code) => resolve(`${said} closed ${code}`));
  });

  it("opens for the owner only, and says to a stranger what it says about no round", async () => {
    const [one, two] = [await signedIn(ONE), await signedIn(TWO)];
    const id = await start(one);
    const [theirs, none] = [await terminal(id, two.cookie), await terminal("nosuchround", two.cookie)];
    expect(theirs).toBe(none);
    expect(theirs).toContain("attempt not found");
    expect(await terminal(id, "")).toContain("Sign in to continue.");
    expect(await terminal(id, "rehearse.session_token=made.up")).toContain("Sign in to continue.");
    for (const origin of ["https://evil.example", "http://127.0.0.1:5173"]) expect(await terminal(id, one.cookie, origin)).toBe("refused 403");
    const timer = setInterval(() => box.print("hello from the shell"), 20);
    expect(await terminal(id, one.cookie, URL_, /hello from the shell/)).toContain("hello from the shell");
    clearInterval(timer);
  });

  it("is closed when its person signs out, but not that of another browser", async () => {
    const [here, there] = [await signedIn(ONE), await signedIn(ONE)];
    const id = await start(here);
    let other = "";
    const before = box.shells;
    const closing = terminal(id, here.cookie);
    // What is printed goes to the shell that was opened last, so the first must be open before the second is asked for.
    await vi.waitFor(() => expect(box.shells).toBe(before + 1));
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/attempts/${id}/terminal?cols=80&rows=24`, { origin: URL_, headers: { cookie: there.cookie } });
    ws.on("message", (d) => { other += d.toString(); });
    await vi.waitFor(() => { box.print("ready"); expect(other).toContain("ready"); });
    await here.go("/api/auth/sign-out", {});
    expect(await closing).toContain("You signed out");
    expect(ws.readyState).toBe(ws.OPEN);
    ws.close();
  });
});

describe("the database is away while somebody is asked who they are", () => {
  const forgetCopy = (b: Browser) => void b.cookies.delete("rehearse.session_data");
  const lost = (what: string) => new Error(`getaddrinfo ${what} db.example.com for a-user`);

  it("for two seconds: nobody notices", async () => {
    const b = await signedIn(ONE);
    forgetCopy(b);
    away = lost("EAI_AGAIN");
    setTimeout(() => (away = null), 2000);
    expect((await b.go("/api/challenges")).status).toBe(200);
  });

  it("for longer: they are told to try again and stay signed in, and no address is shown or logged", async () => {
    const b = await signedIn(ONE);
    forgetCopy(b);
    away = lost("ENOTFOUND");
    const [api, me] = await Promise.all([text(b.go("/api/challenges")), text(b.go("/api/me"))]);
    for (const r of [api, me]) expect(r).toEqual({ status: 503, text: JSON.stringify({ error: "The service cannot be reached right now. Try again in a moment." }) });
    const signIn = await text(browser().go("/api/auth/sign-in/social", { provider: "github", callbackURL: "/app/" }));
    expect(signIn.status).toBeGreaterThanOrEqual(500);
    away = null;
    expect((await b.go("/api/challenges")).status).toBe(200);
    const all = [signIn.text, ...logged].join("\n");
    expect(logged.join("\n")).toContain("ENOTFOUND");
    for (const no of ["db.example.com", "a-user", "a-password"]) expect(all).not.toContain(no);
  }, 20_000);
});

it("nothing is sent to the database while nobody asks for anything", async () => {
  const before = statements;
  await new Promise((r) => setTimeout(r, 1500));
  expect(statements).toBe(before);
  expect((await browser().go("/api/me")).status).toBe(200);
  expect((await browser().go("/api/challenges")).status).toBe(401);
  expect(statements, "a request without cookies needs no database").toBe(before);
});

describe("the settings", () => {
  const good = { ...env };
  it("are read, with one address by default", () => {
    expect(readHostedSettings(good)).toEqual({ databaseUrl: env.DATABASE_URL, github: { clientId: "github-id", clientSecret: "github-secret" }, secret: env.REHEARSE_SECRET, publicUrl: "http://localhost:5173", publicService: false, signUps: false });
    expect(readHostedSettings({ ...good, PUBLIC_URL: "https://app.example/" }).publicUrl).toBe("https://app.example");
  });
  it.each(Object.keys(env))("%s is missed by its name", (name) => {
    for (const value of [undefined, "", "  "]) expect(() => readHostedSettings({ ...good, [name]: value })).toThrow(new RegExp(`needs ${name} in .env.*\\.env\\.example`));
  });
  it.each([
    ["DATABASE_URL", "not-an-address-secret"], ["DATABASE_URL", "https://secret@example.com"], ["REHEARSE_SECRET", "secret-too-short"],
    ["PUBLIC_URL", "http://secret.example"], ["PUBLIC_URL", "https://secret.example/app"], ["PUBLIC_URL", "secret"], ["PUBLIC_URL", "http://127.0.0.1:5173"],
  ])("%s cannot be %s, which is not repeated", (name, value) => {
    const read = () => readHostedSettings({ ...good, [name]: value });
    expect(read).toThrow(name);
    expect(read).not.toThrow(/secret(?!'|s|\b.*32)/);
  });
  it("sessions are signed with a secret of their own", () => {
    const made = secretFor("sessions", env.REHEARSE_SECRET);
    expect(made).toMatch(/^[\w-]{43}$/);
    expect(made).not.toBe(env.REHEARSE_SECRET);
    expect(made).toBe(secretFor("sessions", env.REHEARSE_SECRET));
    expect(made).not.toBe(secretFor("sessions", env.REHEARSE_SECRET + "x"));
  });
});
