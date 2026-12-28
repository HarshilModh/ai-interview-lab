import { describe, expect, it } from "vitest";
import type { ReplayStep } from "../api";
import { answerLabel, chatAt, fileOfStep, lanesFor, latestRunAt, markerTone, parseRoute, replayHash, resolveStep, terminalAt } from "./replayModel";

/** Tasks 4.1 and 4.2: the replay's routes and what it shows at a step. */

const run = (seq: number, passed: number): ReplayStep => ({
  seq, minute: seq, kind: "run", label: "Test run",
  data: { run: 1, status: "scored", final: false, passed, total: 6, regressions: [], tests: [], fileErrors: [], protectedChanges: [] },
});
const step = <K extends ReplayStep["kind"]>(seq: number, kind: K, data: unknown = {}) => ({ seq, minute: seq, kind, label: kind, data }) as ReplayStep;

const steps: ReplayStep[] = [
  step(1, "start"),
  step(2, "prompt", { text: "why 500?", openFile: "src/a.ts" }),
  step(3, "steer", { promptSeq: 2, text: "only the route", delivered: true, atChar: 3 }),
  step(4, "reply", { promptSeq: 2, text: "Because of X.", endReason: "complete", note: null, error: null }),
  run(5, 2),
  step(6, "terminal", { command: "npm test", exitStatus: 1 }),
  run(7, 4),
  step(8, "prompt", { text: "and now?", openFile: null }),
  step(9, "save", { path: "src/a.ts", bytes: 3 }),
  run(10, 6),
];

describe("replay routes", () => {
  it("reads the attempt and the step from the hash", () => {
    expect(parseRoute("#/attempt/abc12")).toEqual({ attemptId: "abc12", replay: null });
    expect(parseRoute("#/attempt/abc12/replay/42")).toEqual({ attemptId: "abc12", replay: { at: 42 } });
    expect(parseRoute("#/attempt/abc12/replay")).toEqual({ attemptId: "abc12", replay: { at: null } });
    for (const other of ["", "#", "#/attempt/", "#/attempt/abc/replay/x", "#/attempt/abc/replay/1/2", "#/attempt/AB/replay/1"]) {
      expect(parseRoute(other), other).toEqual({ attemptId: null, replay: null });
    }
    expect(parseRoute(replayHash("abc12", 7))).toEqual({ attemptId: "abc12", replay: { at: 7 } });
  });

  it("opens the named step, and clamps an unknown one to the nearest earlier step", () => {
    const some = [{ seq: 2 }, { seq: 3 }, { seq: 7 }];
    expect(resolveStep(some, 3)).toEqual({ index: 1, missed: false });
    expect(resolveStep(some, 999)).toEqual({ index: 2, missed: true });
    expect(resolveStep(some, 5)).toEqual({ index: 1, missed: true });
    expect(resolveStep(some, 1)).toEqual({ index: 0, missed: true });
    expect(resolveStep(some, null)).toEqual({ index: 0, missed: false });
  });
});

describe("what a step shows", () => {
  it("shows a prompt without its reply before the reply arrives", () => {
    const [turn] = chatAt(steps, 1);
    expect(turn).toMatchObject({ awaiting: true, turn: { text: "why 500?", reply: "" } });
    expect(chatAt(steps, 0)).toEqual([]);
  });

  it("adds steers and the reply as they happen", () => {
    expect(chatAt(steps, 2)[0].turn.steers).toMatchObject([{ text: "only the route", state: "delivered", atChar: 3 }]);
    expect(chatAt(steps, 3)[0]).toMatchObject({ awaiting: false, turn: { reply: "Because of X." } });
    expect(chatAt(steps, 9).map((t) => t.awaiting)).toEqual([false, true]);
  });

  it("shows the latest test results, those of the second of three runs after it", () => {
    expect(latestRunAt(steps, 3)).toBeNull();
    expect(latestRunAt(steps, 8)).toMatchObject({ seq: 7, run: { passed: 4 } });
    expect(latestRunAt(steps, 9)).toMatchObject({ seq: 10 });
  });

  it("lists the terminal commands up to the step", () => {
    expect(terminalAt(steps, 4)).toEqual([]);
    expect(terminalAt(steps, 9)).toEqual([{ seq: 6, command: "npm test", exitStatus: 1 }]);
  });

  it("puts an unlocked stage in the round's lane, and opens its text", () => {
    const unlock = step(11, "stage", { stage: 2, title: "Doors", run: 3, files: ["mazes/stage-2.txt", "tasks/stage-2.md", "tests/test_stage_2.py"] });
    expect(fileOfStep(unlock)).toBe("tasks/stage-2.md");
    expect(fileOfStep(step(11, "stage", { stage: 2, title: "Doors", run: 3, files: [] }))).toBeNull();
    expect(lanesFor({ steps: [unlock] }).map((l) => l.key)).toEqual(["session"]);
    expect(markerTone(unlock)).toBe("");
    expect(["S2", "S12", "T3"].map(answerLabel)).toEqual(["Stage 2", "Stage 12", "T3"]);
  });

  it("names the file of a step, the lanes in use and a run's tone", () => {
    expect(fileOfStep(steps[8])).toBe("src/a.ts");
    expect(fileOfStep(steps[0])).toBeNull();
    expect(lanesFor({ steps }).map((l) => l.key)).toEqual(["session", "editor", "tests", "assistant", "terminal"]);
    expect(lanesFor({ steps: steps.slice(0, 1) }).map((l) => l.key)).toEqual(["session"]);
    expect(markerTone(steps[9])).toBe("pass");
    expect(markerTone(steps[4])).toBe("fail");
  });

  it("marks a staged run good when every test it ran passed", () => {
    const staged = (passed: number, status: "passed" | "failed"): ReplayStep => {
      const r = run(1, passed);
      return r.kind === "run" ? { ...r, data: { ...r.data, tests: [{ name: "a", status }] } } : r;
    };
    expect(markerTone(staged(2, "passed"), true)).toBe("pass");
    expect(markerTone(staged(2, "failed"), true)).toBe("fail");
    expect(markerTone(staged(0, "passed"), true)).toBe("fail");
  });
});
