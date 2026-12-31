import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { vi } from "vitest";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { config, ROOT } from "../src/config.js";
import { createServices } from "../src/services.js";
import { databaseOn, openPool, secretsOf } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { attachTerminals } from "../src/terminal.js";
import { liveKey } from "./e2bLive.js";
import { NO_LIMITS } from "./hostedApp.js";
import { Browser, standIn } from "./people.js";

/** Whether the tests run that use the real database and E2B: `NEON_LIVE_TEST=1 E2B_LIVE_TEST=1`. */
export const bothLive = process.env.NEON_LIVE_TEST === "1" && liveKey !== undefined;

/**
 * Hosted mode as it is started, on the real database (in a schema of its own that is removed) and at
 * E2B, which uses its credit. Only GitHub is a stand-in, because nobody is there to sign in. Only
 * DATABASE_URL and the E2B key are read from .env. One at a time in a test file.
 */
export async function hostedServer(more: Partial<Deps> = {}) {
  const url = parseEnv(fs.readFileSync(path.join(ROOT, ".env"), "utf8")).DATABASE_URL!.replace("-pooler.", ".");
  const schema = `rehearse_test_${process.pid}_${Date.now().toString(36)}`;
  const pool = openPool(url, { options: `-c search_path=${schema}` });
  const db = databaseOn(pool, secretsOf(url));
  const env = { DATABASE_URL: url, E2B_API_KEY: liveKey, GITHUB_CLIENT_ID: "x", GITHUB_CLIENT_SECRET: "x", REHEARSE_SECRET: "s".repeat(43), SIGN_UPS: "open", CLOUD_MAX_SANDBOXES: "8", ...NO_LIMITS };
  const saved = config.hostedAttemptsDir;
  config.hostedAttemptsDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-live-")));
  const undo: (() => unknown)[] = [
    () => pool.end(),
    // What the last sandboxes used is written after they are removed.
    () => new Promise((r) => setTimeout(r, 500)).then(() => db.query(`drop schema if exists ${schema} cascade`)),
    () => { fs.rmSync(config.hostedAttemptsDir, { recursive: true, force: true }); config.hostedAttemptsDir = saved; },
    () => vi.unstubAllGlobals(),
  ];
  const close = async () => { for (const step of undo.splice(0).reverse()) await step(); };
  try {
    await db.query(`create schema ${schema}`);
    const notPrepared = await createServices("hosted", env, { pool }).then(() => "it started", (e: Error) => e.message);
    await migrate(db);
    const deps: Deps = { ...(await createServices("hosted", env, { pool })), requests: undefined, ...more };
    const server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const terminals = attachTerminals(server, deps);
    deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
    deps.onSignOut = (signIn) => terminals.closeSignIn(signIn);
    undo.push(() => { server.closeAllConnections(); server.close(); });
    const who = { github: { id: 1, email: "one@example.com", verified: true } };
    standIn(who, /^https:\/\/([\w-]+\.)*e2b\.(app|dev)\//);
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    return {
      deps, host, notPrepared, close,
      /** A browser in which this GitHub account signed in. */
      async signedIn(id: number) {
        who.github = { id, email: `${id}@example.com`, verified: true };
        const b = new Browser((p, init) => fetch(`http://${host}${p}`, init));
        await b.signIn("github");
        return b;
      },
      /** Start a round, whose sandbox is removed at the end. */
      async start(by: Browser, challengeId: string): Promise<string> {
        const res = await by.go("/api/attempts", { challengeId, assistant: { enabled: false } });
        const body = (await res.json()) as { id: string };
        if (res.status !== 201) throw new Error(JSON.stringify(body));
        undo.push(() => deps.sandbox.stop(body.id));
        return body.id;
      },
      /** The last event of a test run or a finish. */
      async stream(by: Browser, url: string): Promise<any> {
        const last = (await (await by.go(`/api${url}`, {})).text()).trim().split("\n\n").at(-1)!;
        return JSON.parse(last.slice(last.indexOf("data: ") + 6));
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}
