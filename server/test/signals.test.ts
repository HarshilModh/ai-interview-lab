import { describe, expect, it } from "vitest";
import type { ChallengeFacts, DiffStats } from "../src/grading/facts.js";
import { computeSignals, type SignalRecord } from "../src/grading/signals.js";
import type { LabEvent } from "../src/store/Store.js";

const T0 = Date.parse("2026-01-01T10:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60000).toISOString();

const record: SignalRecord = {
  bugIds: ["a", "b", "c"],
  bugTests: { a: ["ta"], b: ["tb"], c: ["tc"] },
  createdAt: at(0),
};
const facts: ChallengeFacts = {
  timeLimitMin: 60,
  bugs: [
    { id: "a", ticket: "A", category: "k", fix: "fa", tests: ["ta"], files: ["src/a.ts"], patchLines: 2 },
    { id: "b", ticket: "B", category: "k", fix: "fb", tests: ["tb"], files: ["src/b.ts"], patchLines: 4 },
    { id: "c", ticket: "C", category: "k", fix: "fc", tests: ["tc"], files: ["src/c.ts"], patchLines: 6 },
  ],
};
const noDiff: DiffStats = { files: [], changedLines: 0, protectedTouched: [] };

let seq = 0;
const ev = (min: number, type: string, data: Record<string, unknown> = {}): LabEvent => ({ seq: ++seq, ts: at(min), type, data });
const start = () => ev(0, "attempt-start");
const save = (min: number, p = "src/a.ts") => ev(min, "file-save", { path: p, bytes: 10 });
const run = (min: number, passed: string[], extra: Record<string, unknown> = {}) =>
  ev(min, "test-run", {
    status: "scored",
    score: { passed: passed.length, total: 3, regressions: (extra.regressions as string[]) ?? [] },
    tests: ["ta", "tb", "tc", ...((extra.regressions as string[]) ?? [])].map((name) => ({
      name,
      status: passed.includes(name) ? "passed" : "failed",
    })),
    changedFiles: (extra.changedFiles as any) ?? [],
  });
const sig = (events: LabEvent[], diff = noDiff, rec = record) => computeSignals(rec, events, facts, diff);
const reset = () => { seq = 0; };

describe("signals", () => {
  it("records that tests were run before the first change", () => {
    reset();
    const s = sig([start(), run(2, []), save(5), run(8, ["ta"])]);
    expect(s.firstRunBeforeFirstChange).toBe(true);
    expect(s.changesBeforeFirstRun).toBe(0);
    expect(s.firstRun).toEqual({ kind: "test", minutes: 2 });
  });

  it("counts changes before the first run", () => {
    reset();
    const s = sig([start(), save(2, "src/a.ts"), save(3, "src/a.ts"), save(4, "src/b.ts"), run(6, ["ta"])]);
    expect(s.changesBeforeFirstRun).toBe(2); // two distinct files
    expect(s.firstRunBeforeFirstChange).toBe(false);
  });

  it("sees changes made outside the editor through the changed-file list of the first run", () => {
    reset();
    const s = sig([start(), run(5, ["ta"], { changedFiles: [{ path: "src/a.ts" }, { path: "src/b.ts" }] })]);
    expect(s.changesBeforeFirstRun).toBe(2);
  });

  it("counts a terminal command that runs the tests as a run", () => {
    reset();
    const s = sig([start(), ev(1, "terminal-cmd", { command: "npx jest", exitStatus: 1, durationMs: 100 }), save(3), run(5, ["ta"])]);
    expect(s.firstRun).toEqual({ kind: "terminal", minutes: 1 });
    expect(s.firstRunBeforeFirstChange).toBe(true);
    expect(s.terminalCommands).toBe(1);
  });

  it("ignores terminal commands that are not runs", () => {
    reset();
    const s = sig([start(), ev(1, "terminal-cmd", { command: "ls src", exitStatus: 0, durationMs: 5 }), save(3), run(5, ["ta"])]);
    expect(s.firstRun).toEqual({ kind: "test", minutes: 5 });
  });

  it("reports no first run when nothing was run before Finish", () => {
    reset();
    const s = sig([start(), save(5), ev(9, "finish"), run(10, ["ta", "tb"])]);
    expect(s.firstRun).toBeNull();
    expect(s.runs).toBe(0); // the run at Finish is the system's, not the candidate's
  });

  it("counts bugs newly fixed by each run and the time each was fixed", () => {
    reset();
    const s = sig([start(), run(1, []), save(5), run(8, ["ta"]), save(10), save(11), run(12, ["ta", "tb", "tc"])]);
    expect(s.fixedPerRun).toEqual([0, 1, 2]);
    expect(s.maxFixedInOneRun).toBe(2);
    expect(s.fixMinutes).toEqual({ a: 8, b: 12, c: 12 });
    expect(s.fixedBugs).toEqual(["a", "b", "c"]);
  });

  it("counts the run at Finish toward the fixed bugs", () => {
    reset();
    const s = sig([start(), run(1, []), save(5), ev(9, "finish"), run(9.5, ["ta"])]);
    expect(s.fixedBugs).toEqual(["a"]);
    expect(s.fixMinutes.a).toBeLessThanOrEqual(s.totalMinutes);
  });

  it("takes the median number of saves between runs", () => {
    reset();
    const s = sig([start(), save(1), save(2), run(3, []), save(4), save(5), save(6), save(7), save(8), run(9, ["ta"]), run(10, ["ta"])]);
    expect(s.savesBetweenRuns).toBe(2); // 2, 5, 0 -> median 2
    expect(s.runs).toBe(3);
    expect(s.saves).toBe(7);
  });

  it("tracks a regression fixed later and one left at the end", () => {
    reset();
    const later = sig([start(), run(1, ["ta"], { regressions: ["r1"] }), run(3, ["ta"])]);
    expect(later.regressionsIntroduced).toBe(1);
    expect(later.regressionsAtEnd).toBe(0);
    reset();
    const left = sig([start(), run(1, ["ta"], { regressions: ["r1"] }), run(3, ["ta", "tb"], { regressions: ["r1"] })]);
    expect(left.regressionsAtEnd).toBe(1);
  });

  it("compares changed lines with the minimal fix and finds unrelated and protected files", () => {
    reset();
    const diff: DiffStats = {
      files: [
        { path: "src/a.ts", change: "modified", lines: 6 },
        { path: "notes.md", change: "added", lines: 3 },
      ],
      changedLines: 9,
      protectedTouched: ["tests/x.test.ts"],
    };
    const s = sig([start(), run(1, ["ta"])], diff);
    expect(s.changedLines).toBe(9);
    expect(s.minimalFixLines).toBe(2);
    expect(s.unrelatedFiles).toEqual(["notes.md"]);
    expect(s.protectedTouched).toEqual(["tests/x.test.ts"]);
  });

  it("places fixes against the marks of the time limit", () => {
    reset();
    const s = sig([start(), run(10, ["ta"]), run(30, ["ta", "tb"]), run(50, ["ta", "tb", "tc"])]);
    expect(s.marksMinutes).toEqual([20, 40, 60]);
    expect(s.fixedByMark).toEqual([1, 2, 3]);
  });

  it("finds the longest stall, including the gap before Finish", () => {
    reset();
    const s = sig([start(), save(2), save(4), run(5, []), ev(25, "finish"), run(25.5, [])]);
    expect(s.longestStallMinutes).toBe(20);
  });

  it("counts pastes without scoring them", () => {
    reset();
    const s = sig([start(), ev(1, "paste", { path: "a", chars: 100, lines: 3 }), ev(2, "paste", { path: "a", chars: 50, lines: 1 })]);
    expect(s.pastes).toBe(2);
    expect(s.pastedChars).toBe(150);
  });

  it("marks the log incomplete when it does not begin with attempt-start", () => {
    reset();
    expect(sig([ev(0, "migrated"), save(1)]).logComplete).toBe(false);
    reset();
    expect(sig([start(), save(1)]).logComplete).toBe(true);
  });

  it("cannot tell which bugs were fixed from a partial log without test results", () => {
    reset();
    expect(sig([ev(0, "migrated"), save(1)]).fixedKnown).toBe(false);
    reset();
    expect(sig([ev(0, "migrated"), run(1, ["ta"])]).fixedKnown).toBe(true);
    reset();
    expect(sig([start(), save(1)]).fixedKnown).toBe(true); // a complete log with no runs: nothing was fixed
  });

  it("marks per-bug signals unavailable without the test mapping", () => {
    reset();
    const s = sig([start(), run(1, ["ta"])], noDiff, { ...record, bugTests: null });
    expect(s.perBugAvailable).toBe(false);
    expect(s.fixedBugs).toEqual([]);
  });

  it("gives the same result for the same input", () => {
    reset();
    const events = [start(), save(2), run(3, ["ta"]), ev(9, "finish"), run(10, ["ta", "tb"])];
    expect(sig(events)).toEqual(sig([...events]));
  });
});
