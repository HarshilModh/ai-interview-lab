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
  prompts: [], specificPrompts: 0, broadPrompts: 0, messagesUsed: 0, messageBudget: undefined,
  aiPastes: [], checkedPastes: 0, medianMinutesReplyToPaste: null, flaws: null,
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

// ---- rules version 2: the assistant areas (assistant-scoring-rules, tasks 2.1 and 2.2)
const promptsOf = (specific: number, broad: number, plain = 0): Partial<Signals> => {
  const list = [
    ...Array.from({ length: specific }, () => ({ specific: "file" as const, broad: false })),
    ...Array.from({ length: broad }, () => ({ specific: null, broad: true })),
    ...Array.from({ length: plain }, () => ({ specific: null, broad: false })),
  ].map((p, i) => ({ seq: i + 1, ...p }));
  return { prompts: list, specificPrompts: specific, broadPrompts: broad, messagesUsed: list.length, messageBudget: 20 };
};
const pastesOf = (checked: number, unchecked: number): Partial<Signals> => {
  const list = [...Array(checked).fill(true), ...Array(unchecked).fill(false)].map((c, i) => ({ seq: i + 1, replySeq: 0, checked: c, minutesFromReply: 1 }));
  return { aiPastes: list, checkedPastes: checked, medianMinutesReplyToPaste: list.length ? 1 : null };
};
const aArea = (s: Partial<Signals>, key: string) => buildAreas({ ...base, ...s }, true).find((a) => a.key === key)!;

describe("prompt quality (rules version 2)", () => {
  it.each([
    [3, 0, 1, 4], // 3 of 4 specific, none broad
    [3, 1, 0, 3], // 3 of 4 specific, 1 broad
    [2, 0, 2, 3], // exactly a half
    [2, 2, 0, 2], // a half, but 2 broad
    [1, 0, 3, 2], // exactly a quarter
    [1, 0, 4, 1], // below a quarter
    [0, 3, 0, 1],
    [5, 0, 0, 4],
  ])("%i specific, %i broad, %i other scores %i", (sp, b, plain, score) => {
    expect(aArea(promptsOf(sp, b, plain), "prompts").score).toBe(score);
  });
  it("shows the counts and the budget", () => {
    expect(aArea(promptsOf(1, 1, 0), "prompts")).toMatchObject({
      rule: "3: at least 1/2 specific and at most 1 broad",
      evidence: "1 of 2 prompts specific, 1 broad; 2 of 20 messages used.",
    });
    expect(aArea({ ...promptsOf(1, 0), messageBudget: null }, "prompts").evidence).toBe("1 of 1 prompt specific, 0 broad; 1 message used (no limit).");
  });
  it("is not scored when no prompt was sent", () => {
    expect(aArea({}, "prompts")).toMatchObject({ score: null, reason: "no prompt was sent to the assistant" });
  });
});

describe("checking the AI (rules version 2)", () => {
  it.each([
    [2, 0, 4], [2, 1, 3], [1, 1, 2], [1, 2, 2], [1, 3, 1], [0, 2, 1],
  ])("%i checked, %i unchecked scores %i", (c, u, score) => {
    expect(aArea(pastesOf(c, u), "checking").score).toBe(score);
  });
  it("shows the counts and the time from reply to paste", () => {
    expect(aArea(pastesOf(1, 2), "checking")).toMatchObject({
      rule: "2: at least 1/3 checked",
      evidence: "1 of 3 pastes of assistant code checked; median 1 min from reply to paste.",
    });
  });
  it("is not scored when prompts were sent but no assistant code was pasted", () => {
    expect(aArea(promptsOf(2, 0), "prompts").score).toBe(4);
    expect(aArea(promptsOf(2, 0), "checking")).toMatchObject({ score: null, reason: "no assistant code was pasted" });
  });
});

describe("the assistant areas in the band and the suggestions", () => {
  const strong = { ...promptsOf(1, 0), ...pastesOf(1, 0) };
  it("lets a low Checking the AI move the band", () => {
    // Discipline at 2 and four areas at 4. With both assistant areas at 4 the average is
    // 22/7 = 3.1 (on track); with both at 1 it is 20/7 = 2.9, below the 3 on track needs.
    const good = buildScorecard({ ...base, savesBetweenRuns: 5, ...strong }, null, true);
    const careless = buildScorecard({ ...base, savesBetweenRuns: 5, ...promptsOf(0, 3), ...pastesOf(0, 3) }, null, true);
    expect(good.band).toBe("on track");
    expect(careless.band).toBe("borderline");
    expect(careless.rulesVersion).toBe(5);
  });
  it("suggests checking pasted code, citing the count", () => {
    const card = buildScorecard({ ...base, ...promptsOf(1, 0), ...pastesOf(1, 2) }, null, true);
    expect(card.suggestions).toEqual([
      { area: "checking", text: "Run the tests after using the assistant's code. 2 of 3 pastes were never tested before the next change; the assistant can be wrong." },
    ]);
  });
  it("suggests concrete prompts, citing the count", () => {
    const card = buildScorecard({ ...base, ...promptsOf(1, 0, 3), ...pastesOf(1, 0) }, null, true);
    expect(card.suggestions.map((x) => x.area)).toEqual(["prompts"]);
    expect(card.suggestions[0].text).toMatch(/^Point the assistant at something concrete: 1 of 4 prompts named/);
  });
  it("gives no suggestion for an area scoring 4, and orders ties as reproduce, discipline, checking, breakdown, prompts", () => {
    expect(buildScorecard({ ...base, ...strong }, null, true).suggestions).toEqual([]);
    const tied = buildScorecard({ ...base, ...promptsOf(1, 0, 1), ...pastesOf(2, 1), maxFixedInOneRun: 2, savesBetweenRuns: 3 }, null, true);
    expect(tied.suggestions.map((x) => x.area)).toEqual(["discipline", "checking", "breakdown"]);
  });
  it("is the same every time", () => {
    const s = { ...base, ...promptsOf(1, 1, 1), ...pastesOf(1, 1) };
    expect(buildScorecard(s, null, true)).toEqual(buildScorecard(s, null, true));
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
  it("speaks of the unused time when the round ended early with work left", () => {
    const text = (s: Partial<Signals>) => {
      const all = { ...base, fixedByMark: [2, 3, 3] as [number, number, number], fixedBugs: ["1", "2", "3"], ...s };
      return buildSuggestions(all, buildAreas(all)).find((x) => x.area === "time")?.text;
    };
    expect(text({ totalMinutes: 31.5 })).toMatch(/^You ended the round with 28\.5 of 60 minutes left and 3 tickets not fixed\./);
    expect(text({ totalMinutes: 45, fixedBugs: ["1", "2", "3", "4", "5"] })).toMatch(/15 of 60 minutes left and 1 ticket not fixed/);
    expect(text({ totalMinutes: 31.5, round: "staged" })).toMatch(/28\.5 of 60 minutes left and 3 stages not passed/);
    // Less than a quarter left, or nothing left to fix: the clock advice, as before.
    expect(text({ totalMinutes: 45.1 })).toMatch(/^Keep an eye on the clock\. By 40 minutes you had fixed 3 of 6/);
    expect(text({ totalMinutes: 60 })).toMatch(/^Keep an eye on the clock/);
    expect(text({ totalMinutes: 42, fixedByMark: [0, 6, 6], fixedBugs: base.fixedBugs })).toMatch(/^Keep an eye on the clock/);
    // No time limit: nothing about time at all.
    expect(text({ timeLimitMin: null, totalMinutes: 31.5 })).toBeUndefined();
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
