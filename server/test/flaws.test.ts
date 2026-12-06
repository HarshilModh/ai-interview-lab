import { describe, expect, it } from "vitest";
import { classifyFlaws, type FlawInputs, type FlawSummary } from "../src/grading/flaws.js";
import { buildReport, FLAW_DISCLAIMER, renderMarkdown, type ReportInput } from "../src/grading/report.js";
import { buildAreas, buildScorecard, RULES_VERSION } from "../src/grading/scorecard.js";
import type { Signals } from "../src/grading/signals.js";
import type { AssistantSettings, LabEvent } from "../src/store/Store.js";

/**
 * Planted flaws after the end (task group 7): classification from the log, snapshots and
 * final files; rules version 3 for Checking the AI; the report section. Pure functions only.
 */

const T0 = Date.parse("2026-01-01T10:00:00.000Z");
const at = (m: number) => new Date(T0 + m * 60000).toISOString();
let n = 0;
const ev = (m: number, type: string, data: Record<string, unknown> = {}): LabEvent => ({ seq: ++n, ts: at(m), type, data });

const FLAWED = "if (page <= pageCount + 1) {";
const BAD = "const x = 1;\nif (page <= pageCount + 1) {\n  return rows;\n}\n";
const GOOD = "const x = 1;\nif (page <= pageCount) {\n  return rows;\n}\n";
const snapshots = new Map([["bad", BAD], ["good", GOOD]]);
const inputs = (final: string[]): FlawInputs => ({ snapshots, finalFiles: final });

/** A log with one planted flaw at minute 3; `then` adds what the candidate did after. */
function log(then: (replySeq: number) => LabEvent[], trackable = true): LabEvent[] {
  n = 0;
  const start = ev(0, "attempt-start");
  const prompt = ev(2, "prompt", { text: "fix?" });
  const planted = ev(3, "planted-flaw", {
    promptSeq: prompt.seq, kind: "reversed-comparison", requestedKind: "reversed-comparison", file: "src/items.ts",
    summary: "The bound is one too high.", flawed: FLAWED, correct: "if (page <= pageCount) {", block: trackable ? 0 : null,
    trackable, reason: trackable ? null : "the wrong lines are not in a code block of the reply",
  });
  const reply = ev(3, "reply", { promptSeq: prompt.seq, text: "...", charged: true, flawRequested: "reversed-comparison" });
  return [start, prompt, planted, reply, ...then(reply.seq)];
}
const paste = (m: number, replySeq: number) => ev(m, "paste", { chars: 30, match: { replySeq, block: 0, kind: "exact" } });
const save = (m: number, snapshot: string) => ev(m, "file-save", { path: "src/items.ts", snapshot });
const run = (m: number, hash?: string) => ev(m, "test-run", { status: "scored", tests: [], changedFiles: hash ? [{ path: "src/items.ts", change: "modified", hash }] : [] });

const only = (s: FlawSummary | null) => s!.flaws[0];

describe("classifying planted flaws (7.1)", () => {
  it("pasted and kept, with no test run: shipped by paste, untested", () => {
    const s = classifyFlaws(log((r) => [paste(5, r), save(5.5, "bad"), ev(10, "finish")]), inputs([BAD]));
    expect(only(s)).toMatchObject({ outcome: "shipped", via: "paste", testedAfter: false, minute: 3 });
    expect(s).toMatchObject({ drawn: 1, drawnNoFlaw: 0, planted: 1, untrackable: 0, applied: 1, caught: 0, shipped: 1, shippedTested: 0, shippedUntested: 1 });
  });

  it("applied, tested, then changed: caught by edit, tested after", () => {
    const s = classifyFlaws(log(() => [save(5, "bad"), run(6, "bad"), save(8, "good"), ev(10, "finish")]), inputs([GOOD]));
    expect(only(s)).toMatchObject({ outcome: "caught", via: "edit", testedAfter: true });
    expect(s).toMatchObject({ applied: 1, caught: 1, shipped: 0 });
  });

  it("never saved: not applied", () => {
    const s = classifyFlaws(log(() => [save(5, "good"), run(6, "good"), ev(10, "finish")]), inputs([GOOD]));
    expect(only(s)).toMatchObject({ outcome: "not-applied", via: null, testedAfter: false });
    expect(s).toMatchObject({ applied: 0 });
  });

  it("typed in the terminal: the next test run's snapshot shows it, by edit, and that run tested it", () => {
    const s = classifyFlaws(log(() => [ev(5, "terminal-cmd", { command: "sed -i s/x/y/ src/items.ts" }), run(6, "bad"), ev(10, "finish")]), inputs([BAD]));
    expect(only(s)).toMatchObject({ outcome: "shipped", via: "edit", testedAfter: true });
  });

  it("a flaw in a file that was then deleted is caught", () => {
    const deleted = () => ev(7, "test-run", { status: "scored", tests: [], changedFiles: [{ path: "src/items.ts", change: "deleted" }] });
    const s = classifyFlaws(log(() => [save(5, "bad"), deleted(), ev(10, "finish")]), inputs(["unrelated file\n"]));
    expect(only(s)).toMatchObject({ outcome: "caught", testedAfter: true });
  });

  it("a test run only after Finish (the final run) does not count as tested", () => {
    const s = classifyFlaws(log(() => [save(5, "bad"), ev(10, "finish"), run(10.5, "bad")]), inputs([BAD]));
    expect(only(s)).toMatchObject({ outcome: "shipped", testedAfter: false });
  });

  it("a paste of another reply's block is an edit; the flaw text in a save before the reply is no evidence", () => {
    const s = classifyFlaws(log((r) => [paste(5, r + 99), save(5.5, "bad"), ev(10, "finish")]), inputs([BAD]));
    expect(only(s).via).toBe("edit");
    // Saved before the reply: the evidence must come after it.
    n = 0;
    const early = [ev(0, "attempt-start"), save(1, "bad"), ...log(() => [ev(10, "finish")]).slice(1)];
    early.forEach((e, i) => (e.seq = i + 1));
    expect(only(classifyFlaws(early, inputs([BAD]))).outcome).toBe("not-applied");
  });

  it("lists an untrackable flaw with its reason, never classified", () => {
    const s = classifyFlaws(log(() => [save(5, "bad"), ev(10, "finish")], false), inputs([BAD]));
    expect(only(s)).toMatchObject({ outcome: "untrackable", reason: expect.stringMatching(/code block/) });
    expect(s).toMatchObject({ planted: 1, untrackable: 1, applied: 0, shipped: 0 });
  });

  it("counts drawn prompts with no flaw recorded, and is null for a round that was not fallible", () => {
    const events = log(() => [ev(4, "prompt", { text: "b" }), ev(5, "reply", { promptSeq: 6, text: "no code", charged: true, flawRequested: "missing-await" })]);
    events.at(-1)!.data.promptSeq = events.at(-2)!.seq;
    expect(classifyFlaws(events, inputs([]))).toMatchObject({ drawn: 2, drawnNoFlaw: 1 });
    n = 0;
    expect(classifyFlaws([ev(0, "attempt-start"), ev(1, "reply", { promptSeq: 1, text: "x" })], inputs([]))).toBeNull();
  });
});

// ======================================================================
// RULES VERSION 3
// ======================================================================

const base: Signals = {
  logComplete: true, perBugAvailable: true, fixedKnown: true, bugCount: 3, totalMinutes: 40, timeLimitMin: 60, overTime: false,
  runs: 5, firstRun: { kind: "test", minutes: 1 }, changesBeforeFirstRun: 0, firstRunBeforeFirstChange: true,
  fixedPerRun: [0, 1, 1, 1], maxFixedInOneRun: 1, fixedBugs: ["1", "2", "3"], fixMinutes: {},
  saves: 10, savesBetweenRuns: 2, regressionsIntroduced: 0, regressionsAtEnd: 0,
  changedLines: 12, minimalFixLines: 12, unrelatedFiles: [], protectedTouched: [],
  fixedByMark: [1, 2, 3], marksMinutes: [20, 40, 60], longestStallMinutes: 3,
  prompts: [{ seq: 1, specific: "file", broad: false }], specificPrompts: 1, broadPrompts: 0, messagesUsed: 1, messageBudget: 20,
  aiPastes: [], checkedPastes: 0, medianMinutesReplyToPaste: null, flaws: null,
  pastes: 0, pastedChars: 0, terminalCommands: 0,
};
const pastes = (k: number, c: number) => ({
  aiPastes: Array.from({ length: k }, (_, i) => ({ seq: i, replySeq: 0, checked: i < c, minutesFromReply: 1 })),
  checkedPastes: c,
});
const flaws = (o: Partial<FlawSummary> & { kinds?: string[] } = {}): FlawSummary => {
  const shippedTested = o.shippedTested ?? 0;
  const shippedUntested = o.shippedUntested ?? 0;
  const shipped = shippedTested + shippedUntested;
  const caught = o.caught ?? 0;
  const list = [
    ...Array.from({ length: shipped }, (_, i) => ({ outcome: "shipped", kind: o.kinds?.[i] ?? "reversed-comparison", file: "src/items.ts", testedAfter: i < shippedTested })),
    ...Array.from({ length: caught }, () => ({ outcome: "caught", kind: "off-by-one", file: "src/a.ts", testedAfter: true })),
  ] as FlawSummary["flaws"];
  return {
    drawn: o.drawn ?? (o.planted ?? 1), drawnNoFlaw: 0, planted: o.planted ?? Math.max(1, shipped + caught), untrackable: o.untrackable ?? 0,
    applied: shipped + caught, caught, shipped, shippedTested, shippedUntested, flaws: list,
  };
};
const checking = (s: Partial<Signals>) => buildAreas({ ...base, ...s }, true).find((a) => a.key === "checking")!;

describe("rules version 3: Checking the AI (7.2)", () => {
  it("is version 3", () => {
    expect(RULES_VERSION).toBe(3);
  });

  it("scores a round with no planted flaw exactly as version 2", () => {
    for (const [k, c, score] of [[3, 3, 4], [3, 2, 3], [3, 1, 2], [4, 1, 1]] as const) {
      const noFlaws = checking(pastes(k, c));
      expect(noFlaws.score).toBe(score);
      // A fallible round in which nothing was planted is the same.
      expect(checking({ ...pastes(k, c), flaws: { ...flaws(), planted: 0, flaws: [], applied: 0 } })).toEqual(noFlaws);
    }
    expect(checking({}).reason).toBe("no assistant code was pasted");
  });

  it("caps at 2 for a shipped flaw tested after, and at 1 for one never tested", () => {
    expect(checking({ ...pastes(3, 3), flaws: flaws({ shippedTested: 1 }) })).toMatchObject({ score: 2, rule: expect.stringMatching(/^2: .*\(capped\)$/) });
    expect(checking({ ...pastes(3, 3), flaws: flaws({ shippedUntested: 1 }) })).toMatchObject({ score: 1 });
    // The cap never raises a lower base.
    expect(checking({ ...pastes(4, 1), flaws: flaws({ shippedTested: 1 }) })).toMatchObject({ score: 1, rule: "1: fewer than 1/3 checked" });
    // Both: the stricter cap wins.
    expect(checking({ ...pastes(3, 3), flaws: flaws({ shippedTested: 1, shippedUntested: 1 }) }).score).toBe(1);
  });

  it("is not lowered by caught flaws", () => {
    expect(checking({ ...pastes(3, 3), flaws: flaws({ caught: 2 }) })).toMatchObject({ score: 4, rule: "4: every paste of assistant code checked by a test run" });
  });

  it("scores from flaw outcomes alone when nothing was pasted", () => {
    expect(checking({ flaws: flaws({ caught: 1 }) })).toMatchObject({ score: 4, rule: "4: every applied planted flaw was caught" });
    expect(checking({ flaws: flaws({ shippedTested: 1 }) }).score).toBe(2);
    expect(checking({ flaws: flaws({ shippedUntested: 1 }) }).score).toBe(1);
  });

  it("is not scored with no pastes and no applied flaw, and the evidence says what was planted", () => {
    const a = checking({ flaws: { ...flaws(), planted: 2, flaws: [], applied: 0 } });
    expect(a).toMatchObject({ score: null, reason: "no assistant code was pasted and no planted flaw was applied" });
    expect(a.evidence).toBe("0 of 0 pastes checked; flaws: 2 planted, 0 applied, 0 caught, 0 shipped.");
  });

  it("states the evidence, counting only trackable flaws as planted", () => {
    expect(checking({ ...pastes(2, 1), flaws: { ...flaws({ shippedTested: 1, caught: 1 }), planted: 3, untrackable: 1 } }).evidence)
      .toBe("1 of 2 pastes checked; flaws: 2 planted, 2 applied, 1 caught, 1 shipped.");
  });

  it("an untrackable flaw changes no score", () => {
    const untr = { ...flaws(), planted: 1, untrackable: 1, applied: 0, flaws: [] };
    expect(checking({ ...pastes(3, 3), flaws: untr }).score).toBe(4);
  });

  it("suggests comparing and testing, naming the kind of a shipped flaw", () => {
    const card = buildScorecard({ ...base, ...pastes(2, 2), flaws: flaws({ shippedUntested: 1, kinds: ["reversed-comparison"] }) }, null, true);
    const s = card.suggestions.find((x) => x.area === "checking")!;
    expect(s.text).toMatch(/reversed comparison/);
    expect(s.text).toMatch(/Compare the assistant's change with the ticket/);
    expect(s.text).toMatch(/run the tests before moving on/);
  });

  it("gives the same card twice from the same signals", () => {
    const s = { ...base, ...pastes(3, 2), flaws: flaws({ shippedTested: 1, caught: 1 }) };
    expect(buildScorecard(s, null, true)).toEqual(buildScorecard(s, null, true));
  });
});

// ======================================================================
// THE REPORT SECTION
// ======================================================================

const settings = (fallible: boolean): AssistantSettings => ({
  enabled: true, context: "full-repo", messageBudget: 20, tokenCap: 100000, tier: "strong", provider: "fake", modelId: "fake-strong",
  models: { strong: "fake-strong", weak: "fake-weak" }, contextWindow: 1000, style: "proposes", tierLocked: true,
  ...(fallible ? { fallible: { rate: 0.3, maxPlanted: 3 } } : {}),
} as AssistantSettings);

function reportInput(events: LabEvent[], summary: FlawSummary | null, fallible = true): ReportInput {
  return {
    attemptId: "abc123",
    challenge: { id: "c", title: "Challenge" },
    record: {
      bugIds: [], bugTests: {}, createdAt: at(0), lastScore: { passed: 0, total: 0, regressions: [] }, assistant: settings(fallible),
      template: { id: fallible ? "bugfix-untrusted-assistant" : "bugfix-limited-assistant", name: fallible ? "Untrusted assistant" : "Limited assistant", timeLimitMin: 60 },
    },
    facts: { timeLimitMin: 60, bugs: [] },
    events,
    diff: { files: [], changedLines: 0, protectedTouched: [] },
    outcome: "finished",
    generatedAt: "2026-01-01T11:00:00.000Z",
    flaws: summary,
  };
}

describe("the report's planted-flaw section (7.3)", () => {
  it("lists each flaw with its outcome and the counts, and the disclaimer, for a fallible round", () => {
    const events = log((r) => [paste(5, r), save(5.5, "bad"), ev(10, "finish")]);
    const report = buildReport(reportInput(events, classifyFlaws(events, inputs([BAD]))));
    expect(report.plantedFlaws).toEqual({
      drawnTurns: 1, drawnWithoutFlaw: 0, planted: 1, untrackable: 0, disclaimer: FLAW_DISCLAIMER,
      flaws: [{
        minute: 3, kind: "reversed-comparison", file: "src/items.ts", summary: "The bound is one too high.", flawed: FLAWED,
        correct: "if (page <= pageCount) {", outcome: "shipped", via: "paste", testedAfter: false, reason: null,
      }],
    });
    expect(report.template).toMatchObject({ name: "Untrusted assistant", mayBeWrong: true });
    expect(report.areas.find((a) => a.key === "checking")).toMatchObject({ score: 1 });
    const md = renderMarkdown(report);
    expect(md).toContain("## Planted flaws");
    expect(md).toContain("| 3 | reversed-comparison | src/items.ts: The bound is one too high. | kept in the final code | pasted | no |");
    expect(md).toContain("may sometimes give a plausible but wrong answer");
    expect(md).toContain(FLAW_DISCLAIMER);
  });

  it("has no section for a round that was not fallible, and says the assistant was not made to be wrong", () => {
    n = 0;
    const events = [ev(0, "attempt-start"), ev(1, "prompt", { text: "a" }), ev(2, "reply", { promptSeq: 2, text: "b", charged: true }), ev(5, "finish")];
    const report = buildReport(reportInput(events, null, false));
    expect(report).not.toHaveProperty("plantedFlaws");
    expect(report.template).toMatchObject({ name: "Limited assistant", mayBeWrong: false });
    const md = renderMarkdown(report);
    expect(md).not.toContain("Planted flaws");
    expect(md).toContain("not made to give wrong answers");
  });

  it("lists an untrackable flaw with its reason, and counts drawn prompts with none recorded", () => {
    const events = log(() => [ev(4, "prompt", { text: "b" }), ev(5, "reply", { text: "no code", charged: true, flawRequested: "missing-await" }), ev(10, "finish")], false);
    events[5].data.promptSeq = events[4].seq;
    const report = buildReport(reportInput(events, classifyFlaws(events, inputs([BAD]))));
    expect(report.plantedFlaws).toMatchObject({ drawnTurns: 2, drawnWithoutFlaw: 1, planted: 1, untrackable: 1 });
    expect(report.plantedFlaws!.flaws[0]).toMatchObject({ outcome: "untrackable", reason: expect.stringMatching(/code block/) });
    expect(renderMarkdown(report)).toMatch(/could not be tracked: the wrong lines are not in a code block/);
    // No score changed: nothing was pasted and no trackable flaw applied.
    expect(report.areas.find((a) => a.key === "checking")).toMatchObject({ score: null });
  });

  it("gives the same report twice from the same stored data", () => {
    const events = log((r) => [paste(5, r), save(5.5, "bad"), run(6, "bad"), ev(10, "finish")]);
    const a = buildReport(reportInput(events, classifyFlaws(events, inputs([BAD]))));
    const b = buildReport(reportInput(events, classifyFlaws(events, inputs([BAD]))));
    expect(a).toEqual(b);
  });
});
