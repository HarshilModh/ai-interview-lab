import { describe, expect, it } from "vitest";
import { bandFor, buildAreas, buildScorecard, buildSuggestions } from "../src/grading/scorecard.js";
import type { Signals } from "../src/grading/signals.js";

const base: Signals = {
  logComplete: true, perBugAvailable: true, fixedKnown: true, bugCount: 6, totalMinutes: 40, timeLimitMin: 60, overTime: false,
  runs: 5, firstRun: { kind: "test", minutes: 1 }, changesBeforeFirstRun: 0, firstRunBeforeFirstChange: true,
  fixedPerRun: [0, 1, 1, 1, 1, 1, 1], maxFixedInOneRun: 1, fixedBugs: ["1", "2", "3", "4", "5", "6"], fixMinutes: {},
  saves: 10, savesBetweenRuns: 2, regressionsIntroduced: 0, regressionsAtEnd: 0,
  changedLines: 12, minimalFixLines: 12, unrelatedFiles: [], protectedTouched: [],
  fixedByMark: [2, 4, 6], marksMinutes: [20, 40, 60], longestStallMinutes: 3,
  pastes: 0, pastedChars: 0, terminalCommands: 0,
};
const area = (s: Partial<Signals>, key: string) => buildAreas({ ...base, ...s }).find((a) => a.key === key)!;

describe("reproduce before fixing", () => {
  it.each([
    [0, 4], [1, 3], [2, 3], [3, 2], [9, 2],
  ])("first run after %i changes scores %i", (n, score) => {
    expect(area({ changesBeforeFirstRun: n }, "reproduce").score).toBe(score);
  });
  it("scores 1 with no run before Finish", () => {
    expect(area({ firstRun: null }, "reproduce")).toMatchObject({ score: 1, rule: expect.stringContaining("no test run") });
  });
});

describe("task breakdown", () => {
  it.each([[1, 4], [2, 3], [3, 2], [4, 1], [6, 1]])("most fixed in one run %i scores %i", (m, score) => {
    expect(area({ maxFixedInOneRun: m }, "breakdown").score).toBe(score);
  });
  it("scores 1 when nothing was fixed", () => {
    expect(area({ fixedBugs: [], maxFixedInOneRun: 0 }, "breakdown").score).toBe(1);
  });
});

describe("testing discipline", () => {
  it.each([[0, 4], [2, 4], [2.5, 3], [4, 3], [4.5, 2], [8, 2], [8.5, 1], [20, 1]])("median %f saves scores %i", (m, score) => {
    expect(area({ savesBetweenRuns: m }, "discipline").score).toBe(score);
  });
  it("scores 1 with fewer than two runs", () => {
    expect(area({ runs: 1, savesBetweenRuns: 1 }, "discipline").score).toBe(1);
    expect(area({ runs: 0, savesBetweenRuns: null }, "discipline").score).toBe(1);
  });
  it("is capped at 2 when a regression remains, and says so", () => {
    const a = area({ regressionsAtEnd: 1 }, "discipline");
    expect(a.score).toBe(2);
    expect(a.rule).toMatch(/capped at 2/);
    expect(a.evidence).toMatch(/1 regression left/);
  });
  it("does not raise a low score because of the cap", () => {
    expect(area({ savesBetweenRuns: 20, regressionsAtEnd: 1 }, "discipline").score).toBe(1);
  });
});

describe("code quality", () => {
  it.each([[24, 4], [25, 3], [48, 3], [49, 2], [96, 2], [97, 1]])("%i changed lines against 12 scores %i", (lines, score) => {
    expect(area({ changedLines: lines, minimalFixLines: 12 }, "quality").score).toBe(score);
  });
  it("loses 1 for unrelated files and 1 for protected files, with a floor of 1", () => {
    expect(area({ unrelatedFiles: ["x.md"] }, "quality").score).toBe(3);
    expect(area({ protectedTouched: ["tests/a.ts"] }, "quality").score).toBe(3);
    expect(area({ unrelatedFiles: ["x"], protectedTouched: ["t"] }, "quality").score).toBe(2);
    expect(area({ unrelatedFiles: ["x"], protectedTouched: ["t"], changedLines: 500 }, "quality").score).toBe(1);
  });
  it("scores 1 when nothing was fixed", () => {
    expect(area({ fixedBugs: [], minimalFixLines: 0 }, "quality").score).toBe(1);
  });
});

describe("time management", () => {
  it.each([
    [[2, 4, 6], 4], [[1, 4, 6], 3], [[2, 3, 6], 3], [[1, 3, 3], 3], [[0, 2, 3], 2], [[0, 1, 1], 2], [[0, 0, 2], 1],
  ])("fixed by marks %j scores %i", (marks, score) => {
    expect(area({ fixedByMark: marks as any }, "time").score).toBe(score);
  });
  it("loses 1 for a stall longer than a quarter of the limit, with a floor of 1", () => {
    expect(area({ longestStallMinutes: 16 }, "time").score).toBe(3);
    expect(area({ longestStallMinutes: 15 }, "time").score).toBe(4);
    expect(area({ fixedByMark: [0, 0, 0], longestStallMinutes: 30 }, "time").score).toBe(1);
  });
  it("scales the counts with the number of bugs", () => {
    expect(area({ bugCount: 3, fixedByMark: [1, 2, 3] }, "time").score).toBe(4);
    expect(area({ bugCount: 3, fixedByMark: [0, 1, 3] }, "time").score).toBe(2);
  });
});

describe("areas that are not scored", () => {
  it("marks prompt quality, checking the AI and explanations with their reasons", () => {
    const a = buildAreas(base);
    for (const k of ["prompts", "checking"]) expect(a.find((x) => x.key === k)).toMatchObject({ score: null, reason: "no assistant in this round" });
    expect(a.find((x) => x.key === "explanation")).toMatchObject({ score: null, reason: expect.stringMatching(/judge/) });
  });
  it("does not let them change the band", () => {
    const withExtras = buildAreas(base);
    const scoredOnly = withExtras.filter((a) => a.score !== null);
    expect(bandFor(6, 6, withExtras)).toEqual(bandFor(6, 6, scoredOnly));
  });
  it("marks areas that need early history as not scored for an incomplete log", () => {
    const a = buildAreas({ ...base, logComplete: false });
    for (const k of ["reproduce", "breakdown", "discipline", "time"]) expect(a.find((x) => x.key === k)).toMatchObject({ score: null, reason: expect.stringMatching(/partway/) });
    expect(a.find((x) => x.key === "quality")!.score).not.toBeNull();
  });
  it("does not guess which bugs were fixed when the log has no test results", () => {
    const s: Signals = { ...base, logComplete: false, fixedKnown: false, fixedBugs: [] };
    const q = buildAreas(s).find((x) => x.key === "quality")!;
    expect(q).toMatchObject({ score: null, reason: expect.stringMatching(/not known/) });
    // the band then follows the recorded final score instead of the (unknown) per-bug count
    expect(buildScorecard(s, { passed: 6, total: 6 }).band).toBe("on track");
    expect(buildScorecard(s, { passed: 1, total: 6 }).band).toBe("needs work");
  });
  it("marks per-bug areas as not scored when the bug definitions are gone", () => {
    const a = buildAreas({ ...base, perBugAvailable: false });
    for (const k of ["breakdown", "quality", "time"]) expect(a.find((x) => x.key === k)!.score).toBeNull();
    expect(a.find((x) => x.key === "reproduce")!.score).not.toBeNull();
  });
});

describe("band", () => {
  const scored = (n: number) => buildAreas(base).map((a) => (a.score === null ? a : { ...a, score: n as 1 | 2 | 3 | 4 }));
  it("is on track with two thirds fixed and an average of 3", () => {
    expect(bandFor(4, 6, scored(3)).band).toBe("on track");
    expect(bandFor(6, 6, scored(4)).band).toBe("on track");
  });
  it("is needs work with at most one third fixed, or an average below 2", () => {
    expect(bandFor(2, 6, scored(4)).band).toBe("needs work");
    expect(bandFor(0, 6, scored(4)).band).toBe("needs work");
    expect(bandFor(6, 6, scored(1)).band).toBe("needs work");
  });
  it("is borderline otherwise", () => {
    expect(bandFor(3, 6, scored(3)).band).toBe("borderline");
    expect(bandFor(4, 6, scored(2)).band).toBe("borderline");
    expect(bandFor(5, 6, scored(2.5 as any)).band).toBe("borderline");
  });
  it("uses the bug fraction alone when nothing is scored", () => {
    const none = buildAreas({ ...base, logComplete: false, perBugAvailable: false }).map((a) => ({ ...a, score: null }));
    expect(bandFor(5, 6, none).band).toBe("on track");
    expect(bandFor(1, 6, none).band).toBe("needs work");
    expect(bandFor(3, 6, none).band).toBe("borderline");
  });
  it("never states a hiring decision", () => {
    expect(JSON.stringify(buildScorecard(base))).not.toMatch(/\bhire\b/i);
  });
});

describe("suggestions", () => {
  it("picks the three lowest areas, lowest first, ties in the fixed order", () => {
    const s: Signals = { ...base, changesBeforeFirstRun: 4, savesBetweenRuns: 6, maxFixedInOneRun: 4, changedLines: 200, fixedByMark: [0, 0, 1] };
    const areas = buildAreas(s);
    const got = buildSuggestions(s, areas).map((x) => x.area);
    // reproduce 2, discipline 2, breakdown 1, quality 1, time 1 -> lowest are 1s in order: breakdown, quality, time
    expect(got).toEqual(["breakdown", "quality", "time"]);
  });
  it("gives none for an area scoring 4", () => {
    expect(buildSuggestions(base, buildAreas(base))).toEqual([]);
  });
  it("cites the measured number for low testing discipline", () => {
    const s: Signals = { ...base, savesBetweenRuns: 9 };
    const sug = buildSuggestions(s, buildAreas(s));
    expect(sug).toHaveLength(1);
    expect(sug[0]).toMatchObject({ area: "discipline", text: expect.stringContaining("9") });
  });
  it("mentions a regression left at the end in the testing-discipline suggestion", () => {
    const s: Signals = { ...base, regressionsAtEnd: 2 };
    const sug = buildSuggestions(s, buildAreas(s));
    expect(sug[0]).toMatchObject({ area: "discipline", text: expect.stringMatching(/2 regressions failing at the end/) });
    const none: Signals = { ...base, runs: 0, savesBetweenRuns: null, regressionsAtEnd: 1 };
    const text = buildSuggestions(none, buildAreas(none)).find((x) => x.area === "discipline")!.text;
    expect(text).toMatch(/did not run the tests/);
    expect(text).not.toMatch(/never/);
    expect(text).toMatch(/1 regression failing/);
  });
  it("is the same for the same signals", () => {
    expect(buildScorecard({ ...base, savesBetweenRuns: 9 })).toEqual(buildScorecard({ ...base, savesBetweenRuns: 9 }));
  });
});
