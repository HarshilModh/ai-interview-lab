import fs from "node:fs";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seal, unseal } from "../src/accounts/accountKeys.js";
import { createApp } from "../src/app.js";
import { assistantFor } from "../src/assistant/AIProvider.js";
import type { Deps } from "../src/attempts.js";
import { config, secretFor } from "../src/config.js";
import { createServices } from "../src/services.js";
import { NO_LIMITS } from "./hostedApp.js";
import { databaseOn, type Db } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { stubSandbox } from "./helpers.js";
import { Browser, standIn, type AtGitHub } from "./people.js";
import { pglitePool } from "./pglitePool.js";

const A = Buffer.alloc(32, 1), B = Buffer.alloc(32, 2);

describe("an encrypted key", () => {
  it("opens for the account, provider and secret it was made for, and for no other", () => {
    const sealed = seal(A, "one", "gemini", "a-key");
    expect(unseal(A, "one", "gemini", sealed)).toBe("a-key");
    expect(sealed.toString("latin1")).not.toContain("a-key");
    for (const other of [unseal(B, "one", "gemini", sealed), unseal(A, "two", "gemini", sealed), unseal(A, "one", "claude", sealed)]) expect(other).toBeNull();
  });
  it("is another one each time, and does not open when any part was changed or cut off", () => {
    const sealed = seal(A, "one", "gemini", "a-key");
    expect(seal(A, "one", "gemini", "a-key").equals(sealed)).toBe(false);
    for (let i = 0; i < sealed.length; i++) {
      const changed = Buffer.from(sealed);
      changed[i] ^= 1;
      expect(unseal(A, "one", "gemini", changed), `byte ${i}`).toBeNull();
      expect(unseal(A, "one", "gemini", sealed.subarray(0, i)), `${i} bytes`).toBeNull();
    }
  });
});

// The server as hosted mode puts it together. Stand-ins: GitHub, the sandbox and Google's API.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-keys-")));
const saved = { challengesDir: config.challengesDir, hostedAttemptsDir: config.hostedAttemptsDir };
const K1 = "key-of-person-one-0001", K2 = "key-of-person-two-0002", SERVER = "key-of-the-server-0000";
const ONE: AtGitHub = { id: 1, email: "one@example.com", verified: true };
const TWO: AtGitHub = { id: 2, email: "two@example.com", verified: true };
const who = { github: ONE };
const env = {
  DATABASE_URL: "postgresql://u@localhost/x", GITHUB_CLIENT_ID: "x", GITHUB_CLIENT_SECRET: "x", REHEARSE_SECRET: "s".repeat(43), SIGN_UPS: "open", ...NO_LIMITS,
  GEMINI_API_KEY: SERVER, ANTHROPIC_API_KEY: SERVER, REHEARSE_CREDENTIALS_FILE: path.join(root, "credentials.json"),
};
let pg: PGlite, db: Db, logged: string[] = [];
const servers: http.Server[] = [];
/** What reaches Google: which key, and what is answered. */
let calls: string[] = [];
let answer: (key: string) => Response | Promise<Response>;
const reply = (text: string) => new Response(
  `data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } })}\n\n`,
  { headers: { "content-type": "text/event-stream" } },
);

async function serve(more: Record<string, string> = {}) {
  const deps: Deps = { ...(await createServices("hosted", { ...env, ...more }, { pool: pglitePool(pg) })), sandbox: stubSandbox() };
  const server = createApp(deps).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const signIn = async (as: AtGitHub) => {
    const b = new Browser((p, init) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${p}`, init));
    who.github = as;
    await b.signIn("github");
    return b;
  };
  return { deps, signIn };
}
const S = "/api/assistant/settings";
const text = async (r: Promise<Response>) => { const x = await r; return { status: x.status, text: await x.text() }; };
const save = (b: Browser, key: string, provider = "gemini") => text(b.go(`${S}/${provider}-key`, { key }, {}, "PUT"));
const remove = (b: Browser, provider = "gemini") => text(b.go(`${S}/${provider}-key`, {}, {}, "DELETE"));
const provider = async (b: Browser, id = "gemini") => ((await (await b.go(S)).json()) as any).providers.find((p: any) => p.id === id);
const start = async (b: Browser) => JSON.parse((await text(b.go("/api/attempts", { challengeId: "word-tools", assistant: { enabled: true } }))).text);
const ask = (b: Browser, id: string) => text(b.go(`/api/attempts/${id}/assistant/turns`, { text: "What does this do?" }));

beforeAll(async () => {
  config.challengesDir = path.join(import.meta.dirname, "fixtures/staged");
  config.hostedAttemptsDir = path.join(root, "rounds");
  fs.writeFileSync(env.REHEARSE_CREDENTIALS_FILE, JSON.stringify({ geminiApiKey: SERVER, anthropicApiKey: SERVER }));
  for (const level of ["error", "warn"] as const) vi.spyOn(console, level).mockImplementation((...a) => void logged.push(a.join(" ")));
  standIn(who);
  const through = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: any, init?: any) => {
    if (!String(input?.url ?? input).startsWith("https://generativelanguage.googleapis.com/")) return through(input, init);
    const key = new Headers(init?.headers).get("x-goog-api-key") ?? "none";
    calls.push(key);
    return answer(key);
  });
  pg = new PGlite();
  db = databaseOn(pglitePool(pg));
  await migrate(db);
});
beforeEach(async () => {
  logged = [];
  calls = [];
  answer = () => reply("An answer.");
  await db.query("delete from ai_keys");
});
afterAll(async () => {
  Object.assign(config, saved);
  for (const s of servers) { s.closeAllConnections(); s.close(); }
  await pg.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the keys of accounts", () => {
  it("keys of the server are never used: without an own key there is no assistant", async () => {
    const s = await serve();
    const b = await s.signIn(ONE);
    for (const id of ["gemini", "claude"]) {
      const p = await provider(b, id);
      expect(p).toMatchObject({ usable: false, keySet: false, keySource: null, canChangeKey: true });
      expect(p.reason).toMatch(/Save one in the assistant settings\.$/);
    }
    const rec = await start(b);
    expect(rec.assistant).toMatchObject({ enabled: false });
    expect((await ask(b, rec.id)).status).toBe(409);
    const { templates } = (await (await b.go("/api/templates")).json()) as any;
    expect(templates.some((t: any) => /This round needs an assistant.*Save one in the assistant settings/.test(t.unavailableReason ?? ""))).toBe(true);
    // Also for a round that started with a key which is gone now.
    await save(b, K1);
    const { id } = await start(b);
    await remove(b);
    const r = await ask(b, id);
    expect(r.status).toBe(503);
    expect(r.text).toContain("No Gemini API key. Save one in the assistant settings.");
    expect(calls).toEqual([]);
  });

  it("a key is saved for its account and provider only, is in no answer, and is not in the database as text", async () => {
    const s = await serve();
    const [one, two] = [await s.signIn(ONE), await s.signIn(TWO)];
    const said = await save(one, ` ${K1} `);
    expect(said.status).toBe(200);
    expect(JSON.parse(said.text)).toMatchObject({ keysKept: "account", defaultProvider: "gemini" });
    expect(await provider(one)).toMatchObject({ usable: true, keySource: "account", canChangeKey: true });
    expect(await provider(one, "claude")).toMatchObject({ usable: false });
    expect(await provider(two)).toMatchObject({ usable: false, keySet: false });
    expect((await save(one, K2, "claude")).status).toBe(200);
    expect((await remove(one, "claude")).status).toBe(200);
    expect(await provider(one)).toMatchObject({ usable: true });
    const rows = await db.query<{ sealed: Uint8Array }>("select * from ai_keys");
    expect(rows).toHaveLength(1);
    expect(Buffer.from(rows[0].sealed).toString("latin1")).not.toContain(K1);
    const { user } = (await one.me())!;
    const opened = (purpose: "ai keys" | "sessions") => unseal(Buffer.from(secretFor(purpose, env.REHEARSE_SECRET), "base64url"), user.id, "gemini", rows[0].sealed);
    expect([opened("ai keys"), opened("sessions")], "a secret of its own, not the one of the sign-ins").toEqual([K1, null]);
    for (const out of [said.text, (await text(one.go(S))).text, ...logged]) expect(out).not.toMatch(/key-of-/);
    expect(JSON.parse(fs.readFileSync(env.REHEARSE_CREDENTIALS_FILE, "utf8")).geminiApiKey, "the file of local mode is not touched").toBe(SERVER);
    for (const bad of ["", "with space"]) expect((await save(one, bad)).status).toBe(400);
  });

  it("two accounts that ask at the same moment are each answered with their own key", async () => {
    const s = await serve();
    const people = [[await s.signIn(ONE), K1], [await s.signIn(TWO), K2]] as const;
    const ids: string[] = [];
    for (const [b, key] of people) {
      await save(b, key);
      ids.push((await start(b)).id);
    }
    // Neither is answered before both have asked.
    let both!: () => void;
    const met = new Promise<void>((r) => { both = r; });
    answer = async (key) => { if (calls.length === 2) both(); await met; return reply(`for ${key.slice(0, 17)}`); };
    const said = await Promise.all(people.map(([b], i) => ask(b, ids[i])));
    expect([...calls].sort()).toEqual([K1, K2]);
    expect(said[0].text).toContain("for key-of-person-one");
    expect(said[1].text).toContain("for key-of-person-two");
  });

  it("the narrative uses the key of the round's owner", async () => {
    const s = await serve();
    const [one, two] = [await s.signIn(ONE), await s.signIn(TWO)];
    await save(two, K2);
    await save(one, K1);
    const { id } = await start(one);
    await one.go(`/api/attempts/${id}`, {}, {}, "DELETE");
    answer = () => reply(JSON.stringify({ overview: "It went well.", areas: [] }));
    const r = await text(one.go(`/api/attempts/${id}/narrative`, {}));
    expect(r.status, r.text).toBe(200);
    expect(calls).toEqual([K1]);
    await remove(one);
    const after = JSON.parse((await text(one.go(`/api/attempts/${id}/narrative`))).text);
    expect(after.writer).toEqual({ available: false, reason: "No Gemini API key. Save one in the assistant settings. No Anthropic API key. Save one in the assistant settings." });
  });

  it("a refused key is in no message and no log, and nobody is sent to a file they do not have", async () => {
    const s = await serve();
    const b = await s.signIn(ONE);
    await save(b, K1);
    const { id } = await start(b);
    answer = (key) => new Response(JSON.stringify({ error: { code: 400, status: "INVALID_ARGUMENT", message: `API key not valid: ${key}` } }), { status: 400, headers: { "content-type": "application/json" } });
    const r = await ask(b, id);
    expect(r.text).toContain("The Gemini API key was refused. Check the key in the assistant settings.");
    const conversation = await text(b.go(`/api/attempts/${id}/assistant/conversation`));
    expect(logged.join("\n")).toContain("API key not valid: ***");
    for (const out of [r.text, conversation.text, ...logged]) expect(out).not.toMatch(/key-of-|\.env/);
  });

  it("a row copied to another account or provider is no key there", async () => {
    const s = await serve();
    const [one, two] = [await s.signIn(ONE), await s.signIn(TWO)];
    await save(one, K1);
    await db.query(`insert into ai_keys select u.id, k.provider, k.sealed from ai_keys k, "user" u where u.email = $1`, [TWO.email]);
    await db.query("insert into ai_keys select owner, 'claude', sealed from ai_keys where provider = 'gemini' on conflict do nothing");
    expect(await provider(one)).toMatchObject({ usable: true });
    expect(await provider(one, "claude")).toMatchObject({ usable: false, keySet: false });
    for (const id of ["gemini", "claude"]) expect(await provider(two, id)).toMatchObject({ usable: false, keySet: false });
    expect((await start(two)).assistant).toMatchObject({ enabled: false });
  });

  it("after the server's secret was changed the key has to be saved again, and the rest works", async () => {
    const first = await serve();
    await save(await first.signIn(ONE), K1);
    const s = await serve({ REHEARSE_SECRET: "t".repeat(43) });
    const b = await s.signIn(ONE);
    expect(await provider(b)).toMatchObject({ usable: false, keySet: false, reason: "Your saved Gemini API key can no longer be read. Save it again in the assistant settings." });
    expect((await start(b)).status).toBe("active");
    await save(b, K1);
    expect(await provider(b)).toMatchObject({ usable: true, reason: null });
  });

  it("cannot be asked for without saying whose", async () => {
    const { deps } = await serve();
    await expect(assistantFor(deps, undefined)).rejects.toThrow("without an owner");
  });

  it("go with their account", async () => {
    const s = await serve();
    await save(await s.signIn({ id: 5, email: "five@example.com", verified: true }), K1);
    await db.query(`delete from "user" where email = 'five@example.com'`);
    expect(await db.query("select 1 from ai_keys")).toEqual([]);
  });
});
