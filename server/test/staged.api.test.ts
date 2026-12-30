import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { listFilesTool, readFileTool, searchTool } from "../src/assistant/tools.js";
import { startAttempt, type Deps } from "../src/attempts.js";
import { loadChallenge, type Challenge } from "../src/challenges.js";
import { clock } from "../src/clock.js";
import { config } from "../src/config.js";
import { finishForTimeUp } from "../src/finish.js";
import { listFiles } from "../src/protected.js";
import { runTests, type RunEvent } from "../src/runner.js";
import type { Sandbox } from "../src/sandbox/Sandbox.js";
import { addStageToBaseline, loadStage, stageFiles, stageTask } from "../src/stages.js";
import { FsStore } from "../src/store/FsStore.js";
import type { AttemptRecord } from "../src/store/Store.js";
import { fakeAssistant, stubSandbox } from "./helpers.js";

// The staged round through the API, on the 3-stage example. The sandbox is scripted: a run
// reports every test in the test files it was given as passed, except those in `failing`.
// staged.integration.test.ts plays the Maze Solver in real sandboxes.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-staged-")));
const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-outside-")));
const savedDir = config.challengesDir;
const BASE = "tests.test_base test_one_word";

// Every attempt copies a repository and runs git; on a busy computer that takes a while.
vi.setConfig({ testTimeout: 30_000 });

let failing: string[] = [];
let outcome: "report" | "no-report" | "timeout" = "report";
let duringRun: () => void = () => {};
/** How long Docker takes to say it is there. */
let dockerDelayMs = 0;
const sandbox: Sandbox = {
  ...stubSandbox(),
  available: async () => {
    if (dockerDelayMs) await new Promise((r) => setTimeout(r, dockerDelayMs));
    return { engine: true, image: "current", todo: null };
  },
  runOnce: async (spec) => {
    duringRun();
    if (outcome === "timeout") return { exitCode: 137, timedOut: true, output: "" };
    if (outcome === "report") {
      const names = [BASE, ...[1, 2, 3].filter((n) => fs.existsSync(path.join(spec.workDir, `tests/test_stage_${n}.py`))).flatMap((n) => loadStage(challenge, n).tests)];
      const cases = names.map((name) => {
        const [cls, test] = name.split(" ");
        return `<testcase classname="${cls}" name="${test}" time="0">${failing.includes(name) ? '<failure message="no">no</failure>' : ""}</testcase>`;
      });
      fs.writeFileSync(path.join(spec.outDir, "junit.xml"), `<testsuites><testsuite name="pytest" tests="${names.length}">${cases.join("")}</testsuite></testsuites>`);
    }
    return { exitCode: 0, timedOut: false, output: "" };
  },
};

let challenge: Challenge;
let deps: Deps;
let server: http.Server;
let base: string;
/** Every response body since the test began. */
let seen: string[] = [];

async function listen(): Promise<void> {
  server?.close();
  deps = { sandbox, store: new FsStore(root), assistant: fakeAssistant() };
  server = createApp(deps).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
/** A new store is what a restarted server has: nothing remembered, everything on disk. */
const restart = listen;

const api = async (method: string, url: string, body?: unknown): Promise<{ status: number; body: any; text: string }> => {
  const res = await fetch(`${base}/api${url}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  seen.push(text);
  return { status: res.status, text, body: text.startsWith("{") ? JSON.parse(text) : null };
};
const start = async (extra: object = {}) => {
  const r = await api("POST", "/attempts", { challengeId: "word-tools", assistant: { enabled: false }, ...extra });
  expect(r.status, r.text).toBe(201);
  return r.body;
};
const status = async (id: string) => (await api("GET", `/attempts/${id}`)).body;
const resultOf = (text: string) => JSON.parse(text.trim().split("\n\n").at(-1)!.split("\n").find((l) => l.startsWith("data: "))!.slice(6));
const run = async (id: string, fail: string[] = []) => {
  failing = fail;
  return resultOf((await api("POST", `/attempts/${id}/test-runs`)).text);
};
const at = (id: string, ...p: string[]) => path.join(root, id, ...p);
const events = (id: string) => deps.store.readEvents(id);
const types = async (id: string) => (await events(id)).map((e) => e.type);
const stageFilesIn = (dir: string) => listFiles(dir).filter((f) => /stage[-_]\d/.test(f));
const upTo = (n: number) => [...Array(n)].flatMap((_, i) => [`tasks/stage-${i + 1}.md`]).concat([...Array(n)].map((_, i) => `tests/test_stage_${i + 1}.py`));
const T = (n: number, i = 0) => loadStage(challenge, n).tests[i];

beforeAll(async () => {
  config.challengesDir = path.join(import.meta.dirname, "fixtures/staged");
  challenge = loadChallenge("word-tools")!;
  await listen();
});
beforeEach(() => {
  failing = [];
  outcome = "report";
  duringRun = () => {};
  dockerDelayMs = 0;
  seen = [];
});
afterEach(() => {
  clock.now = () => Date.now();
  vi.restoreAllMocks();
});
afterAll(() => {
  config.challengesDir = savedDir;
  server?.close();
  for (const d of [root, outside]) fs.rmSync(d, { recursive: true, force: true });
});

describe("starting a staged round", () => {
  it("shows stage 1 only and says how many stages there are", async () => {
    const a = await start();
    expect(a).toMatchObject({ status: "active", score: null, bugCount: 0, tickets: [], timeLimitMin: 45 });
    expect(a.stages).toEqual({ total: 3, unlocked: [{ number: 1, title: "Count the words", task: stageTask(challenge, 1), passed: false }] });
    expect(stageFilesIn(at(a.id, "workspace"))).toEqual(upTo(1));
    expect(stageFilesIn(at(a.id, "baseline"))).toEqual(upTo(1));
    const log = await events(a.id);
    expect(log.map((e) => e.type)).toEqual(["attempt-start"]);
    expect(log[0].data).toMatchObject({ challengeId: "word-tools", bugCount: 0, stageCount: 3 });
    expect((await deps.store.get(a.id))!.stages).toEqual({
      ids: challenge.stages, tests: Object.fromEntries(challenge.stages.map((id, i) => [id, loadStage(challenge, i + 1).tests])), unlocked: 1, passed: [],
    });
  });

  it("with the staged template has its 45-minute deadline", async () => {
    const now = Date.now();
    clock.now = () => now;
    const a = await start({ assistant: undefined, templateId: "staged-build" });
    expect(a).toMatchObject({ template: { id: "staged-build" }, timeLimitMin: 45, secondsLeft: 45 * 60 });
  });

  it("free practice fits, and a bug-fix template is refused with nothing created", async () => {
    await start({ assistant: undefined, templateId: "free-practice" });
    const before = fs.readdirSync(root).sort();
    const r = await api("POST", "/attempts", { challengeId: "word-tools", templateId: "bugfix-open-assistant" });
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("bugfix challenges, and this challenge is staged");
    expect(fs.readdirSync(root).sort()).toEqual(before);
  });

  it("the staged template is refused for a bug-fix challenge", async () => {
    config.challengesDir = savedDir;
    try {
      const before = fs.readdirSync(root).sort();
      const r = await api("POST", "/attempts", { challengeId: "movie-watchlist", templateId: "staged-build" });
      expect(r.status).toBe(400);
      expect(r.body.error).toContain("staged challenges, and this challenge is bugfix");
      expect(fs.readdirSync(root).sort()).toEqual(before);
    } finally {
      config.challengesDir = path.join(import.meta.dirname, "fixtures/staged");
    }
  });
});

describe("unlocking", () => {
  it("passing stage 1 unlocks stage 2, for the candidate and for later runs", async () => {
    const { id } = await start();
    const untouched = fs.readFileSync(at(id, "baseline/words/text.py"), "utf8");
    const first = await run(id, loadStage(challenge, 1).tests);
    expect(first).toMatchObject({ status: "scored", score: { passed: 0, total: 3, regressions: [] }, unlocked: null });

    const r = await run(id);
    expect(r).toMatchObject({ status: "scored", score: { passed: 1, total: 3, regressions: [] }, unlocked: { number: 2, title: "Longest word" }, message: null });
    expect(stageFilesIn(at(id, "workspace"))).toEqual(upTo(2));
    expect(stageFilesIn(at(id, "baseline"))).toEqual(upTo(2));
    expect(fs.statSync(at(id, "baseline/tests/test_stage_2.py")).mode & 0o222).toBe(0);
    expect(fs.readFileSync(at(id, "baseline/words/text.py"), "utf8")).toBe(untouched);
    expect(fs.existsSync(at(id, "baseline.adding"))).toBe(false);
    const a = await status(id);
    expect(a.score).toEqual({ passed: 1, total: 3, regressions: [] });
    expect(a.stages.unlocked.map((s: any) => [s.number, s.passed])).toEqual([[1, true], [2, false]]);
    expect(a.stages.unlocked[1].task).toBe(stageTask(challenge, 2));

    const log = await events(id);
    expect(log.map((e) => e.type)).toEqual(["attempt-start", "test-run", "test-run", "stage-unlock"]);
    expect(log[3].data).toEqual({ stage: 2, title: "Longest word", run: 2, files: ["tasks/stage-2.md", "tests/test_stage_2.py"] });
    expect(log[2].data.changedFiles).toEqual([]);

    const next = await run(id, [T(2)]);
    expect(next.tests.map((t: any) => t.name)).toContain(T(2));
    expect(next).toMatchObject({ score: { passed: 1, total: 3, regressions: [] }, unlocked: null, protectedChanges: [] });
    expect((await events(id)).at(-1)!.data.changedFiles).toEqual([]); // the lab's files are not the candidate's change
  });

  it("goes one stage a run, and the last stage unlocks nothing further", async () => {
    const { id } = await start();
    expect((await run(id)).unlocked).toEqual({ number: 2, title: "Longest word" });
    expect((await run(id)).unlocked).toEqual({ number: 3, title: "Ignored words" });
    for (let i = 0; i < 2; i++) expect(await run(id)).toMatchObject({ score: { passed: 3, total: 3, regressions: [] }, unlocked: null });
    expect((await types(id)).filter((t) => t === "stage-unlock")).toHaveLength(2);
  });

  it("a broken earlier stage or base test blocks it and is a regression", async () => {
    const { id } = await start();
    await run(id);
    expect(await run(id, [T(1)])).toMatchObject({ score: { passed: 1, total: 3, regressions: [T(1)] }, unlocked: null });
    expect(await run(id, [BASE])).toMatchObject({ score: { passed: 2, total: 3, regressions: [BASE] }, unlocked: null });
    expect((await status(id)).stages.unlocked).toHaveLength(2);
  });

  it("an unlocked stage stays unlocked when a later run fails", async () => {
    const { id } = await start();
    await run(id);
    await run(id);
    expect((await run(id, [T(1), T(3)])).score).toEqual({ passed: 1, total: 3, regressions: [T(1)] });
    const a = await status(id);
    expect(a.stages.unlocked.map((s: any) => s.passed)).toEqual([false, true, false]);
    expect(stageFilesIn(at(id, "workspace"))).toEqual(upTo(3));
  });

  it.each(["no-report", "timeout"] as const)("a run with no usable results (%s) unlocks nothing", async (kind) => {
    const { id } = await start();
    outcome = kind;
    expect(await run(id)).toMatchObject({ status: kind === "timeout" ? "timeout" : "errored", score: null, unlocked: null });
    expect((await status(id)).stages.unlocked).toHaveLength(1);
    expect(stageFilesIn(at(id, "baseline"))).toEqual(upTo(1));
  });

  it("the final run counts a passed stage and unlocks nothing", async () => {
    const { id } = await start();
    const r = resultOf((await api("POST", `/attempts/${id}/finish`)).text);
    expect(r).toMatchObject({ status: "scored", score: { passed: 1, total: 3 }, unlocked: null });
    const a = await status(id);
    expect(a.stages.unlocked.map((s: any) => [s.number, s.passed])).toEqual([[1, true]]);
    for (const dir of ["workspace", "baseline"]) expect(stageFilesIn(at(id, dir))).toEqual(upTo(1));
    expect(await types(id)).not.toContain("stage-unlock");
  });

  it("a run that ends after the deadline counts and unlocks nothing", async () => {
    const { id } = await start({ assistant: undefined, templateId: "staged-build" });
    duringRun = () => {
      const late = Date.now() + 46 * 60_000;
      clock.now = () => late;
    };
    expect(await run(id)).toMatchObject({ status: "scored", score: { passed: 1, total: 3 }, unlocked: null });
    expect(stageFilesIn(at(id, "baseline"))).toEqual(upTo(1));
    expect(await types(id)).not.toContain("stage-unlock");
  });

  it("a run that began with an outdated record does not lock a stage again", async () => {
    const { id } = await start();
    const old = (await deps.store.get(id))!;
    await run(id);
    failing = [T(2)];
    const out: RunEvent[] = [];
    await runTests(deps, old, challenge, (e) => out.push(e));
    expect(out.at(-1)).toMatchObject({ score: { passed: 1, total: 3, regressions: [] } });
    expect((await deps.store.get(id))!.stages!.unlocked).toBe(2);
  });

  it("two runs asked for at once, while Docker is slow to answer, are one run and one unlock", async () => {
    const { id } = await start();
    dockerDelayMs = 200;
    const both = await Promise.all([1, 2].map(() => api("POST", `/attempts/${id}/test-runs`)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await types(id)).toEqual(["attempt-start", "test-run", "stage-unlock"]);
    expect((await run(id)).unlocked).toEqual({ number: 3, title: "Ignored words" }); // and the next run is free to start
  });

  it("a stage that cannot be unlocked keeps the run's result, and the next run tries again", async () => {
    const { id } = await start();
    const real = deps.store.update.bind(deps.store);
    const update = vi.spyOn(deps.store, "update").mockImplementation(async (i, patch) => {
      if (patch.stages?.unlocked === 2) throw new Error("disk full");
      return real(i, patch);
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await run(id)).toMatchObject({ status: "scored", score: { passed: 1, total: 3 }, unlocked: null, message: "The next stage could not be added. Run the tests again." });
    update.mockRestore();
    expect((await status(id)).stages.unlocked).toHaveLength(1);
    expect(stageFilesIn(at(id, "baseline"))).toEqual(upTo(1)); // what was added is gone again
    expect((await run(id)).unlocked).toEqual({ number: 2, title: "Longest word" });
  });
});

describe("a workspace the candidate has rearranged", () => {
  it("a test folder replaced by a link: nothing is written at its target, and the stage unlocks", async () => {
    const { id } = await start();
    fs.writeFileSync(path.join(outside, "test_stage_2.py"), "mine");
    fs.rmSync(at(id, "workspace/tests"), { recursive: true });
    fs.symlinkSync(outside, at(id, "workspace/tests"));
    expect((await run(id)).unlocked).toMatchObject({ number: 2 });
    expect(fs.readdirSync(outside)).toEqual(["test_stage_2.py"]);
    expect(fs.readFileSync(path.join(outside, "test_stage_2.py"), "utf8")).toBe("mine");
    expect(fs.lstatSync(at(id, "workspace/tests")).isDirectory()).toBe(true);
    expect(fs.existsSync(at(id, "workspace/tests/test_stage_2.py"))).toBe(true);
    expect((await run(id, [T(2)])).tests.map((t: any) => t.name)).toEqual(expect.arrayContaining([T(1), T(2)]));
  });

  it("a file of the candidate's at the new test file's path is replaced", async () => {
    const { id } = await start();
    fs.writeFileSync(at(id, "workspace/tests/test_stage_2.py"), "def test_mine(): pass\n");
    await run(id);
    expect(fs.readFileSync(at(id, "workspace/tests/test_stage_2.py"))).toEqual(fs.readFileSync(at(id, "baseline/tests/test_stage_2.py")));
  });

  it("a workspace that cannot be written to loses neither the unlock nor the result", async () => {
    const { id } = await start();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fs.chmodSync(at(id, "workspace/tests"), 0o555);
    try {
      expect(await run(id)).toMatchObject({ status: "scored", unlocked: { number: 2 } });
      expect(fs.existsSync(at(id, "workspace/tests/test_stage_2.py"))).toBe(false);
      expect((await status(id)).stages.unlocked).toHaveLength(2);
      expect((await run(id, [T(2)])).tests.map((t: any) => t.name)).toContain(T(2));
    } finally {
      fs.chmodSync(at(id, "workspace/tests"), 0o755);
    }
  });
});

describe("the final run, for a page that did not stream it", () => {
  const finalRun = async (id: string) => (await api("GET", `/attempts/${id}/final-run`)).body.finalRun;
  const timeUp = async (id: string) => {
    const late = Date.now() + 46 * 60_000;
    clock.now = () => late;
    await finishForTimeUp(deps, id);
  };

  it("is the run made at the deadline, not the one before it", async () => {
    const { id } = await start({ assistant: undefined, templateId: "staged-build" });
    const before = await run(id); // unlocks stage 2, whose tests this run did not have
    expect(before.tests.map((t: any) => t.name)).not.toContain(T(2));
    expect(await finalRun(id)).toBeNull(); // still active
    failing = [T(2)];
    await timeUp(id);
    const { result, output } = await finalRun(id);
    expect(result).toMatchObject({ status: "scored", score: { passed: 1, total: 3 }, unlocked: null });
    expect(result.tests.find((t: any) => t.name === T(2))).toMatchObject({ status: "failed", message: expect.stringContaining("no") });
    expect(output).toBe("");
    // The same after a restart, and once the attempt has ended.
    await restart();
    expect((await finalRun(id)).result).toEqual(result);
    await api("POST", `/attempts/${id}/explanations`, { skip: true });
    expect((await status(id)).status).toBe("ended");
    expect((await finalRun(id)).result).toEqual(result);
  });

  it("is the same result a Finish streamed", async () => {
    const { id } = await start();
    const streamed = resultOf((await api("POST", `/attempts/${id}/finish`)).text);
    expect((await finalRun(id)).result).toEqual(streamed);
  });

  it("says why when the final run could not be scored", async () => {
    const { id } = await start({ assistant: undefined, templateId: "staged-build" });
    outcome = "timeout";
    await timeUp(id);
    expect((await finalRun(id)).result).toMatchObject({ status: "timeout", tests: [], message: expect.stringContaining("stopped after") });
  });

  it("is null after an abandon, and when its result was not kept", async () => {
    const a = await start();
    await run(a.id);
    await api("DELETE", `/attempts/${a.id}`);
    expect((await status(a.id)).outcome).toBe("abandoned");
    expect(await finalRun(a.id)).toBeNull();
    const b = await start();
    await api("POST", `/attempts/${b.id}/finish`);
    fs.rmSync(at(b.id, "meta/runs/1/result.json"));
    expect(await finalRun(b.id)).toBeNull();
    expect((await api("GET", "/attempts/nosuchattempt/final-run")).status).toBe(404);
  });
});

describe("a server that stopped while a stage was unlocking", () => {
  const record = async (id: string, patch: Partial<NonNullable<AttemptRecord["stages"]>>) => {
    const rec = (await deps.store.get(id))!;
    await deps.store.update(id, { stages: { ...rec.stages!, ...patch } });
  };

  it("after the baseline: the stage is still locked, and its files are gone again", async () => {
    const { id } = await start();
    addStageToBaseline(challenge, 2, at(id, "baseline"));
    await restart();
    expect((await status(id)).stages.unlocked).toHaveLength(1);
    expect(stageFilesIn(at(id, "baseline"))).toEqual(upTo(1));
    expect((await run(id)).unlocked).toMatchObject({ number: 2 });
  });

  it("after the baseline, when the round's time then runs out: the final run has no locked tests", async () => {
    const rec = await startAttempt(deps, "word-tools", undefined, "staged-build");
    addStageToBaseline(challenge, 2, at(rec.id, "baseline"));
    await restart();
    const late = Date.now() + 46 * 60_000;
    clock.now = () => late;
    failing = [T(2)];
    await finishForTimeUp(deps, rec.id);
    const last = (await events(rec.id)).filter((e) => e.type === "test-run").at(-1)!;
    expect(last.data.score).toEqual({ passed: 1, total: 3, regressions: [] });
    expect(JSON.stringify(last.data)).not.toContain("test_stage_2");
    // Nor does the result the page asks for.
    const final = await api("GET", `/attempts/${rec.id}/final-run`);
    expect(final.body.finalRun.result.score).toEqual(last.data.score);
    expect(final.text).not.toMatch(/stage[-_]2/);
  });

  it.each([["the record", false], ["the workspace", true]])("after %s: the unlock is completed, once", async (_step, placed) => {
    const { id } = await start();
    addStageToBaseline(challenge, 2, at(id, "baseline"));
    await record(id, { unlocked: 2, passed: ["word-count"] });
    if (placed) for (const f of stageFiles(challenge, 2)) fs.writeFileSync(at(id, "workspace", f.path), f.content);
    fs.mkdirSync(at(id, "meta/runs/1"), { recursive: true });
    await restart();
    const views = await Promise.all([status(id), status(id), status(id)]);
    for (const v of views) expect(v.stages.unlocked.map((s: any) => s.passed)).toEqual([true, false]);
    expect(stageFilesIn(at(id, "workspace"))).toEqual(upTo(2));
    expect(await types(id)).toEqual(["attempt-start", "stage-unlock"]);
    expect((await events(id))[1].data).toMatchObject({ stage: 2, run: 1 });
    await restart();
    await status(id);
    expect(await types(id)).toEqual(["attempt-start", "stage-unlock"]);
  });

  it("after everything: the round goes on with the same stages", async () => {
    const { id } = await start();
    await run(id);
    await run(id);
    fs.rmSync(at(id, "workspace/tests/test_stage_3.py")); // the candidate's own doing: not put back
    await restart();
    expect((await status(id)).stages.unlocked).toHaveLength(3);
    expect(fs.existsSync(at(id, "workspace/tests/test_stage_3.py"))).toBe(false);
    expect((await run(id, [T(3)])).tests.map((t: any) => t.name)).toEqual(expect.arrayContaining([T(1), T(2), T(3)]));
  });

  it("a missing baseline is rebuilt with the unlocked stages", async () => {
    const { id } = await start();
    await run(id);
    fs.rmSync(at(id, "baseline"), { recursive: true });
    await restart();
    await status(id);
    expect(stageFilesIn(at(id, "baseline"))).toEqual(upTo(2));
  });
});

describe("explaining and the report", () => {
  const finish = async (id: string, fail: string[] = []) => {
    failing = fail;
    return resultOf((await api("POST", `/attempts/${id}/finish`)).text);
  };
  const explain = (id: string, body: unknown) => api("POST", `/attempts/${id}/explanations`, body);

  it("asks about the passed stages only, and the report has the answers", async () => {
    const { id } = await start();
    await run(id);
    await run(id);
    await finish(id, [T(3)]);
    const a = await status(id);
    expect(a).toMatchObject({ status: "finishing", finalRunPending: false, fixedTickets: [] });
    expect(a.stages.unlocked.filter((s: any) => s.passed).map((s: any) => s.number)).toEqual([1, 2]);

    for (const [answers, message] of [
      [{ S3: "x" }, /S3 is not a stage that was passed/], [{ T1: "x" }, /T1 is not a stage/], [{ S1: "x".repeat(601) }, /longer than 600/], [{ S1: 5 }, /must be text/],
    ] as const) {
      const r = await explain(id, { answers });
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(message);
    }
    expect((await explain(id, { answers: { S1: " Split on any whitespace. ", S2: "" } })).status).toBe(200);
    const r = (await api("GET", `/attempts/${id}/report`)).body;
    expect(r).toMatchObject({ rulesVersion: 5, outcome: "finished", finalScore: { passed: 2, total: 3 }, tickets: [], explanations: { status: "submitted", answered: 1 } });
    const one = (n: number, st: string, explanation: string | null) => {
      const s = loadStage(challenge, n);
      return { number: n, status: st, title: s.title, task: stageTask(challenge, n), approach: s.approach, explanation };
    };
    expect(r.stages).toEqual([one(1, "passed", "Split on any whitespace."), one(2, "passed", null), one(3, "not passed", null)]);
    const runs = (await events(id)).filter((e) => e.type === "test-run").map((e) => e.seq);
    expect(r.links).toMatchObject({ tickets: {}, stages: { S1: runs[0], S2: runs[1], S3: null } });
  });

  it("a stage not reached is a number and nothing more, in both forms", async () => {
    const { id } = await start();
    await run(id);
    await finish(id, [T(2)]);
    await explain(id, { skip: true });
    const r = (await api("GET", `/attempts/${id}/report`)).body;
    expect(r.stages[2]).toEqual({ number: 3, status: "not reached" });
    expect(r.explanations.status).toBe("skipped");
    const md = fs.readFileSync(at(id, "meta/report.md"), "utf8");
    expect(md).toContain("### Stage 3: not reached\n");
    const { title, approach } = loadStage(challenge, 3);
    for (const s of [title, approach, "ignored-words"]) expect(JSON.stringify(r) + md).not.toContain(s);
    expect(JSON.stringify(r) + md).not.toMatch(/\bbugs?\b/i);
  });

  it("with no stage passed there is nothing to explain: the report comes at once", async () => {
    const { id } = await start();
    await finish(id, [T(1)]);
    expect(await status(id)).toMatchObject({ status: "ended", outcome: "finished" });
    const r = (await api("GET", `/attempts/${id}/report`)).body;
    expect(r.stages.map((s: any) => s.status)).toEqual(["not passed", "not reached", "not reached"]);
    expect(r.band).toBe("needs work");
  });

  it("a final run that could not be scored: the last scored run decides what is asked", async () => {
    const { id } = await start();
    await run(id);
    outcome = "no-report";
    await finish(id);
    expect(await status(id)).toMatchObject({ status: "finishing" });
    expect((await explain(id, { answers: { S1: "ok" } })).status).toBe(200);
    expect((await api("GET", `/attempts/${id}/report`)).body.stages[0]).toMatchObject({ status: "passed", explanation: "ok" });
  });

  it("an attempt ended without finishing has a report of its stages", async () => {
    const { id } = await start();
    await run(id);
    expect((await api("DELETE", `/attempts/${id}`)).status).toBe(200);
    expect((await api("GET", `/attempts/${id}/report`)).body.stages.map((s: any) => s.status)).toEqual(["passed", "not passed", "not reached"]);
  });

  it("scores the candidate's own files: a new module and a new test cost nothing", async () => {
    const { id } = await start();
    fs.writeFileSync(at(id, "workspace/words/split.py"), "def split(text):\n    return text.split()\n");
    fs.writeFileSync(at(id, "workspace/tests/test_mine.py"), "def test_mine():\n    assert True\n");
    await run(id);
    await finish(id, [T(2)]);
    await explain(id, { skip: true });
    const { signals } = (await api("GET", `/attempts/${id}/report`)).body;
    expect(signals).toMatchObject({ round: "staged", changedLines: 2, minimalFixLines: 2, unrelatedFiles: [], protectedTouched: [] });
  });
});

describe("the replay of a staged round", () => {
  it("a stage's file does not exist before the unlock, and is not the candidate's change after it", async () => {
    const { id } = await start();
    await run(id);
    await api("DELETE", `/attempts/${id}`);
    const steps = (await api("GET", `/attempts/${id}/replay`)).body.steps;
    const unlock = steps.find((s: any) => s.kind === "stage");
    expect(unlock).toMatchObject({ label: "Unlocked stage 2: Longest word", data: { stage: 2, run: 1, files: ["tasks/stage-2.md", "tests/test_stage_2.py"] } });
    for (const p of unlock.data.files) {
      const read = (n: number) => api("GET", `/attempts/${id}/replay/file?at=${n}&path=${encodeURIComponent(p)}`);
      expect(await read(unlock.seq - 1)).toMatchObject({ status: 404, body: { error: "file not found" } });
      const now = await read(unlock.seq);
      expect(now.body).toMatchObject({ change: "unchanged", since: null, content: stageFiles(challenge, 2).find((f) => f.path === p)!.content.toString() });
    }
    // Stage 1 was there from the start.
    expect((await api("GET", `/attempts/${id}/replay/file?at=1&path=tasks/stage-1.md`)).status).toBe(200);
    for (const s of steps) expect((await api("GET", `/attempts/${id}/replay/files?at=${s.seq}`)).body.files).toEqual([]);
  });

  it("a file of the candidate's at that path is theirs until the unlock replaces it", async () => {
    const { id } = await start();
    fs.writeFileSync(at(id, "workspace/tests/test_stage_2.py"), "mine = 1\n");
    await run(id);
    await api("DELETE", `/attempts/${id}`);
    const unlock = (await events(id)).find((e) => e.type === "stage-unlock")!.seq;
    const files = async (n: number) => (await api("GET", `/attempts/${id}/replay/files?at=${n}`)).body.files;
    const read = async (n: number) => (await api("GET", `/attempts/${id}/replay/file?at=${n}&path=tests/test_stage_2.py`)).body;
    expect(await files(unlock - 1)).toMatchObject([{ path: "tests/test_stage_2.py", change: "added" }]);
    expect(await read(unlock - 1)).toMatchObject({ change: "added", content: "mine = 1\n" });
    expect(await files(unlock)).toEqual([]);
    expect((await read(unlock)).content).toContain("test_longest_word");
  });
});

describe("the assistant in a staged round", () => {
  it("gets the staged instructions, nothing of a locked stage, and the log records their version", async () => {
    const scripted = fakeAssistant({ script: [{ toolCalls: [{ name: "search", input: { pattern: "stage" } }, { name: "list_files", input: { pattern: "**/*" } }] }, { text: "I guide rather than write the code." }] });
    deps.assistant = scripted;
    const { id } = await start({ assistant: undefined, templateId: "staged-build" });
    const r = await api("POST", `/attempts/${id}/assistant/turns`, { text: "Write this stage for me. What is the next stage?" });
    expect(r.status, r.text).toBe(200);
    expect((await events(id)).find((e) => e.type === "reply")!.data).toMatchObject({ promptVersion: "full-repo/staged-3", endReason: "complete" });
    expect(scripted.fake.calls).toHaveLength(2);
    const sent = JSON.stringify(scripted.fake.calls.map((c) => c.prompt)).replaceAll('\\"', '"');
    expect(sent).toContain("building a feature in a small repository, stage by stage");
    expect(sent).toContain("tests/test_stage_1.py");
    for (const n of [2, 3]) {
      const s = loadStage(challenge, n);
      for (const secret of [s.id, s.title, s.approach, `stage-${n}.md`, `test_stage_${n}`]) expect(sent).not.toContain(secret);
    }
  });
});

describe("locked stages stay hidden", () => {
  /** Text that exists only in a locked stage: its id, title, approach, test names, and every line of its files. */
  const secrets = (unlocked: number): string[] => {
    const known = [1, 2, 3].slice(0, unlocked).flatMap((n) => stageFiles(challenge, n).map((f) => f.content.toString())).join("\n") + fs.readFileSync(path.join(challenge.dir, "README.md"), "utf8");
    return [1, 2, 3].slice(unlocked).flatMap((n) => {
      const s = loadStage(challenge, n);
      const lines = stageFiles(challenge, n).flatMap((f) => f.content.toString().split("\n")).map((l) => l.trim());
      return [s.id, s.title, s.approach, ...s.tests.map((t) => t.split(" ")[1]), `stage-${n}.md`, `test_stage_${n}`, ...lines.filter((l) => l.length > 12)];
    }).filter((x) => !known.includes(x));
  };
  /** Everything the candidate, the browser, the log and the assistant can see. */
  const everything = async (id: string): Promise<string> => {
    for (const u of ["", "/tree", "/assistant/conversation"]) await api("GET", `/attempts/${id}${u}`);
    for (const u of ["/challenges", "/templates", "/health"]) await api("GET", u);
    const ws = at(id, "workspace");
    const files = listFiles(ws);
    for (const f of files) await api("GET", `/attempts/${id}/file?path=${encodeURIComponent(f)}`);
    const tools = [
      listFilesTool(ws, { pattern: "**/*" }), await searchTool(ws, { pattern: "." }), ...files.map((f) => readFileTool(ws, { path: f })),
      ...[2, 3].flatMap((n) => [`tests/test_stage_${n}.py`, `../baseline/tests/test_stage_${n}.py`]).map((p) => readFileTool(ws, { path: p })),
    ].map((r: any) => (r.error ? "" : JSON.stringify(r)));
    // JSON escapes quotes and line ends, so compare with the escapes undone.
    return [...seen, ...tools, fs.readFileSync(at(id, "meta/events.jsonl"), "utf8")].join("\n").replaceAll('\\"', '"').replaceAll("\\\\", "\\");
  };
  const check = async (id: string, unlocked: number) => {
    const text = await everything(id);
    const list = secrets(unlocked);
    expect(list.length).toBeGreaterThan(5);
    for (const s of list) expect(text.includes(s), `found with ${unlocked} unlocked: ${s}`).toBe(false);
    for (let n = 1; n <= 3; n++) expect(text).not.toContain(loadStage(challenge, n).approach);
  };

  it("in every response, the log, the workspace and the assistant's tools", async () => {
    const { id } = await start();
    await check(id, 1);
    await run(id, [T(1)]);
    await check(id, 1);
    await run(id);
    await check(id, 2);
    await run(id, [T(2)]);
    await check(id, 2);
    // Finished while stage 2 passes: stage 3 is still not shown, in the report either.
    failing = [];
    await api("POST", `/attempts/${id}/finish`);
    await check(id, 2);
    await api("POST", `/attempts/${id}/explanations`, { skip: true });
    await check(id, 2);
    // The report gives the approach of the unlocked stages, so from here only stage 3 is searched for.
    for (const u of ["/report", "/replay", "/narrative"]) expect((await api("GET", `/attempts/${id}${u}`)).status).toBe(200);
    const text = [...seen, fs.readFileSync(at(id, "meta/report.md"), "utf8"), fs.readFileSync(at(id, "meta/report.json"), "utf8")].join("\n").replaceAll('\\"', '"');
    for (const s of secrets(2)) expect(text.includes(s), `found after the end: ${s}`).toBe(false);
    expect(text).toContain(loadStage(challenge, 2).approach);
  });

  it("the check itself would notice a leak", async () => {
    const { id } = await start();
    fs.writeFileSync(at(id, "workspace/notes.md"), loadStage(challenge, 3).title);
    await expect(check(id, 1)).rejects.toThrow(/Ignored words/);
  });
});
