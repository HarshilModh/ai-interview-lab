import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { FsStore } from "../src/store/FsStore.js";
import { attachTerminals, type Terminals } from "../src/terminal.js";
import { dockerReady, noAssistant, ORIGINAL_SIX, testSandbox } from "./helpers.js";

interface Term {
  ws: WebSocket;
  out: () => string;
  controls: any[];
  type: (text: string) => void;
  /** Run a command and resolve with everything printed up to its end marker. */
  run: (cmd: string, timeoutMs?: number) => Promise<string>;
  waitFor: (re: RegExp, timeoutMs?: number) => Promise<string>;
  waitControl: (type: string, timeoutMs?: number) => Promise<any>;
  closed: Promise<{ code: number; reason: string }>;
}

describe.skipIf(!dockerReady)("terminal (needs Docker)", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-term-")));
  const sandbox = testSandbox();
  const store = new FsStore(root);
  const deps: Deps = { sandbox, store, assistant: noAssistant(), testTimeoutMs: 20_000, bugDraw: { bugIds: ORIGINAL_SIX }, recordTerminals: true };
  let server: http.Server;
  let terminals: Terminals;
  let base: string;
  let wsBase: string;
  let a: any;
  let counter = 0;

  const api = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const poll = async <T>(fn: () => T | undefined | false, timeoutMs: number, what: string): Promise<T> => {
    const t0 = Date.now();
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) throw new Error(`timed out waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 40));
    }
  };

  const connect = (id: string, opts: { origin?: string | null; query?: string } = {}): Promise<Term> =>
    new Promise((resolve, reject) => {
      const headers: Record<string, string> = {};
      if (opts.origin !== null) headers.Origin = opts.origin ?? base;
      const ws = new WebSocket(`${wsBase}/api/attempts/${id}/terminal${opts.query ?? "?cols=120&rows=30"}`, { headers });
      let out = "";
      const controls: any[] = [];
      ws.on("message", (data, isBinary) => {
        if (isBinary) out += data.toString();
        else controls.push(JSON.parse(data.toString()));
      });
      const closed = new Promise<{ code: number; reason: string }>((r) => ws.on("close", (code, reason) => r({ code, reason: reason.toString() })));
      const t: Term = {
        ws, out: () => out, controls, closed,
        type: (text) => ws.send(JSON.stringify({ type: "input", data: text })),
        waitFor: (re, ms = 15_000) => poll(() => (re.test(out) ? out : undefined), ms, String(re)),
        waitControl: (type, ms = 15_000) => poll(() => controls.find((c) => c.type === type), ms, `control ${type}`),
        run: async (cmd, ms = 20_000) => {
          const n = ++counter;
          const from = out.length;
          // The quotes keep the marker out of the echoed command line.
          t.type(`${cmd}; echo __D''ONE_${n}__\r`);
          await poll(() => out.slice(from).includes(`__DONE_${n}__`), ms, `end of: ${cmd}`);
          return out.slice(from);
        },
      };
      ws.on("open", () => resolve(t));
      ws.on("unexpected-response", (_req, res) => reject(new Error(`refused ${res.statusCode}`)));
      ws.on("error", (e) => reject(e));
    });

  beforeAll(async () => {
    server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    terminals = attachTerminals(server, deps);
    deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
    const port = (server.address() as AddressInfo).port;
    base = `http://127.0.0.1:${port}`;
    wsBase = `ws://127.0.0.1:${port}`;
    a = (await api("POST", "/api/attempts", { challengeId: "movie-watchlist" })).json;
  }, 60_000);
  afterAll(async () => {
    server.close();
    await sandbox.cleanupOrphans();
  }, 60_000);

  describe("one shell", () => {
    let t: Term;
    beforeAll(async () => {
      t = await connect(a.id);
      await t.waitFor(/\$ $/);
    }, 30_000);
    afterAll(() => t.ws.close());

    it("starts in the workspace with the repository's files", async () => {
      expect(await t.run("pwd")).toMatch(/[\r\n]\/workspace\r\n/);
      expect(await t.run("ls")).toMatch(/package\.json/);
    });

    it("has the same isolation as the rest of the sandbox", async () => {
      expect(await t.run("curl -sS -m 3 https://example.com >/dev/null 2>&1; echo rc=$?")).toMatch(/rc=[1-9]/);
      expect(await t.run("echo uid=$(id -u)")).not.toMatch(/uid=0\r/);
      expect(await t.run("ls /Users 2>&1")).toMatch(/No such file/);
    });

    it("cannot find session data, the baseline, the solution or the bugs", async () => {
      const found = await t.run("find / -xdev \\( -name events.jsonl -o -name attempt.json -o -name baseline -o -name snapshots -o -name solution -o -name bugs \\) 2>/dev/null | wc -l");
      expect(found).toMatch(/[\r\n]0\r\n/);
      expect(await t.run("ls /workspace/..")).not.toMatch(/meta|baseline/);
    });

    it("follows the panel size", async () => {
      expect(await t.run("stty size")).toMatch(/[\r\n]30 120\r\n/);
      t.ws.send(JSON.stringify({ type: "resize", cols: 90, rows: 20 }));
      await new Promise((r) => setTimeout(r, 300));
      expect(await t.run("stty size")).toMatch(/[\r\n]20 90\r\n/);
    });

    it("Ctrl+C interrupts a running command and the prompt returns", async () => {
      t.type("sleep 100\r");
      await new Promise((r) => setTimeout(r, 700));
      const t0 = Date.now();
      t.type("\x03");
      expect(await t.run("echo after-$((1+1))")).toMatch(/after-2/);
      expect(Date.now() - t0).toBeLessThan(10_000);
    });

    it("renders colours and never shows the recording markers", async () => {
      expect(await t.run("ls --color=always")).toMatch(/\x1b\[/);
      expect(t.out()).not.toContain("697;");
    });

    it("runs a single test file offline", async () => {
      const out = await t.run("jest tests/lists.test.ts 2>&1 | tail -6", 60_000);
      expect(out).toMatch(/Tests:\s+1 failed, 5 passed, 6 total/);
    }, 90_000);

    it("logs each command with its exit status and duration, and tells the browser", async () => {
      const before = t.controls.filter((c) => c.type === "cmd").length;
      t.type("grep -rn toOffset src\r");
      t.type("false\r");
      await poll(() => t.controls.filter((c) => c.type === "cmd").length >= before + 2, 15_000, "two cmd controls");
      const cmds = (await store.readEvents(a.id)).filter((e) => e.type === "terminal-cmd");
      const grep = cmds.find((e) => e.data.command === "grep -rn toOffset src")!;
      const fls = cmds.find((e) => e.data.command === "false")!;
      expect(grep.data).toMatchObject({ exitStatus: 0, session: expect.any(Number) });
      expect(fls.data.exitStatus).toBe(1);
      expect(fls.data.durationMs).toBeGreaterThanOrEqual(0);
      expect(cmds.some((e) => e.data.command === "sleep 100" && e.data.exitStatus === 130)).toBe(true);
    });

    it("an empty line logs nothing", async () => {
      await t.run("true");
      const n = (await store.readEvents(a.id)).filter((e) => e.type === "terminal-cmd").length;
      t.type("\r\r\r");
      await t.run("true");
      expect((await store.readEvents(a.id)).filter((e) => e.type === "terminal-cmd").length).toBe(n + 1);
    });

    it("writes a transcript with the output and without markers", async () => {
      const dir = path.join(root, a.id, "meta", "terminal");
      const text = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("");
      expect(JSON.parse(text.split("\n")[0])).toMatchObject({ version: 2, width: 120, height: 30 });
      expect(text).toContain("after-2");
      expect(text).not.toContain("697;");
    });
  });

  it("the service can be started in one terminal and called from another", async () => {
    const one = await connect(a.id);
    const two = await connect(a.id);
    await one.waitFor(/\$ $/);
    await two.waitFor(/\$ $/);
    one.type("npm start\r");
    await one.waitFor(/listening on http:\/\/localhost:8080/, 40_000);
    expect(await two.run("curl -s 'localhost:8080/movies?pageSize=1'")).toMatch(/Harbor Lights/);
    one.type("\x03");
    one.ws.close();
    two.ws.close();
    await one.closed;
    await two.closed;
  }, 90_000);

  it("leaves no shell or child process behind after a disconnect", async () => {
    await poll(() => terminals.count(a.id) === 0, 15_000, "earlier terminals to close");
    const t = await connect(a.id);
    await t.waitFor(/\$ $/);
    await t.run("{ sleep 300 & }");
    t.type("sleep 200\r");
    await new Promise((r) => setTimeout(r, 500));
    t.ws.close();
    await t.closed;
    await poll(() => terminals.count(a.id) === 0, 15_000, "terminal to close");
    // On a busy computer the clean-up takes longer than usual.
    let ps = "pkill";
    for (let i = 0; i < 10 && /pkill/.test(ps); i++) {
      await new Promise((r) => setTimeout(r, 800));
      ps = (await sandbox.exec(a.id, ["sh", "-c", "ps -eo comm,args --no-headers"])).output;
    }
    expect(ps).not.toMatch(/^bash/m);
    expect(ps).not.toMatch(/sleep (300|200)/);
    expect(ps).toMatch(/sleep infinity/);
    const interrupted = (await store.readEvents(a.id)).filter((e) => e.type === "terminal-cmd" && e.data.command === "sleep 200");
    expect(interrupted.at(-1)!.data.exitStatus).toBeNull();
  }, 60_000);

  it("refuses connections from another origin, and ones with no origin", async () => {
    await expect(connect(a.id, { origin: "https://evil.example" })).rejects.toThrow(/refused 403/);
    await expect(connect(a.id, { origin: null })).rejects.toThrow(/refused 403/);
    await expect(connect("../../etc")).rejects.toThrow(/refused 404|Unexpected|invalid/i);
  });

  it("limits how many terminals one attempt can have", async () => {
    await poll(() => terminals.count(a.id) === 0, 15_000, "earlier terminals to close");
    const open = [await connect(a.id), await connect(a.id), await connect(a.id)];
    await Promise.all(open.map((t) => t.waitFor(/\$ $/)));
    const extra = await connect(a.id);
    const err = await extra.waitControl("error");
    expect(err.message).toMatch(/At most 3 terminals/);
    expect((await extra.closed).code).toBe(4001);
    for (const t of open) t.ws.close();
    await Promise.all(open.map((t) => t.closed));
  }, 60_000);

  it("a new shell works after the sandbox was replaced", async () => {
    await poll(() => terminals.count(a.id) === 0, 15_000, "earlier terminals to close");
    await api("PUT", `/api/attempts/${a.id}/file?path=keep.txt`, { content: "still here" });
    await sandbox.stop(a.id);
    const t = await connect(a.id);
    await t.waitFor(/\$ $/);
    expect(await t.run("cat keep.txt")).toMatch(/still here/);
    t.ws.close();
    await t.closed;
  }, 60_000);

  it("closes when the attempt ends, and refuses terminals afterwards", async () => {
    await poll(() => terminals.count(a.id) === 0, 15_000, "earlier terminals to close");
    const t = await connect(a.id);
    await t.waitFor(/\$ $/);
    expect((await api("DELETE", `/api/attempts/${a.id}`)).json.status).toBe("ended");
    expect((await t.waitControl("exit")).message).toMatch(/attempt has ended/);
    await t.closed;
    expect(await sandbox.status(a.id)).toBe("missing");
    const again = await connect(a.id);
    expect((await again.waitControl("error")).message).toMatch(/attempt has ended/);
    expect((await again.closed).code).toBe(4001);
    expect(await sandbox.status(a.id)).toBe("missing"); // refusing must not restart the sandbox
  }, 60_000);

  it("an attempt in the earlier layout is upgraded on first use and keeps its files and score", async () => {
    const b = (await api("POST", "/api/attempts", { challengeId: "movie-watchlist" })).json;
    const dir = path.join(root, b.id);
    await api("PUT", `/api/attempts/${b.id}/file?path=mine.txt`, { content: "my work" });
    await store.update(b.id, { lastScore: { passed: 3, total: 6, regressions: [] } });
    // Put it back into the old shape: record beside the workspace, out/, no baseline, no meta.
    fs.renameSync(path.join(dir, "meta", "attempt.json"), path.join(dir, "attempt.json"));
    fs.rmSync(path.join(dir, "meta"), { recursive: true, force: true });
    fs.rmSync(path.join(dir, "baseline"), { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, "out"));
    const fresh: Deps = { sandbox, store: new FsStore(root), assistant: noAssistant() };
    const srv = createApp(fresh).listen(0, "127.0.0.1");
    await new Promise((r) => srv.once("listening", r));
    try {
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/attempts/${b.id}`;
      // The page loads the attempt and its tree at once: every request must succeed.
      const first = await Promise.all([fetch(url), fetch(`${url}/tree`), fetch(url), fetch(`${url}/file?path=mine.txt`), fetch(`${url}/tree`)]);
      expect(first.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
      const view = await first[0].json();
      expect(view).toMatchObject({ status: "active", score: { passed: 3, total: 6 } });
      expect((await fresh.store.readEvents(b.id)).filter((e) => e.type === "migrated")).toHaveLength(1);
      expect(fs.readdirSync(dir).sort()).toEqual(["baseline", "meta", "workspace"]);
      expect(fs.readFileSync(path.join(dir, "workspace", "mine.txt"), "utf8")).toBe("my work");
      expect(fs.readFileSync(path.join(dir, "baseline", "src", "utils", "pagination.ts"), "utf8")).toContain("(pageSize - 1)");
      expect((await fresh.store.readEvents(b.id))[0].type).toBe("migrated");
      const res = await fetch(`${url}/test-runs`, { method: "POST" });
      expect(await res.text()).toMatch(/"status":"scored"/);
      // An attempt whose bugs no longer exist cannot be given a baseline.
      fs.rmSync(path.join(dir, "baseline"), { recursive: true, force: true });
      await fresh.store.update(b.id, { bugIds: ["no-such-bug"] });
      const gone = await fetch(url);
      expect(gone.status).toBe(409);
      expect((await gone.json()).error).toMatch(/no longer be used/);
    } finally {
      srv.close();
    }
  }, 90_000);
});
