import { describe, expect, it } from "vitest";
import { parseJestJson } from "../src/reportParsers.js";
import { computeScore, computeStageScore } from "../src/score.js";
import type { StageProgress } from "../src/store/Store.js";

const targets = ["a t1", "a t2", "b t3", "b t4", "c t5", "c t6"];
const others = ["a o1", "b o2", "c o3"];
const results = (failing: string[]) =>
  [...targets, ...others].map((name) => ({ name, status: failing.includes(name) ? ("failed" as const) : ("passed" as const) }));

describe("score", () => {
  it("new attempt: 0 of 6, no regressions", () => {
    expect(computeScore(targets, results(targets))).toEqual({ passed: 0, total: 6, regressions: [] });
  });
  it("one bug fixed", () => {
    expect(computeScore(targets, results(targets.slice(1))).passed).toBe(1);
  });
  it("all fixed", () => {
    expect(computeScore(targets, results([]))).toEqual({ passed: 6, total: 6, regressions: [] });
  });
  it("a regression is reported and not counted", () => {
    const s = computeScore(targets, results([...targets.slice(2), "b o2"]));
    expect(s.passed).toBe(2);
    expect(s.regressions).toEqual(["b o2"]);
  });
  it("a target test missing from the results is not counted as passed", () => {
    const s = computeScore(targets, results([]).filter((r) => r.name !== "a t1"));
    expect(s.passed).toBe(5);
  });
});

const report = (testResults: unknown[]) => JSON.stringify({ numTotalTests: 0, testResults });
const suite = (name: string, assertions: { fullName: string; status: string; failureMessages?: string[] }[]) => ({
  name: `/workspace/tests/${name}`, status: assertions.some((a) => a.status === "failed") ? "failed" : "passed", message: "", assertionResults: assertions,
});

describe("jest report parser", () => {
  it("parses an all-passing report", () => {
    const p = parseJestJson(report([suite("a.test.ts", [{ fullName: "a one", status: "passed" }, { fullName: "a two", status: "passed" }])]))!;
    expect(p.tests).toEqual([
      { name: "a one", status: "passed", file: "tests/a.test.ts" },
      { name: "a two", status: "passed", file: "tests/a.test.ts" },
    ]);
    expect(p.fileErrors).toEqual([]);
  });
  it("keeps failure messages, without colour codes or the container path", () => {
    const p = parseJestJson(report([suite("a.test.ts", [
      { fullName: "a one", status: "failed", failureMessages: ["\u001b[31mExpected: 201\u001b[39m\n at /workspace/tests/a.test.ts:5"] },
    ])]))!;
    expect(p.tests[0]).toMatchObject({ status: "failed", message: "Expected: 201\n at tests/a.test.ts:5" });
  });
  it("ignores skipped tests", () => {
    const p = parseJestJson(report([suite("a.test.ts", [{ fullName: "a one", status: "pending" }, { fullName: "a two", status: "passed" }])]))!;
    expect(p.tests.map((t) => t.name)).toEqual(["a two"]);
  });
  it("reports a file that could not run", () => {
    const p = parseJestJson(report([{ name: "/workspace/tests/b.test.ts", status: "failed", message: "SyntaxError: Unexpected token", assertionResults: [] }]))!;
    expect(p.tests).toEqual([]);
    expect(p.fileErrors).toEqual([{ file: "tests/b.test.ts", message: "SyntaxError: Unexpected token" }]);
  });
  it("returns null for an empty or invalid file", () => {
    expect(parseJestJson("")).toBeNull();
    expect(parseJestJson("{not json")).toBeNull();
    expect(parseJestJson("{}")).toBeNull();
    expect(parseJestJson("null")).toBeNull();
  });
});

describe("score of a staged round", () => {
  const tests = { one: ["s1 a", "s1 b"], two: ["s2 a"], three: ["s3 a"], four: ["s4 a"], five: ["s5 a"] };
  const at = (unlocked: number): StageProgress => ({ ids: Object.keys(tests), tests, unlocked, passed: [] });
  /** The results of a run: the base test and the unlocked stages' tests, of which some fail. */
  const run = (unlocked: number, failing: string[] = []) =>
    ["base x", ...Object.values(tests).slice(0, unlocked).flat()].map((name) => ({ name, status: failing.includes(name) ? ("failed" as const) : ("passed" as const) }));

  it("new attempt: 0 of 5, no regressions", () => {
    expect(computeStageScore(at(1), run(1, ["s1 a", "s1 b"]))).toEqual({ score: { passed: 0, total: 5, regressions: [] }, passed: [], clean: false });
  });
  it("a stage partly done does not count", () => {
    expect(computeStageScore(at(1), run(1, ["s1 b"]))).toEqual({ score: { passed: 0, total: 5, regressions: [] }, passed: [], clean: false });
  });
  it("a passed stage counts, and is clean", () => {
    expect(computeStageScore(at(1), run(1))).toEqual({ score: { passed: 1, total: 5, regressions: [] }, passed: ["one"], clean: true });
  });
  it("breaking stage 1 at stage 3 costs one stage and is a regression", () => {
    expect(computeStageScore(at(3), run(3, ["s1 a", "s3 a"]))).toEqual({ score: { passed: 1, total: 5, regressions: ["s1 a"] }, passed: ["two"], clean: false });
  });
  it("the current stage passing is not clean while an earlier stage or a base test fails", () => {
    expect(computeStageScore(at(3), run(3, ["s2 a"]))).toMatchObject({ score: { passed: 2, regressions: ["s2 a"] }, passed: ["one", "three"], clean: false });
    expect(computeStageScore(at(2), run(2, ["base x"]))).toMatchObject({ score: { passed: 2, regressions: ["base x"] }, clean: false });
  });
  it("a declared test that is missing or also failed has not passed", () => {
    const missing = run(2).filter((t) => t.name !== "s1 b");
    expect(computeStageScore(at(2), missing)).toMatchObject({ score: { passed: 1, regressions: [] }, clean: false });
    expect(computeStageScore(at(1), [...run(1), { name: "s1 b", status: "failed" }])).toMatchObject({ score: { passed: 0 }, clean: false });
  });
  it("all stages passed", () => {
    expect(computeStageScore(at(5), run(5))).toMatchObject({ score: { passed: 5, total: 5, regressions: [] }, clean: true });
  });
});
