import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vi } from "vitest";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { config } from "../src/config.js";
import { createServices } from "../src/services.js";
import { databaseOn } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { attachTerminals } from "../src/terminal.js";
import { Work } from "../src/work.js";
import { noAssistant, stubSandbox } from "./helpers.js";
import { Browser, standIn, URL_ } from "./people.js";
import { pglitePool } from "./pglitePool.js";

/** For tests of something else: more rounds than any of them starts. */
export const NO_LIMITS = { LIMIT_ROUNDS_PER_DAY: "1000", LIMIT_OPEN_ROUNDS: "1000" };

/** The report of a scored run of the challenge "word-tools" in which its one test passes. */
export const PASSED = `<testsuites><testsuite name="pytest" tests="1"><testcase classname="tests.test_base" name="test_one_word" time="0"/></testsuite></testsuites>`;

/** One scored run, which goes on until the test ends it. */
export class OneRun {
  print!: (text: string) => void;
  pass!: () => void;
  fail!: (e: Error) => void;
  private began!: () => void;
  readonly begun = new Promise<void>((r) => { this.began = r; });
  runOnce: Deps["sandbox"]["runOnce"] = (spec, _cmd, opts) => new Promise((resolve, reject) => {
    this.print = (text) => opts?.onOutput?.(text);
    this.fail = reject;
    this.pass = () => {
      fs.writeFileSync(path.join(spec.outDir, "junit.xml"), PASSED);
      resolve({ exitCode: 0, timedOut: false, output: "" });
    };
    this.began();
  });
}

/**
 * Hosted mode as it is put together for a public service: Postgres in the test process, stand-ins
 * for GitHub and the sandbox, and the challenge "word-tools".
 */
export async function hostedApp(more: Partial<Deps> = {}, env: Record<string, string> = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-hosted-")));
  const saved = { challengesDir: config.challengesDir, hostedAttemptsDir: config.hostedAttemptsDir };
  Object.assign(config, { challengesDir: path.join(import.meta.dirname, "fixtures/staged"), hostedAttemptsDir: root });
  const who = { github: { id: 1, email: "one@example.com", verified: true } };
  standIn(who);
  const pg = new PGlite();
  const pool = pglitePool(pg);
  await migrate(databaseOn(pool));
  /** What the database does instead of answering. */
  const database = { away: null as Error | null };
  const services = await createServices("hosted", {
    DATABASE_URL: "postgresql://u:p@db.example.com/n", GITHUB_CLIENT_ID: "x", GITHUB_CLIENT_SECRET: "x", REHEARSE_SECRET: "s".repeat(43), SIGN_UPS: "open", ...NO_LIMITS, ...env,
  }, { pool: { connect: async () => { if (database.away) throw database.away; return pool.connect(); } } as any });
  const deps: Deps = { ...services, assistant: noAssistant(), sandbox: stubSandbox(), work: new Work(), requests: undefined, ...more };
  const server = createApp(deps).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const terminals = attachTerminals(server, deps);
  deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
  deps.closeTerminals = (id, message) => terminals.closeAttempt(id, message);
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    deps, server, terminals, host, database, db: databaseOn(pool),
    /** A browser in which this GitHub account signed in. */
    async signedIn(id = 1) {
      who.github = { id, email: `${id}@example.com`, verified: true };
      const b = new Browser((p, init) => fetch(`http://${host}${p}`, init));
      await b.signIn("github");
      return b;
    },
    async round(b: Browser, assistant: object = { enabled: false }): Promise<string> {
      return ((await (await b.go("/api/attempts", { challengeId: "word-tools", assistant })).json()) as { id: string }).id;
    },
    /** The page's terminal. */
    async terminal(b: Browser, id: string) {
      const ws = new WebSocket(`ws://${host}/api/attempts/${id}/terminal`, { origin: URL_, headers: { cookie: b.cookie } });
      const seen = { messages: [] as { type: string; message?: string }[], pings: 0 };
      ws.on("message", (d, binary) => { if (!binary) seen.messages.push(JSON.parse(d.toString())); });
      ws.on("ping", () => seen.pings++);
      ws.on("error", () => {});
      const closed = new Promise<number>((r) => ws.once("close", r));
      await new Promise((r) => { ws.once("open", r); ws.once("close", r); });
      return { ws, seen, closed };
    },
    async close() {
      server.closeAllConnections();
      server.close();
      await pg.close();
      Object.assign(config, saved);
      vi.unstubAllGlobals();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** An answer that is read while it is still being sent. */
export function reading(res: Response) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  return {
    get text() { return text; },
    /** Read until it contains something, or to its end. */
    async until(wanted?: string): Promise<string> {
      while (wanted === undefined || !text.includes(wanted)) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
      return text;
    },
  };
}
