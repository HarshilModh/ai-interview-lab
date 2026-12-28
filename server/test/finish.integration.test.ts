import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { loadBug, loadChallenge } from "../src/challenges.js";
import { parsePatch } from "../src/grading/facts.js";
import { finishForTimeUp, regenerateReport } from "../src/finish.js";
import { clock } from "../src/clock.js";
import { isRunning } from "../src/runner.js";
import type { Template } from "../src/templates.js";
import { FsStore } from "../src/store/FsStore.js";
import { dockerReady, noAssistant, ORIGINAL_SIX, testSandbox } from "./helpers.js";

const CHALLENGE = "movie-watchlist";
const challenge = loadChallenge(CHALLENGE)!;
const bugs = ORIGINAL_SIX.map((id) => ({
  ...loadBug(challenge, id),
  files: parsePatch(fs.readFileSync(path.join(challenge.dir, "bugs", id, "patch.diff"), "utf8")).files,
}));

describe.skipIf(!dockerReady)("finish, explain and report (needs Docker)", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-finish-")));
  const sandbox = testSandbox();
  const store = new FsStore(root);
  const deps: Deps = { sandbox, store, assistant: noAssistant(), testTimeoutMs: 20_000, bugDraw: { bugIds: ORIGINAL_SIX } };
  let server: http.Server;
  let base: string;

  const api = async (method: string, url: string, body?: unknown, origin = base) => {
    const res = await fetch(origin + url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* event stream */ }
    return { status: res.status, json, text };
  };
  const stream = async (url: string) => {
    const r = await api("POST", url);
    if (r.json) return { status: r.status, error: r.json.error as string, result: null as any, output: "" };
    const events = r.text.trim().split("\n\n").map((b) => {
      const [e, d] = b.split("\n");
      return { event: e.replace("event: ", ""), data: JSON.parse(d.replace("data: ", "")) };
    });
    return {
      status: r.status, error: (events.find((e) => e.event === "error")?.data.message as string) ?? null,
      result: events.find((e) => e.event === "result")?.data, output: events.filter((e) => e.event === "output").map((e) => e.data.chunk).join(""),
    };
  };
  const run = (id: string) => stream(`/api/attempts/${id}/test-runs`);
  const finish = (id: string) => stream(`/api/attempts/${id}/finish`);
  const start = async () => (await api("POST", "/api/attempts", { challengeId: CHALLENGE })).json;
  const ws = (id: string) => path.join(root, id, "workspace");
  const fix = (id: string, ids: string[]) => {
    for (const b of ids) execFileSync("git", ["apply", "-R", "--whitespace=nowarn", path.join(challenge.dir, "bugs", b, "patch.diff")], { cwd: ws(id), env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(ws(id)) } });
  };
  const types = async (id: string) => (await store.readEvents(id)).map((e) => e.type);
  const tail = async (id: string, n: number) => (await types(id)).slice(-n);

  beforeAll(async () => {
    server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.close();
    await sandbox.cleanupOrphans();
  }, 60_000);

  it("records the bug-to-test mapping at start, and an older record falls back to the challenge", async () => {
    const a = await start();
    const rec = (await store.get(a.id))!;
    expect(rec.bugTests).toEqual(Object.fromEntries(bugs.map((b) => [b.id, b.tests])));
    const { bugTests: _gone, ...old } = rec;
    fs.writeFileSync(path.join(root, a.id, "meta", "attempt.json"), JSON.stringify(old));
    fix(a.id, [bugs[0].id]);
    const f = await finish(a.id);
    expect(f.result.status).toBe("scored");
    expect((await api("GET", `/api/attempts/${a.id}`)).json.fixedTickets).toEqual(["T1"]);
    await api("DELETE", `/api/attempts/${a.id}`);
  }, 120_000);

  describe("a normal finish", () => {
    let id = "";
    let finishingView: any;
    beforeAll(async () => {
      const a = await start();
      id = a.id;
      fix(id, [bugs[1].id, bugs[4].id]); // two fixes that were never run
      expect((await run(id)).result.score.passed).toBe(2); // one run so the log has a run before the fixed state
      fix(id, [bugs[2].id]); // a third fix, unscored when Finish is pressed
      const f = await finish(id);
      expect(f.status).toBe(200);
      finishingView = (await api("GET", `/api/attempts/${id}`)).json;
    }, 180_000);

    it("counts a fix that was not scored, and freezes the attempt", () => {
      expect(finishingView).toMatchObject({ status: "finishing", sandbox: "missing", score: { passed: 3, total: 6 }, finalRunPending: false, timeRanOut: false });
      expect(finishingView.fixedTickets).toEqual(["T2", "T3", "T5"]);
    });

    it("removes the sandbox and refuses saves, runs and browser events, while reads stay open", async () => {
      expect(await sandbox.status(id)).toBe("missing");
      const f = "src/app.ts";
      const before = fs.readFileSync(path.join(ws(id), f), "utf8");
      expect((await api("PUT", `/api/attempts/${id}/file?path=${f}`, { content: "x" })).status).toBe(409);
      expect(fs.readFileSync(path.join(ws(id), f), "utf8")).toBe(before);
      expect((await run(id)).status).toBe(409);
      expect((await api("POST", `/api/attempts/${id}/events`, { type: "file-open", data: { path: f } })).status).toBe(409);
      expect((await api("GET", `/api/attempts/${id}/file?path=${f}`)).status).toBe(200);
      expect((await api("GET", `/api/attempts/${id}/tree`)).status).toBe(200);
      expect((await finish(id)).status).toBe(409);
    });

    it("reveals nothing about where bugs are or how to fix them before the end", async () => {
      const surfaces = [JSON.stringify(finishingView), (await api("GET", `/api/attempts/${id}`)).text];
      const tree = (await api("GET", `/api/attempts/${id}/tree`)).text; // lists the workspace's files, as it always does
      for (const b of bugs) {
        for (const secret of [b.fix, b.category, b.id, ...b.tests, ...b.files]) {
          for (const s of surfaces) expect(s, secret).not.toContain(secret);
        }
        for (const secret of [b.fix, b.category, b.id, ...b.tests]) expect(tree, secret).not.toContain(secret);
      }
      const r = await api("GET", `/api/attempts/${id}/report`);
      expect(r.status).toBe(409);
      for (const b of bugs) expect(r.text).not.toContain(b.fix);
    });

    it("refuses an oversize answer, an unknown ticket and a non-text answer, and stores nothing", async () => {
      const bad = [
        { answers: { T2: "x".repeat(601) } },
        { answers: { T1: "T1 was not fixed" } },
        { answers: { T2: 42 } },
        { nonsense: true },
      ];
      for (const body of bad) expect((await api("POST", `/api/attempts/${id}/explanations`, body)).status, JSON.stringify(body).slice(0, 40)).toBe(400);
      expect(await types(id)).not.toContain("explain-submit");
      expect((await api("GET", `/api/attempts/${id}`)).json.status).toBe("finishing");
    });

    it("shows the same explain step again after a reload and a server restart", async () => {
      const second = createApp({ sandbox, store: new FsStore(root), assistant: noAssistant(), testTimeoutMs: 20_000, bugDraw: { bugIds: ORIGINAL_SIX } }).listen(0, "127.0.0.1");
      await new Promise((r) => second.once("listening", r));
      try {
        const v = (await api("GET", `/api/attempts/${id}`, undefined, `http://127.0.0.1:${(second.address() as AddressInfo).port}`)).json;
        expect(v.status).toBe("finishing");
        expect(v.fixedTickets).toEqual(finishingView.fixedTickets);
      } finally {
        second.close();
      }
    });

    it("ends with the report when the explanations are submitted, in the logged order", async () => {
      const answers = { T2: "The duplicate check was missing.", T3: "  existence check  " };
      const r = await api("POST", `/api/attempts/${id}/explanations`, { answers });
      expect(r.status).toBe(200);
      expect(r.json).toMatchObject({ status: "ended", outcome: "finished" });
      expect(await tail(id, 5)).toEqual(["finish", "test-run", "explain-submit", "report", "attempt-end"]);
      const ev = (await store.readEvents(id)).find((e) => e.type === "explain-submit")!;
      expect(ev.data.answers).toEqual({ T2: "The duplicate check was missing.", T3: "existence check" });
    });

    it("produces a report with the answers, both files, and the right areas", async () => {
      const r = (await api("GET", `/api/attempts/${id}/report`)).json;
      expect(fs.existsSync(path.join(root, id, "meta", "report.json"))).toBe(true);
      expect(fs.existsSync(path.join(root, id, "meta", "report.md"))).toBe(true);
      expect(r.outcome).toBe("finished");
      expect(r.finalScore).toMatchObject({ passed: 3, total: 6 });
      expect(r.tickets).toHaveLength(6);
      for (const [i, b] of bugs.entries()) {
        const t = r.tickets[i];
        expect(t).toMatchObject({ id: `T${i + 1}`, file: b.files.join(", "), category: b.category, fix: b.fix });
        expect(t.status).toBe([1, 2, 4].includes(i) ? "fixed" : "missed");
      }
      expect(r.tickets[1].explanation).toBe("The duplicate check was missing.");
      const area = (k: string) => r.areas.find((a: any) => a.key === k);
      expect(area("reproduce")).toMatchObject({ score: 3 }); // the first run came after 2 changed files
      expect(area("prompts").score).toBeNull();
      expect(area("explanation").score).toBeNull();
      expect(area("quality").score).toBe(4); // exact minimal fixes
      const md = fs.readFileSync(path.join(root, id, "meta", "report.md"), "utf8");
      for (const t of r.tickets) expect(md).toContain(t.fix);
    });

    it("refuses a second submission and leaves the report as it was", async () => {
      const before = fs.readFileSync(path.join(root, id, "meta", "report.json"), "utf8");
      expect((await api("POST", `/api/attempts/${id}/explanations`, { skip: true })).status).toBe(409);
      expect((await finish(id)).status).toBe(409);
      expect((await api("DELETE", `/api/attempts/${id}`)).status).toBe(409);
      expect(fs.readFileSync(path.join(root, id, "meta", "report.json"), "utf8")).toBe(before);
    });
  });

  it("goes straight to the report when nothing is fixed", async () => {
    const a = await start();
    const f = await finish(a.id);
    expect(f.result.score).toMatchObject({ passed: 0, total: 6 });
    const v = (await api("GET", `/api/attempts/${a.id}`)).json;
    expect(v).toMatchObject({ status: "ended", outcome: "finished" });
    expect(await tail(a.id, 4)).toEqual(["finish", "test-run", "report", "attempt-end"]);
    const r = (await api("GET", `/api/attempts/${a.id}/report`)).json;
    expect(r.band).toBe("needs work");
    expect(r.tickets.every((t: any) => t.status === "missed")).toBe(true);
    expect(r.notes.join(" ")).toMatch(/No explanations/);
  }, 120_000);

  it("an attempt recorded before bug pools (no seed) still opens, scores, finishes and reports", async () => {
    const a = await start();
    const recFile = path.join(root, a.id, "meta", "attempt.json");
    const rec = JSON.parse(fs.readFileSync(recFile, "utf8"));
    expect(Number.isInteger(rec.seed)).toBe(true);
    delete rec.seed;
    fs.writeFileSync(recFile, JSON.stringify(rec));
    expect((await store.get(a.id))!.seed).toBeUndefined();
    const v = (await api("GET", `/api/attempts/${a.id}`)).json;
    expect(v.tickets).toHaveLength(6);
    fix(a.id, [bugs[0].id]);
    expect((await run(a.id)).result.score).toMatchObject({ passed: 1, total: 6 });
    await finish(a.id);
    expect((await api("POST", `/api/attempts/${a.id}/explanations`, { skip: true })).json.status).toBe("ended");
    const r = (await api("GET", `/api/attempts/${a.id}/report`)).json;
    expect(r.tickets.filter((t: any) => t.status === "fixed")).toHaveLength(1);
  }, 120_000);

  it("can skip the explain step", async () => {
    const a = await start();
    fix(a.id, [bugs[0].id]);
    await finish(a.id);
    expect((await api("GET", `/api/attempts/${a.id}`)).json.fixedTickets).toEqual(["T1"]);
    expect((await api("POST", `/api/attempts/${a.id}/explanations`, { skip: true })).json.status).toBe("ended");
    const r = (await api("GET", `/api/attempts/${a.id}/report`)).json;
    expect(r.explanations.status).toBe("skipped");
    expect(r.tickets[0].explanation).toBeNull();
    expect(r.notes.join(" ")).toMatch(/skipped/);
  }, 120_000);

  it("refuses to finish while a test run is in progress and keeps the attempt active", async () => {
    const a = await start();
    const first = run(a.id);
    await new Promise((r) => setTimeout(r, 400));
    const second = await finish(a.id);
    expect(second.status).toBe(409);
    expect(second.error).toMatch(/in progress/);
    expect((await first).result.status).toBe("scored");
    expect((await api("GET", `/api/attempts/${a.id}`)).json.status).toBe("active");
    expect(await types(a.id)).not.toContain("finish");
    await api("DELETE", `/api/attempts/${a.id}`);
  }, 120_000);

  it("uses the last valid score when the final run cannot be scored", async () => {
    const a = await start();
    fix(a.id, [bugs[0].id]);
    expect((await run(a.id)).result.score.passed).toBe(1);
    const f = "src/utils/ids.ts";
    fs.appendFileSync(path.join(ws(a.id), f), "\nexport const broken = (;\n");
    const fin = await finish(a.id);
    expect(fin.result.status).toBe("errored");
    expect(fin.result.score).toMatchObject({ passed: 1, total: 6 });
    expect((await api("GET", `/api/attempts/${a.id}`)).json).toMatchObject({ status: "finishing", score: { passed: 1 }, fixedTickets: ["T1"] });
    await api("POST", `/api/attempts/${a.id}/explanations`, { skip: true });
    const r = (await api("GET", `/api/attempts/${a.id}/report`)).json;
    expect(r.finalRun).toMatchObject({ status: "errored" });
    expect(r.notes.join(" ")).toMatch(/final run could not be scored/);
    expect(r.finalScore.passed).toBe(1);
  }, 180_000);

  it("completes an interrupted final run on the next status request", async () => {
    const a = await start();
    fix(a.id, [bugs[3].id]);
    await sandbox.stop(a.id);
    // The state a crash during the final run leaves behind: frozen, finish logged, no final run.
    await store.update(a.id, { status: "finishing" });
    await store.appendEvent(a.id, "finish", { score: null });
    const first = (await api("GET", `/api/attempts/${a.id}`)).json;
    expect(first).toMatchObject({ status: "finishing", finalRunPending: true });
    let v: any = first;
    for (let i = 0; i < 60 && v.finalRunPending; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      v = (await api("GET", `/api/attempts/${a.id}`)).json;
    }
    expect(v).toMatchObject({ status: "finishing", finalRunPending: false, score: { passed: 1 }, fixedTickets: ["T4"] });
    // not run twice
    expect((await types(a.id)).filter((t) => t === "test-run")).toHaveLength(1);
    await api("DELETE", `/api/attempts/${a.id}`);
  }, 120_000);

  describe("abandoning", () => {
    it("ends at once with a report that says so, and no explain step", async () => {
      const a = await start();
      fix(a.id, [bugs[0].id]);
      expect((await run(a.id)).result.score.passed).toBe(1);
      const r = await api("DELETE", `/api/attempts/${a.id}`);
      expect(r.json).toMatchObject({ status: "ended", outcome: "abandoned", score: { passed: 1 }, sandbox: "missing" });
      expect(await tail(a.id, 3)).toEqual(["abandon", "report", "attempt-end"]);
      const rep = (await api("GET", `/api/attempts/${a.id}/report`)).json;
      expect(rep.outcome).toBe("abandoned");
      expect(rep.notes.join(" ")).toMatch(/abandoned/);
      expect(rep.tickets[0].status).toBe("fixed");
    }, 120_000);

    it("works from the explain step", async () => {
      const a = await start();
      fix(a.id, [bugs[0].id]);
      await finish(a.id);
      const r = await api("DELETE", `/api/attempts/${a.id}`);
      expect(r.json).toMatchObject({ status: "ended", outcome: "abandoned" });
      expect(await tail(a.id, 3)).toEqual(["abandon", "report", "attempt-end"]);
    }, 120_000);
  });

  describe("reports for attempts that ended before this change", () => {
    it("generates one on first request and keeps it", async () => {
      const a = await start();
      fix(a.id, [bugs[0].id]);
      await run(a.id);
      // as the earlier version ended it: status flipped, no outcome, no report
      await sandbox.stop(a.id);
      await store.update(a.id, { status: "ended", endedAt: new Date().toISOString() });
      expect(fs.existsSync(path.join(root, a.id, "meta", "report.json"))).toBe(false);
      const first = await api("GET", `/api/attempts/${a.id}/report`);
      expect(first.status).toBe(200);
      expect(first.json.tickets[0].status).toBe("fixed");
      expect(fs.existsSync(path.join(root, a.id, "meta", "report.json"))).toBe(true);
      expect((await api("GET", `/api/attempts/${a.id}/report`)).json.generatedAt).toBe(first.json.generatedAt);
    }, 120_000);

    it("marks areas that need the early history as not scored for a log that begins partway", async () => {
      const a = await start();
      fix(a.id, [bugs[0].id]);
      await run(a.id);
      await sandbox.stop(a.id);
      const rec = (await store.get(a.id))!;
      const { bugTests: _b, ...older } = rec;
      fs.writeFileSync(path.join(root, a.id, "meta", "attempt.json"), JSON.stringify({ ...older, status: "ended" }));
      // a log that starts partway: the start of the attempt is gone, a migration note leads, later events remain
      const evFile = path.join(root, a.id, "meta", "events.jsonl");
      const kept = fs.readFileSync(evFile, "utf8").split("\n").filter(Boolean).filter((l) => JSON.parse(l).type !== "attempt-start");
      fs.writeFileSync(evFile, [JSON.stringify({ seq: 0, ts: "2026-01-01T00:00:00.000Z", type: "migrated", data: {} }), ...kept].join("\n") + "\n");
      const r = (await api("GET", `/api/attempts/${a.id}/report`)).json;
      const score = (k: string) => r.areas.find((x: any) => x.key === k);
      for (const k of ["reproduce", "breakdown", "discipline", "time"]) expect(score(k)).toMatchObject({ score: null });
      expect(score("quality").score).not.toBeNull(); // the final diff and a scored run are still there
      expect(r.tickets[0].status).toBe("fixed");
      expect(r.notes.join(" ")).toMatch(/partway/);
    }, 120_000);

    it("shows tickets as not known when the log holds no test results at all", async () => {
      const a = await start();
      await sandbox.stop(a.id);
      const rec = (await store.get(a.id))!;
      fs.writeFileSync(path.join(root, a.id, "meta", "attempt.json"), JSON.stringify({ ...rec, status: "ended", lastScore: { passed: 3, total: 6, regressions: [] } }));
      fs.rmSync(path.join(root, a.id, "meta", "events.jsonl"));
      const r = (await api("GET", `/api/attempts/${a.id}/report`)).json;
      expect(r.tickets.every((t: any) => t.status === "unknown")).toBe(true);
      expect(r.areas.find((x: any) => x.key === "quality")).toMatchObject({ score: null });
      expect(r.finalScore.passed).toBe(3);
      expect(r.band).toBe("borderline");
    }, 60_000);
  });

  it("includes every bug's file, kind and fix in the report of an ended attempt", async () => {
    const a = await start();
    await api("DELETE", `/api/attempts/${a.id}`);
    const r = (await api("GET", `/api/attempts/${a.id}/report`)).json;
    for (const [i, b] of bugs.entries()) expect(r.tickets[i]).toMatchObject({ file: b.files.join(", "), category: b.category, fix: b.fix, status: "missed" });
  }, 60_000);

  it("regenerating the report from stored data gives the same report apart from its generation time", async () => {
    const a = await start();
    fix(a.id, [bugs[0].id, bugs[1].id]);
    await run(a.id);
    await finish(a.id);
    await api("POST", `/api/attempts/${a.id}/explanations`, { answers: { T1: "one", T2: "two" } });
    const rec = (await store.get(a.id))!;
    const first = (await api("GET", `/api/attempts/${a.id}/report`)).json;
    const again = await regenerateReport(deps, rec, challenge);
    const { generatedAt: _x, ...a1 } = first;
    const { generatedAt: _y, ...a2 } = JSON.parse(JSON.stringify(again));
    expect(a2).toEqual(a1);
  }, 120_000);

  it("keeps the report out of the file API", async () => {
    const a = await start();
    await api("DELETE", `/api/attempts/${a.id}`);
    for (const p of ["../meta/report.json", "meta/report.json", "report.json"]) {
      expect((await api("GET", `/api/attempts/${a.id}/file?path=${encodeURIComponent(p)}`)).status, p).toBeGreaterThanOrEqual(400);
    }
  }, 60_000);

  it("rejects a report request for an active attempt and sends no answers", async () => {
    const a = await start();
    const r = await api("GET", `/api/attempts/${a.id}/report`);
    expect(r.status).toBe(409);
    for (const b of bugs) expect(r.text).not.toContain(b.fix);
    await api("DELETE", `/api/attempts/${a.id}`);
  }, 60_000);
});

describe.skipIf(!dockerReady)("finishing when time runs out (needs Docker)", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-timeup-")));
  const sandbox = testSandbox();
  const store = new FsStore(root);
  const timed: Template = {
    id: "timed", name: "Timed round", summary: "For tests.", mode: "bugfix", timeLimitMin: 60,
    assistant: { enabled: false, locked: false, style: "guide", fallibleRate: 0 },
  };
  const deps: Deps = { sandbox, store, assistant: noAssistant(), testTimeoutMs: 20_000, bugDraw: { bugIds: ORIGINAL_SIX }, templates: [timed] };
  let server: http.Server;
  let base: string;
  const realNow = clock.now;

  beforeAll(async () => {
    server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    clock.now = realNow;
    server.close();
    await sandbox.cleanupOrphans();
  }, 60_000);

  it("lets a running test run complete, then finishes with the final run and the explain step", async () => {
    const t0 = Date.now();
    clock.now = () => t0;
    const a = (await (await fetch(`${base}/api/attempts`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challengeId: CHALLENGE, templateId: "timed" }),
    })).json()) as any;
    // Fix one bug so there is something to explain.
    const ws = path.join(root, a.id, "workspace");
    execFileSync("git", ["apply", "-R", "--whitespace=nowarn", path.join(challenge.dir, "bugs", ORIGINAL_SIX[0], "patch.diff")], {
      cwd: ws, env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(ws) },
    });
    // A test run starts, and the deadline passes while it runs.
    const run = fetch(`${base}/api/attempts/${a.id}/test-runs`, { method: "POST" }).then((r) => r.text());
    while (!isRunning(a.id)) await new Promise((r) => setTimeout(r, 20));
    clock.now = () => t0 + 61 * 60_000;
    await finishForTimeUp(deps, a.id);
    expect(await run).toMatch(/event: result/);
    const events = await store.readEvents(a.id);
    const types = events.map((e) => e.type);
    const finishAt = types.indexOf("finish");
    // The candidate's run is recorded before the finish, the final run after it.
    expect(types.slice(0, finishAt)).toContain("test-run");
    expect(types.slice(finishAt)).toContain("test-run");
    expect(events[finishAt].data.trigger).toBe("time-up");
    const view = (await (await fetch(`${base}/api/attempts/${a.id}`)).json()) as any;
    expect(view).toMatchObject({ status: "finishing", finalRunPending: false, secondsLeft: null, fixedTickets: ["T1"], timeRanOut: true });
    // The page did not stream the final run; it asks for its result.
    const { finalRun } = (await (await fetch(`${base}/api/attempts/${a.id}/final-run`)).json()) as any;
    expect(finalRun.result).toMatchObject({ type: "result", status: "scored", score: view.score });
    expect(finalRun.result.tests.length).toBeGreaterThan(0);
    expect(finalRun.output).not.toBe("");
    // The explain step is not timed: explanations are still accepted.
    const ended = await fetch(`${base}/api/attempts/${a.id}/explanations`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ skip: true }),
    });
    expect(ended.status).toBe(200);
    const report = (await (await fetch(`${base}/api/attempts/${a.id}/report`)).json()) as any;
    expect(report.notes.join(" ")).toMatch(/time ran out/);
  }, 120_000);
});
