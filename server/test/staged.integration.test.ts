import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { loadChallenge } from "../src/challenges.js";
import { buildStageReference, loadStage } from "../src/stages.js";
import { FsStore } from "../src/store/FsStore.js";
import { dockerReady, noAssistant, testSandbox } from "./helpers.js";

const maze = loadChallenge("maze-solver")!;

describe.skipIf(!dockerReady)("playing the Maze Solver (needs Docker)", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-play-")));
  const sandbox = testSandbox();
  const deps: Deps = { sandbox, store: new FsStore(path.join(root, "attempts")), assistant: noAssistant() };
  let server: http.Server;
  let base: string;
  let id: string;

  const run = async () => {
    const text = await (await fetch(`${base}/api/attempts/${id}/test-runs`, { method: "POST" })).text();
    return JSON.parse(text.trim().split("\n\n").at(-1)!.split("\n").find((l) => l.startsWith("data: "))!.slice(6));
  };
  /** Write the reference code of stage `n`, as a candidate who has solved it. */
  const solve = async (n: number) => {
    const ref = path.join(root, `ref-${n}`);
    if (!fs.existsSync(ref)) await buildStageReference(maze, n, ref);
    fs.cpSync(path.join(ref, "maze"), path.join(root, "attempts", id, "workspace/maze"), { recursive: true });
  };
  /** What a program in the attempt's own sandbox sees. */
  const inSandbox = async (command: string) => (await sandbox.exec(id, ["sh", "-lc", command], { timeoutMs: 20_000 })).output.trim();

  beforeAll(async () => {
    server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const res = await fetch(`${base}/api/attempts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challengeId: "maze-solver" }) });
    const body: any = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    expect(body.stages).toMatchObject({ total: 5, unlocked: [{ number: 1, passed: false }] });
    id = body.id;
  }, 60_000);
  afterAll(async () => {
    server?.close();
    await sandbox.cleanupOrphans();
    fs.rmSync(root, { recursive: true, force: true });
  }, 60_000);

  it("goes from 0 of 5 to 5 of 5, one stage a run", async () => {
    expect(await run()).toMatchObject({ status: "scored", score: { passed: 0, total: 5, regressions: [] }, unlocked: null });
    expect(await inSandbox("ls tasks tests | grep stage")).toBe("stage-1.md\ntest_stage_1.py");

    await solve(1);
    expect(await run()).toMatchObject({ status: "scored", score: { passed: 1, total: 5, regressions: [] }, unlocked: { number: 2 } });
    expect(await inSandbox("ls tasks/* tests/* mazes/* | grep stage")).toBe("mazes/stage-2.txt\ntasks/stage-1.md\ntasks/stage-2.md\ntests/test_stage_1.py\ntests/test_stage_2.py");
    // The new tests run, and the code of stage 1 does not pass them all.
    const second = await run();
    expect(second).toMatchObject({ status: "scored", score: { passed: 1, total: 5, regressions: [] }, unlocked: null });
    expect(second.tests.filter((t: any) => t.name.startsWith("tests.test_stage_2 "))).toHaveLength(loadStage(maze, 2).tests.length);

    // The finished program: it would pass every stage at once, but each run unlocks one.
    await solve(5);
    for (const n of [3, 4, 5]) expect(await run()).toMatchObject({ score: { passed: n - 1, total: 5, regressions: [] }, unlocked: { number: n } });
    expect(await run()).toMatchObject({ score: { passed: 5, total: 5, regressions: [] }, unlocked: null, protectedChanges: [] });
  }, 120_000);

  it("finished with the reference code: the report lists five passed stages and finds nothing to improve in the code", async () => {
    const res = await fetch(`${base}/api/attempts/${id}/finish`, { method: "POST" });
    await res.text();
    const post = await fetch(`${base}/api/attempts/${id}/explanations`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answers: { S2: "Breadth-first search, so the first path found is a shortest one." } }),
    });
    expect(post.status, await post.text()).toBe(200);
    const report: any = await (await fetch(`${base}/api/attempts/${id}/report`)).json();
    expect(report).toMatchObject({ finalScore: { passed: 5, total: 5, regressions: [] }, finalRun: { status: "scored" }, tickets: [] });
    expect(report.stages.map((s: any) => [s.number, s.status])).toEqual([1, 2, 3, 4, 5].map((n) => [n, "passed"]));
    expect(report.stages[1].explanation).toMatch(/^Breadth-first/);
    expect(report.areas.find((a: any) => a.key === "quality")).toMatchObject({ score: 4 });
    expect(report.signals).toMatchObject({ unrelatedFiles: [], protectedTouched: [] });
  }, 60_000);
});
