import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { drawBugs, type Deps } from "../src/attempts.js";
import { challengeConflicts, loadBug, loadChallenge, readPatch } from "../src/challenges.js";
import { isValidDraw, patchFiles } from "../src/pool.js";
import { FsStore } from "../src/store/FsStore.js";
import { dockerReady, noAssistant, testSandbox } from "./helpers.js";

const CHALLENGE = "movie-watchlist";
const HIDDEN_WORDS = ["patch.diff", "requireList", "toOffset", "ItemRepository.remove", "must respond with 201", "inverted"];

describe.skipIf(!dockerReady)("API (needs Docker)", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-api-")));
  const sandbox = testSandbox();
  const deps: Deps = { sandbox, store: new FsStore(root), assistant: noAssistant(), testTimeoutMs: 20_000 };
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
  /** Run tests and return the output text and the final event. */
  const run = async (id: string) => {
    const r = await api("POST", `/api/attempts/${id}/test-runs`);
    if (r.json) return { status: r.status, error: r.json.error as string, output: "", result: null as any };
    const events = r.text.trim().split("\n\n").map((block) => {
      const [e, d] = block.split("\n");
      return { event: e.replace("event: ", ""), data: JSON.parse(d.replace("data: ", "")) };
    });
    return {
      status: r.status, error: null,
      output: events.filter((e) => e.event === "output").map((e) => e.data.chunk).join(""),
      result: events.find((e) => e.event === "result")?.data,
    };
  };
  const start = async () => (await api("POST", "/api/attempts", { challengeId: CHALLENGE })).json;
  /** The attempt's drawn bugs and seed, from the server's own record (never from a response). */
  const drawn = async (id: string) => {
    const rec = (await deps.store.get(id))!;
    return { bugIds: rec.bugIds, seed: rec.seed! };
  };
  const ws = (id: string) => path.join(root, id, "workspace");
  const put = (id: string, p: string, content: unknown) => api("PUT", `/api/attempts/${id}/file?path=${encodeURIComponent(p)}`, { content });
  const get = (id: string, p: string) => api("GET", `/api/attempts/${id}/file?path=${encodeURIComponent(p)}`);

  beforeAll(async () => {
    server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.close();
    await sandbox.cleanupOrphans();
  }, 60_000);

  it("lists challenges without answers", async () => {
    const r = await api("GET", "/api/challenges");
    expect(r.json.challenges).toContainEqual(
      {
        id: CHALLENGE, problem: CHALLENGE, title: expect.any(String), summary: expect.any(String),
        stack: expect.any(String), stackName: "Express", mode: "bugfix", bugCount: 6, poolSize: expect.any(Number),
      },
    );
    for (const ch of r.json.challenges) {
      const counts = ch.mode === "staged" ? ["stageCount"] : ["bugCount", "poolSize"];
      expect(Object.keys(ch).sort()).toEqual([...counts, "id", "mode", "problem", "stack", "stackName", "summary", "title"].sort());
    }
  });

  it("rejects an unknown challenge and creates nothing", async () => {
    const before = fs.readdirSync(root).length;
    expect((await api("POST", "/api/attempts", { challengeId: "nope" })).status).toBe(404);
    expect((await api("POST", "/api/attempts", { challengeId: "../x" })).status).toBe(404);
    expect(fs.readdirSync(root).length).toBe(before);
  });

  it("refuses requests addressed to another host name", async () => {
    const status = await new Promise<number>((resolve) => {
      const port = (server.address() as AddressInfo).port;
      http.get({ host: "127.0.0.1", port, path: "/api/health", headers: { Host: "evil.example" } }, (res) => resolve(res.statusCode!));
    });
    expect(status).toBe(403);
  });

  describe("an attempt", () => {
    let a: any;
    beforeAll(async () => {
      a = await start();
    }, 60_000);

    it("starts with six tickets, a running sandbox and no score", () => {
      expect(a.tickets).toHaveLength(6);
      expect(a).toMatchObject({ status: "active", sandbox: "running", score: null, bugCount: 6 });
      expect(a.task).toMatch(/tickets/i);
    });

    it("draws six compatible bugs from the pool and records the seed", async () => {
      const c = loadChallenge(CHALLENGE)!;
      const { bugIds, seed } = await drawn(a.id);
      expect(bugIds).toHaveLength(6);
      expect(isValidDraw(bugIds, c.bugs, challengeConflicts(c))).toBeNull();
      expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true);
      // The same seed draws the same bugs, in ticket order.
      expect(drawBugs(c, { seed }).bugIds).toEqual(bugIds);
      // The session log holds no answers: neither the seed nor the bug ids.
      const startEvent = (await deps.store.readEvents(a.id)).find((e) => e.type === "attempt-start")!;
      expect(startEvent.data).toMatchObject({ bugCount: 6 });
      expect(JSON.stringify(startEvent.data)).not.toMatch(/seed|bugIds/);
      // Tickets follow the drawn order.
      expect(a.tickets.map((t: { text: string }) => t.text)).toEqual(bugIds.map((b) => loadBug(c, b).ticket));
    });

    it("workspace is the solution with exactly the patched lines changed, and no answers", async () => {
      const c = loadChallenge(CHALLENGE)!;
      const { bugIds } = await drawn(a.id);
      let diff = "";
      try {
        execFileSync("git", ["diff", "--no-index", "--stat", path.join(c.dir, "solution"), ws(a.id)], { encoding: "utf8" });
      } catch (e: any) {
        diff = e.stdout; // git diff --no-index exits 1 when there are differences
      }
      const changed = diff.split("\n").filter((l) => l.includes("|")).map((l) => l.trim().split(" ")[0].split("/").pop());
      const patched = new Set(bugIds.flatMap((b) => patchFiles(readPatch(c, b)).map((f) => f.split("/").pop())));
      expect(changed.sort()).toEqual([...patched].sort());
      // Line level: the workspace differs from the solution by exactly the patches' lines.
      let numstat = "";
      try {
        execFileSync("git", ["diff", "--no-index", "--numstat", path.join(c.dir, "solution"), ws(a.id)], { encoding: "utf8" });
      } catch (e: any) {
        numstat = e.stdout;
      }
      const actual = numstat.trim().split("\n").reduce((acc, l) => { const [add, del] = l.split("\t").map(Number); return [acc[0] + add, acc[1] + del]; }, [0, 0]);
      const expected = bugIds.reduce((acc, b) => {
        const lines = fs.readFileSync(path.join(c.dir, "bugs", b, "patch.diff"), "utf8").split("\n");
        return [
          acc[0] + lines.filter((l) => l.startsWith("+") && !l.startsWith("+++")).length,
          acc[1] + lines.filter((l) => l.startsWith("-") && !l.startsWith("---")).length,
        ];
      }, [0, 0]);
      expect(actual).toEqual(expected);
      let all: string[] = [];
      try {
        all = execFileSync("grep", ["-rIl", "--exclude-dir=node_modules", "-e", "patch.diff", "-e", "bug.json", "-e", "\"fix\"", ws(a.id)], { encoding: "utf8" })
          .trim().split("\n").filter(Boolean);
      } catch {
        /* grep exits 1 when nothing matches */
      }
      expect(all).toEqual([]);
      expect(fs.existsSync(path.join(ws(a.id), "bugs"))).toBe(false);
      expect(fs.existsSync(path.join(ws(a.id), "attempt.json"))).toBe(false);
      expect(fs.readdirSync(path.join(root, a.id)).sort()).toEqual(["baseline", "meta", "workspace"]);
    });

    it("no response reveals patches, fixes, the seed, bug ids or which test belongs to which ticket", async () => {
      const c = loadChallenge(CHALLENGE)!;
      const { seed } = await drawn(a.id);
      // Every pool bug's id, fix and tests, drawn or not, and the seed.
      // The fallible settings of the round templates are hidden too.
      const secrets = [...HIDDEN_WORDS, "\"seed\"", String(seed), "fallibleRate", "maxPlanted", "\"fallible\"", "[[[FLAW]]]", "planted-flaw", "flawRequested"];
      for (const b of c.bugs) {
        const bug = JSON.parse(fs.readFileSync(path.join(c.dir, "bugs", b, "bug.json"), "utf8"));
        secrets.push(bug.fix, b);
        secrets.push(...bug.tests);
      }
      const bodies = [
        (await api("GET", "/api/challenges")).text,
        JSON.stringify(a),
        (await api("GET", `/api/attempts/${a.id}`)).text,
        (await api("GET", "/api/health")).text,
        (await api("GET", "/api/templates")).text,
      ];
      for (const body of bodies) for (const s of secrets) expect(body).not.toContain(s);
      expect((await api("GET", `/api/attempts/${a.id}`)).json.targetTests).toBeUndefined();
    });

    it("returns the tree without dependencies", async () => {
      const { json } = await api("GET", `/api/attempts/${a.id}/tree`);
      const names = json.tree.map((n: any) => n.name);
      expect(names).toEqual(expect.arrayContaining(["src", "tests", "package.json", "README.md"]));
      expect(names).not.toContain("node_modules");
    });

    it("saves, reads and creates files", async () => {
      expect((await put(a.id, "notes/todo.md", "hello")).status).toBe(200);
      expect((await get(a.id, "notes/todo.md")).json.content).toBe("hello");
      expect((await get(a.id, "src/app.ts")).json.content).toContain("createApp");
      expect((await get(a.id, "src/missing.ts")).status).toBe(404);
    });

    it("rejects traversal, absolute paths and outward links without touching anything", async () => {
      fs.symlinkSync("/etc/hosts", path.join(ws(a.id), "hosts-link"));
      for (const p of ["../../etc/passwd", "../meta/attempt.json", "../meta/events.jsonl", "../baseline/package.json", "/etc/passwd", "hosts-link", "node_modules/express/index.js"]) {
        const r = await get(a.id, p);
        expect(r.status, p).toBe(400);
        expect(r.text).not.toMatch(/root:|localhost|targetTests/);
        expect((await put(a.id, p, "x")).status, p).toBe(400);
      }
      fs.rmSync(path.join(ws(a.id), "hosts-link"));
      expect(JSON.parse(fs.readFileSync(path.join(root, a.id, "meta", "attempt.json"), "utf8")).id).toBe(a.id);
    });

    it("a new attempt scores 0 of 6 with exactly six failures, streamed", async () => {
      const r = await run(a.id);
      expect(r.status).toBe(200);
      expect(r.output).toMatch(/Tests:\s+6 failed, 28 passed/);
      expect(r.result.status).toBe("scored");
      expect(r.result.score).toEqual({ passed: 0, total: 6, regressions: [] });
      expect(r.result.tests.filter((t: any) => t.status === "failed")).toHaveLength(6);
      expect(r.result.tests).toHaveLength(34);
      expect(r.result.tests.find((t: any) => t.status === "failed").message).toMatch(/expect/i);
      expect((await api("GET", `/api/attempts/${a.id}`)).json.score.passed).toBe(0);
      // The output's tail is kept in the hidden meta/ folder, for the assistant's "attach test output".
      const runs = path.join(root, a.id, "meta", "runs");
      const latest = Math.max(...fs.readdirSync(runs).map(Number));
      const saved = fs.readFileSync(path.join(runs, String(latest), "output.log"), "utf8");
      expect(saved).toMatch(/Tests:\s+6 failed, 28 passed/);
      expect(r.output.endsWith(saved)).toBe(true);
    }, 60_000);

    it("ignores a result file planted before the run", async () => {
      // Where the previous run's results were written; the next run uses a new folder.
      fs.writeFileSync(path.join(root, a.id, "meta", "runs", "1", "out", "jest.json"), JSON.stringify({ testResults: [] }));
      const r = await run(a.id);
      expect(r.result.tests).toHaveLength(34);
      expect(r.result.score.passed).toBe(0);
    }, 60_000);

    it("a syntax error is reported as errored and leaves the score unchanged", async () => {
      const original = (await get(a.id, "src/utils/ids.ts")).json.content;
      await put(a.id, "src/utils/ids.ts", original + "\nexport const broken = (;\n");
      const r = await run(a.id);
      expect(r.result.status).toBe("errored");
      expect(r.result.fileErrors.length).toBeGreaterThan(0);
      expect(r.result.score).toEqual({ passed: 0, total: 6, regressions: [] });
      expect(r.output + JSON.stringify(r.result.fileErrors)).toMatch(/ids\.ts/);
      await put(a.id, "src/utils/ids.ts", original);
    }, 60_000);

    it("a regression is reported separately", async () => {
      const original = (await get(a.id, "src/services/movieService.ts")).json.content;
      // Break the method itself: a drawn bug may already have removed any one line of its body.
      const broken = original.replace(/getMovie\(id: number\)[^{]*\{/, '$&\n    throw new Error("broken");');
      expect(broken).not.toBe(original);
      await put(a.id, "src/services/movieService.ts", broken);
      const r = await run(a.id);
      expect(r.result.status).toBe("scored");
      expect(r.result.score.passed).toBe(0);
      expect(r.result.score.regressions).toEqual(expect.arrayContaining(["movies fetches one movie by id"]));
      await put(a.id, "src/services/movieService.ts", original);
    }, 60_000);

    it("refuses a second run while one is in progress", async () => {
      const first = run(a.id);
      await new Promise((r) => setTimeout(r, 300));
      const second = await run(a.id);
      expect(second.status).toBe(409);
      expect(second.error).toMatch(/already in progress/);
      expect((await first).result.status).toBe("scored");
    }, 60_000);

    it("stops an infinite loop at the time limit, and the next run works", async () => {
      const original = (await get(a.id, "src/utils/pagination.ts")).json.content;
      await put(a.id, "src/utils/pagination.ts", original.replace("return (page - 1)", "while (true) {}\n  return (page - 1)"));
      const t0 = Date.now();
      deps.testTimeoutMs = 8000;
      const r = await run(a.id).finally(() => (deps.testTimeoutMs = 20_000));
      expect(r.result.status).toBe("timeout");
      expect(r.result.message).toMatch(/stopped/);
      expect(Date.now() - t0).toBeLessThan(30_000);
      await put(a.id, "src/utils/pagination.ts", original);
      const next = await run(a.id);
      expect(next.result.status).toBe("scored");
      expect(next.result.score.passed).toBe(0);
    }, 90_000);

    it("recovers when the sandbox has disappeared", async () => {
      await sandbox.stop(a.id);
      const r = await run(a.id);
      expect(r.result.status).toBe("scored");
      expect((await api("GET", `/api/attempts/${a.id}`)).json.sandbox).toBe("running");
    }, 60_000);

    it("ending removes the sandbox, keeps the files and refuses further changes", async () => {
      const ended = await api("DELETE", `/api/attempts/${a.id}`);
      expect(ended.json).toMatchObject({ status: "ended", sandbox: "missing" });
      expect(await sandbox.status(a.id)).toBe("missing");
      expect(fs.existsSync(path.join(ws(a.id), "src", "app.ts"))).toBe(true);
      const before = fs.readFileSync(path.join(ws(a.id), "src", "app.ts"), "utf8");
      expect((await put(a.id, "src/app.ts", "x")).status).toBe(409);
      expect(fs.readFileSync(path.join(ws(a.id), "src", "app.ts"), "utf8")).toBe(before);
      expect((await run(a.id)).status).toBe(409);
      expect((await get(a.id, "src/app.ts")).status).toBe(200); // still readable
      expect((await api("GET", `/api/attempts/${a.id}`)).json.sandbox).toBe("missing"); // not restarted
    }, 60_000);
  });

  it("fixing each bug alone gives 1 of 6", async () => {
    const c = loadChallenge(CHALLENGE)!;
    const a = await start();
    for (const bug of (await drawn(a.id)).bugIds) {
      const patch = path.join(c.dir, "bugs", bug, "patch.diff");
      execFileSync("git", ["apply", "-R", "--whitespace=nowarn", patch], { cwd: ws(a.id) });
      const r = await run(a.id);
      expect(r.result.score, bug).toEqual({ passed: 1, total: 6, regressions: [] });
      execFileSync("git", ["apply", "--whitespace=nowarn", patch], { cwd: ws(a.id) });
    }
    await api("DELETE", `/api/attempts/${a.id}`);
  }, 180_000);

  it("two attempts with different seeds that draw different bugs list different tickets", async () => {
    const c = loadChallenge(CHALLENGE)!;
    // Find two seeds whose draws differ (almost any two do).
    let other = 2;
    while (drawBugs(c, { seed: other }).bugIds.join() === drawBugs(c, { seed: 1 }).bugIds.join()) other++;
    try {
      deps.bugDraw = { seed: 1 };
      const x = await start();
      deps.bugDraw = { seed: other };
      const y = await start();
      expect(x.tickets.map((t: any) => t.text)).not.toEqual(y.tickets.map((t: any) => t.text));
      expect((await drawn(x.id)).seed).toBe(1);
      await api("DELETE", `/api/attempts/${x.id}`);
      await api("DELETE", `/api/attempts/${y.id}`);
    } finally {
      delete deps.bugDraw;
    }
  }, 60_000);

  it("refuses an explicit list of bugs that is not a valid draw", () => {
    const c = loadChallenge(CHALLENGE)!;
    expect(() => drawBugs(c, { bugIds: ["create-status", "create-status"] })).toThrow(/listed twice/);
    expect(() => drawBugs(c, { bugIds: ["no-such-bug"] })).toThrow(/not in the pool/);
    const ok = c.bugs.slice(0, 1);
    expect(drawBugs(c, { bugIds: ok, seed: 5 })).toEqual({ seed: 5, bugIds: ok });
  });

  it("two attempts have separate workspaces", async () => {
    const [x, y] = [await start(), await start()];
    await put(x.id, "only-in-x.txt", "x");
    expect((await get(y.id, "only-in-x.txt")).status).toBe(404);
    await api("DELETE", `/api/attempts/${x.id}`);
    await api("DELETE", `/api/attempts/${y.id}`);
  }, 60_000);
});
