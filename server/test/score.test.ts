import { describe, expect, it } from "vitest";
import { parseJestJson } from "../src/reportParsers.js";
import { computeScore } from "../src/score.js";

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
