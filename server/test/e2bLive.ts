import { randomUUID } from "node:crypto";
import fs from "node:fs";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { Sandbox as Machine, SandboxNotFoundError } from "e2b";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import { workspaceDir, type Deps } from "../src/attempts.js";
import { ROOT } from "../src/config.js";
import { E2BSandbox, type E2BSandboxOptions } from "../src/sandbox/E2BSandbox.js";
import type { Sandbox } from "../src/sandbox/Sandbox.js";
import { FsStore } from "../src/store/FsStore.js";
import type { Store } from "../src/store/Store.js";
import { attachTerminals } from "../src/terminal.js";
import { noAssistant } from "./helpers.js";

/**
 * For the tests that really use E2B, and its credit: `E2B_LIVE_TEST=1 npx vitest run live` in
 * server/. Only the E2B key is read from .env. Undefined: the tests are skipped.
 */
export const liveKey: string | undefined = (() => {
  if (process.env.E2B_LIVE_TEST !== "1") return undefined;
  const file = path.join(ROOT, ".env");
  const key = process.env.E2B_API_KEY || (fs.existsSync(file) ? parseEnv(fs.readFileSync(file, "utf8")).E2B_API_KEY : "");
  if (!key) throw new Error("E2B_LIVE_TEST=1 needs E2B_API_KEY in .env");
  return key;
})();

/** The machines of an attempt that exist at E2B. Each is asked for, because a removed one stays on the list for up to a second. */
export async function machinesOf(attempt: string): Promise<string[]> {
  const listed = await Machine.list({ apiKey: liveKey, query: { metadata: { app: "rehearse", attempt } } }).nextItems();
  const there = await Promise.all(listed.map(({ sandboxId }) => Machine.getInfo(sandboxId, { apiKey: liveKey }).then(() => true, (e) => {
    if (e instanceof SandboxNotFoundError) return false;
    throw e;
  })));
  return listed.filter((_, i) => there[i]).map((m) => m.sandboxId);
}

/** A server with its own rounds, in files unless another store is given. */
export async function serve(make: (store: Store) => Sandbox, bugIds: string[], open: (root: string) => Store = (root) => new FsStore(root)) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-live-")));
  const store = open(root);
  const deps: Deps = { sandbox: make(store), store, assistant: noAssistant(), bugDraw: { bugIds } };
  const server: http.Server = createApp(deps).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const terminals = attachTerminals(server, deps);
  deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ids: string[] = [];
  return {
    root, store, deps, host, sandbox: deps.sandbox,
    async call(method: string, url: string, body?: unknown): Promise<{ status: number; body: any }> {
      const res = await fetch(`http://${host}/api${url}`, {
        method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, body: text && res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
    },
    async start(challengeId: string): Promise<string> {
      const r = await this.call("POST", "/attempts", { challengeId });
      if (r.status !== 201) throw new Error(JSON.stringify(r.body));
      ids.push(r.body.id);
      return r.body.id;
    },
    /** The last event of a test run or a finish. */
    async stream(url: string): Promise<any> {
      const { body } = await this.call("POST", url);
      const last = String(body).trim().split("\n\n").at(-1)!;
      return JSON.parse(last.slice(last.indexOf("data: ") + 6));
    },
    async close(): Promise<void> {
      for (const id of ids) await deps.sandbox.stop(id);
      server.closeAllConnections();
      server.close();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** Every test server is an installation of its own unless told otherwise, so none removes what another uses. */
export const inCloud = (store: Store, more: Partial<E2BSandboxOptions> = {}) => {
  const own = `test-${randomUUID()}`;
  return new E2BSandbox({
    apiKey: liveKey, workspaceDir: (id) => workspaceDir(store, id), installation: () => own,
    onUse: ({ attemptId, kind, ...ran }) => store.addCloudUse(attemptId, kind, ran), ...more,
  });
};

/** A terminal as the page opens it. It is added to `open`, to be closed by the test. */
export async function terminalOf(host: string, id: string, open: WebSocket[], cols = 80, rows = 24, as: WebSocket.ClientOptions = { origin: `http://${host}` }) {
  const ws = new WebSocket(`ws://${host}/api/attempts/${id}/terminal?cols=${cols}&rows=${rows}`, as);
  open.push(ws);
  let screen = "";
  const messages: any[] = [];
  ws.on("message", (data, binary) => void (binary ? (screen += data.toString()) : messages.push(JSON.parse(data.toString()))));
  await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
  const t = {
    ws, messages,
    screen: () => screen,
    type: (data: string) => ws.send(JSON.stringify({ type: "input", data })),
    /** Wait for something new on the screen. Returns how long it took. */
    async see(pattern: RegExp, from = 0, ms = 15_000): Promise<number> {
      const started = performance.now();
      while (!pattern.test(screen.slice(from))) {
        if (performance.now() - started > ms) throw new Error(`no ${pattern} in ${JSON.stringify(screen.slice(from).slice(-600))}`);
        await new Promise((r) => setTimeout(r, 5));
      }
      return performance.now() - started;
    },
  };
  await t.see(/\$ $/);
  return t;
}
