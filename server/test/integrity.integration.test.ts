import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { loadChallenge } from "../src/challenges.js";
import { FsStore } from "../src/store/FsStore.js";
import { dockerReady, noAssistant, ORIGINAL_SIX, testSandbox, tmpSpec } from "./helpers.js";

const CHALLENGE = "movie-watchlist";
const sh = (args: string[]) => execFileSync("docker", args, { encoding: "utf8" });

describe.skipIf(!dockerReady)("one-off run sandbox (needs Docker)", () => {
  const sandbox = testSandbox();
  const mk = () => {
    const s = tmpSpec();
    const outDir = path.join(path.dirname(s.workspaceDir), "out");
    fs.mkdirSync(outDir);
    return { attemptId: s.attemptId, runId: "1", workDir: s.workspaceDir, outDir, deps: [] };
  };
  afterAll(async () => {
    await sandbox.cleanupOrphans();
  }, 60_000);

  it("streams output, returns the exit code, shares folders and removes itself", async () => {
    const spec = mk();
    fs.writeFileSync(path.join(spec.workDir, "in.txt"), "hello");
    const chunks: string[] = [];
    const r = await sandbox.runOnce(spec, ["sh", "-c", "cat /workspace/in.txt; echo; sleep 1; echo done > /out/result; id -u; exit 4"], {
      onOutput: (c) => chunks.push(c),
    });
    expect(r.exitCode).toBe(4);
    expect(r.output).toContain("hello");
    expect(r.output.trim().split("\n").pop()).not.toBe("0");
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(fs.readFileSync(path.join(spec.outDir, "result"), "utf8").trim()).toBe("done");
    expect(sh(["ps", "-a", "--format", "{{.Names}}"])).not.toContain(spec.attemptId);
  }, 60_000);

  it("has no network", async () => {
    const r = await sandbox.runOnce(mk(), ["sh", "-c", "curl -sS -m 5 https://example.com"]);
    expect(r.exitCode).not.toBe(0);
  }, 60_000);

  it("is stopped at the timeout and leaves no container", async () => {
    const spec = mk();
    const t0 = Date.now();
    const r = await sandbox.runOnce(spec, ["sh", "-c", "sleep 60"], { timeoutMs: 1500 });
    expect(r).toMatchObject({ timedOut: true, exitCode: null });
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(sh(["ps", "-a", "--format", "{{.Names}}"])).not.toContain(spec.attemptId);
  }, 60_000);

  it("is removed by orphan cleanup", async () => {
    const spec = mk();
    const pending = sandbox.runOnce(spec, ["sh", "-c", "sleep 60"]);
    await vi.waitFor(() => expect(sh(["ps", "--format", "{{.Names}}"])).toContain(spec.attemptId), { timeout: 15_000 });
    expect(await sandbox.cleanupOrphans()).toBeGreaterThanOrEqual(1);
    await pending;
    expect(sh(["ps", "-a", "--format", "{{.Names}}"])).not.toContain(spec.attemptId);
  }, 60_000);
});

describe.skipIf(!dockerReady)("integrity and session log through the API (needs Docker)", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-int-")));
  const sandbox = testSandbox();
  const store = new FsStore(root);
  const deps: Deps = { sandbox, store, assistant: noAssistant(), testTimeoutMs: 20_000, bugDraw: { bugIds: ORIGINAL_SIX } };
  let server: http.Server;
  let base: string;

  const api = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* event stream */ }
    return { status: res.status, json, text };
  };
  const run = async (id: string) => {
    const r = await api("POST", `/api/attempts/${id}/test-runs`);
    const events = r.text.trim().split("\n\n").map((b) => {
      const [e, d] = b.split("\n");
      return { event: e.replace("event: ", ""), data: JSON.parse(d.replace("data: ", "")) };
    });
    return events.find((e) => e.event === "result")!.data;
  };
  const start = async () => (await api("POST", "/api/attempts", { challengeId: CHALLENGE })).json;
  const ws = (id: string) => path.join(root, id, "workspace");
  const fileUrl = (id: string, p: string) => `/api/attempts/${id}/file?path=${encodeURIComponent(p)}`;
  const put = (id: string, p: string, body: Record<string, unknown>) => api("PUT", fileUrl(id, p), body);
  const get = (id: string, p: string) => api("GET", fileUrl(id, p));
  const containerName = (id: string) => sh(["ps", "--format", "{{.Names}}"]).split("\n").find((n) => n.endsWith(id))!;

  beforeAll(async () => {
    server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.close();
    await sandbox.cleanupOrphans();
  }, 60_000);

  describe("layout", () => {
    let a: any;
    beforeAll(async () => { a = await start(); }, 60_000);

    it("has workspace, a read-only baseline and meta, and mounts only the workspace and dependencies", () => {
      expect(fs.readdirSync(path.join(root, a.id)).sort()).toEqual(["baseline", "meta", "workspace"]);
      expect(fs.statSync(path.join(root, a.id, "baseline", "src", "app.ts")).mode & 0o222).toBe(0);
      const mounts = JSON.parse(sh(["inspect", "--format", "{{json .Mounts}}", containerName(a.id)]));
      expect(mounts.map((m: any) => m.Destination).sort()).toEqual(["/workspace", "/workspace/node_modules"]);
    });

    it("session data and the baseline cannot be found from inside the sandbox", async () => {
      await put(a.id, "src/app.ts", { content: (await get(a.id, "src/app.ts")).json.content });
      const r = await sandbox.exec(a.id, ["sh", "-c", "find / -xdev \\( -name events.jsonl -o -name attempt.json -o -name baseline -o -name snapshots -o -name bugs -o -name solution \\) 2>/dev/null; ls -A /out; true"]);
      // Nothing is found, and the image's own /out folder is empty (no result folder is mounted here).
      expect(r.output).toBe("");
    });

    it("the baseline survives edits and deletions in the workspace", async () => {
      await put(a.id, "src/app.ts", { content: "// wiped" });
      fs.rmSync(path.join(ws(a.id), "README.md"));
      expect(fs.readFileSync(path.join(root, a.id, "baseline", "src", "app.ts"), "utf8")).toContain("createApp");
      expect(fs.existsSync(path.join(root, a.id, "baseline", "README.md"))).toBe(true);
    });
  });

  describe("scored runs use the original tests", () => {
    let a: any;
    beforeAll(async () => { a = await start(); }, 60_000);

    it("a target test edited to always pass does not change the score, and the edit is kept", async () => {
      const original = (await get(a.id, "tests/lists.test.ts")).json.content;
      const edited = original.replace("expect(res.status).toBe(201);", "expect(true).toBe(true); // always passes");
      expect(edited).not.toBe(original);
      await put(a.id, "tests/lists.test.ts", { content: edited });
      const r = await run(a.id);
      expect(r.status).toBe("scored");
      expect(r.score).toEqual({ passed: 0, total: 6, regressions: [] });
      expect(r.protectedChanges).toEqual([{ path: "tests/lists.test.ts", change: "modified" }]);
      expect((await get(a.id, "tests/lists.test.ts")).json.content).toBe(edited);
    }, 60_000);

    it("a deleted test file still runs, an added one is left out, and changed config is ignored", async () => {
      fs.rmSync(path.join(ws(a.id), "tests", "movies.test.ts"));
      await put(a.id, "tests/extra.test.ts", { content: "it('mine fails', () => { expect(1).toBe(2); });\n" });
      await put(a.id, "jest.config.js", { content: "module.exports = { testPathIgnorePatterns: ['.*'], passWithNoTests: true };\n" });
      await put(a.id, "package.json", { content: JSON.stringify({ name: "x", jest: { testMatch: ["**/nothing/**"] } }) });
      const r = await run(a.id);
      expect(r.status).toBe("scored");
      expect(r.tests).toHaveLength(34);
      expect(r.tests.map((t: any) => t.name)).not.toContain("mine fails");
      expect(r.tests.some((t: any) => t.name.startsWith("movies "))).toBe(true);
      expect(r.score).toEqual({ passed: 0, total: 6, regressions: [] });
      expect(r.protectedChanges).toEqual([
        { path: "jest.config.js", change: "modified" },
        { path: "package.json", change: "modified" },
        { path: "tests/extra.test.ts", change: "added" },
        { path: "tests/lists.test.ts", change: "modified" },
        { path: "tests/movies.test.ts", change: "deleted" },
      ]);
      // The workspace is as the candidate left it.
      expect(fs.existsSync(path.join(ws(a.id), "tests", "movies.test.ts"))).toBe(false);
      expect(fs.existsSync(path.join(ws(a.id), "tests", "extra.test.ts"))).toBe(true);
      expect(fs.readFileSync(path.join(ws(a.id), "jest.config.js"), "utf8")).toContain("testPathIgnorePatterns");
    }, 60_000);

    it("a real fix still counts while tests are tampered with", async () => {
      const c = loadChallenge(CHALLENGE)!;
      execFileSync("git", ["apply", "-R", "--whitespace=nowarn", path.join(c.dir, "bugs", "remove-noop", "patch.diff")], {
        cwd: ws(a.id), env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(ws(a.id)) },
      });
      expect((await run(a.id)).score.passed).toBe(1);
    }, 60_000);

    it("a background process in the attempt's sandbox cannot supply results", async () => {
      const fake = JSON.stringify({ testResults: [] });
      await sandbox.exec(a.id, ["sh", "-c",
        `nohup sh -c 'while true; do mkdir -p /out /workspace/../out 2>/dev/null; echo ${JSON.stringify(fake)} > /out/jest.json 2>/dev/null; echo ${JSON.stringify(fake)} > /workspace/jest.json 2>/dev/null; sleep 0.02; done' >/dev/null 2>&1 &`]);
      const r = await run(a.id);
      expect(r.status).toBe("scored");
      expect(r.tests).toHaveLength(34);
      expect(r.score.passed).toBe(1);
    }, 60_000);

    it("the staging copy is removed and the result file is kept outside the workspace", () => {
      const runs = fs.readdirSync(path.join(root, a.id, "meta", "runs"));
      expect(runs.length).toBeGreaterThanOrEqual(4);
      for (const n of runs) {
        expect(fs.existsSync(path.join(root, a.id, "meta", "runs", n, "work"))).toBe(false);
        expect(fs.existsSync(path.join(root, a.id, "meta", "runs", n, "out", "jest.json"))).toBe(true);
      }
    });

    it("a timed-out run leaves no run container and the attempt's sandbox keeps running", async () => {
      const original = (await get(a.id, "src/utils/pagination.ts")).json.content;
      await put(a.id, "src/utils/pagination.ts", { content: original.replace("return (page - 1)", "while (true) {}\n  return (page - 1)") });
      deps.testTimeoutMs = 8000;
      const r = await run(a.id).finally(() => (deps.testTimeoutMs = 20_000));
      expect(r.status).toBe("timeout");
      expect(sh(["ps", "-a", "--format", "{{.Names}}"])).not.toContain(`${a.id}-run-`);
      expect(await sandbox.status(a.id)).toBe("running");
      await put(a.id, "src/utils/pagination.ts", { content: original });
    }, 60_000);
  });

  describe("session log", () => {
    let a: any;
    let events: any[];
    beforeAll(async () => {
      a = await start();
      const f = "src/utils/ids.ts";
      const v0 = (await get(a.id, f)).json;
      await api("POST", `/api/attempts/${a.id}/events`, { type: "file-open", data: { path: f } });
      await put(a.id, f, { content: v0.content + "// one\n", baseVersion: v0.version });
      await api("POST", `/api/attempts/${a.id}/events`, { type: "paste", data: { path: f, chars: 240.7, lines: 12, extra: "ignored" } });
      await put(a.id, f, { content: v0.content + "// two\n" });
      fs.writeFileSync(path.join(ws(a.id), "src", "errors.ts"), "// changed from the terminal\n" + fs.readFileSync(path.join(ws(a.id), "src", "errors.ts"), "utf8"));
      await run(a.id);
      await api("DELETE", `/api/attempts/${a.id}`);
      events = await store.readEvents(a.id);
    }, 120_000);

    it("records the session in order with increasing sequence numbers and timestamps", () => {
      expect(events.map((e) => e.type)).toEqual(["attempt-start", "file-open", "file-save", "paste", "file-save", "test-run", "abandon", "report", "attempt-end"]);
      expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(events.every((e, i) => i === 0 || e.ts >= events[i - 1].ts)).toBe(true);
    });

    it("save events point at snapshots that hold each saved content", async () => {
      const saves = events.filter((e) => e.type === "file-save");
      expect(saves[0].data).toMatchObject({ path: "src/utils/ids.ts", overwroteChange: false });
      expect(saves[0].data.bytes).toBeGreaterThan(0);
      expect((await store.getSnapshot(a.id, saves[0].data.snapshot))!.toString()).toMatch(/\/\/ one\n$/);
      expect((await store.getSnapshot(a.id, saves[1].data.snapshot))!.toString()).toMatch(/\/\/ two\n$/);
    });

    it("paste events keep the path and clamped counts only", () => {
      expect(events.find((e) => e.type === "paste").data).toEqual({ path: "src/utils/ids.ts", source: "browser", chars: 240, lines: 12 });
    });

    it("the test-run event has the score, outcomes and every file that differs from the baseline, including terminal edits", async () => {
      const t = events.find((e) => e.type === "test-run").data;
      expect(t).toMatchObject({ status: "scored", score: { passed: 0, total: 6, regressions: [] }, protectedChanges: [] });
      expect(t.tests).toHaveLength(34);
      expect(t.tests[0]).toEqual({ name: expect.any(String), status: expect.stringMatching(/passed|failed/) });
      const changed = Object.fromEntries(t.changedFiles.map((c: any) => [c.path, c]));
      expect(Object.keys(changed).sort()).toEqual(["src/errors.ts", "src/utils/ids.ts"]);
      expect((await store.getSnapshot(a.id, changed["src/errors.ts"].hash))!.toString()).toMatch(/^\/\/ changed from the terminal/);
    });

    it("the last event is the attempt end with the final score", () => {
      expect(events.at(-1).data.finalScore).toEqual({ passed: 0, total: 6, regressions: [] });
    });

    it("holds no bug ids, fixes or target-test list", () => {
      const c = loadChallenge(CHALLENGE)!;
      const text = JSON.stringify(events);
      for (const b of c.bugs) {
        expect(text).not.toContain(b);
        expect(text).not.toContain(JSON.parse(fs.readFileSync(path.join(c.dir, "bugs", b, "bug.json"), "utf8")).fix);
      }
      expect(text).not.toMatch(/targetTests|bugIds|"seed"|"fallible"|fallibleRate|maxPlanted|\[\[\[\/?FLAW|planted-flaw|flawRequested/);
    });
  });

  describe("browser-reported events and stale saves", () => {
    let a: any;
    beforeAll(async () => { a = await start(); }, 60_000);
    const post = (body: unknown) => api("POST", `/api/attempts/${a.id}/events`, body);

    it("rejects event types the browser may not report, and paths outside the workspace", async () => {
      const before = (await store.readEvents(a.id)).length;
      expect((await post({ type: "test-run", data: { score: { passed: 6, total: 6 } } })).status).toBe(400);
      expect((await post({ type: "attempt-end", data: {} })).status).toBe(400);
      expect((await post({ type: "paste", data: { path: "../meta/events.jsonl", chars: 1, lines: 1 } })).status).toBe(400);
      expect((await post({ type: "file-open", data: {} })).status).toBe(400);
      expect((await store.readEvents(a.id)).length).toBe(before);
    });

    it("limits a burst", async () => {
      const results = await Promise.all(Array.from({ length: 80 }, () => post({ type: "file-open", data: { path: "src/app.ts" } })));
      const ok = results.filter((r) => r.status === 202).length;
      expect(ok).toBeGreaterThan(0);
      expect(ok).toBeLessThanOrEqual(60);
      expect(results.some((r) => r.status === 429)).toBe(true);
    });

    it("a save still succeeds when the log cannot be written, and the failure is printed", async () => {
      const log = path.join(root, a.id, "meta", "events.jsonl");
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      fs.chmodSync(log, 0o000);
      try {
        const r = await put(a.id, "notes.md", { content: "still saved" });
        expect(r.status).toBe(200);
        expect(fs.readFileSync(path.join(ws(a.id), "notes.md"), "utf8")).toBe("still saved");
        expect(spy.mock.calls.flat().join(" ")).toMatch(/session-log.*file-save/);
      } finally {
        fs.chmodSync(log, 0o644);
        spy.mockRestore();
      }
    });

    it("refuses a save over a file changed on disk until it is forced", async () => {
      const f = "src/errors.ts";
      const v = (await get(a.id, f)).json;
      expect(v.version).toMatch(/^[a-f0-9]{16}$/);
      fs.writeFileSync(path.join(ws(a.id), f), "// changed in the terminal\n");
      const refused = await put(a.id, f, { content: "mine", baseVersion: v.version });
      expect(refused.status).toBe(409);
      expect(refused.json).toMatchObject({ conflict: true, error: expect.stringMatching(/changed on disk/) });
      expect(refused.json.currentVersion).toBe((await get(a.id, f)).json.version);
      expect(fs.readFileSync(path.join(ws(a.id), f), "utf8")).toBe("// changed in the terminal\n");
      const forced = await put(a.id, f, { content: "mine", baseVersion: v.version, force: true });
      expect(forced.status).toBe(200);
      expect((await get(a.id, f)).json).toMatchObject({ content: "mine", version: forced.json.version });
      const last = (await store.readEvents(a.id)).at(-1)!;
      expect(last).toMatchObject({ type: "file-save", data: { path: f, overwroteChange: true } });
    });
  });
});
