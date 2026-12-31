import { describe, expect, it } from "vitest";
import type { ChallengeFacts, DiffStats, StageFact } from "../src/grading/facts.js";
import { buildReport, renderMarkdown, type Report, type ReportStage } from "../src/grading/report.js";
import { buildAreas, buildScorecard, buildSuggestions, type AreaKey } from "../src/grading/scorecard.js";
import type { Signals } from "../src/grading/signals.js";
import { compactLog, explained, narrativeInput } from "../src/narrative/input.js";
import { feedbackLinks } from "../src/replay/links.js";
import { buildTimeline } from "../src/replay/timeline.js";
import type { AssistantSettings, LabEvent, StageProgress } from "../src/store/Store.js";

/**
 * A staged round of five stages scored by the real rules from a made-up log: the scorecard,
 * the report's stages, the links, the timeline and what the narrative's model is sent.
 */

const T0 = Date.parse("2026-01-01T10:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60000).toISOString();
const NUMBERS = [1, 2, 3, 4, 5];
const ids = NUMBERS.map((n) => `id-${n}`);
const T = (n: number) => `tests.test_stage_${n} test_it`;
const BASE = "tests.test_base test_old";
const factOf = (n: number): StageFact => ({
  id: `id-${n}`, number: n, title: `Title ${n}`, task: `# Title ${n}\n\nTask text ${n}.\n\n## Details\n\nMore ${n}.\n`, approach: `Approach ${n}.`,
  tests: [T(n)], files: n === 5 ? ["app/cli.py"] : ["app/main.py"], patchLines: 10,
});
const assistant: AssistantSettings = { enabled: true, context: "full-repo", messageBudget: 20, tokenCap: 1000, tier: "strong", provider: "fake", modelId: "m" };

function session(limit: number | null = 45) {
  let seq = 0;
  let unlocked = 1;
  let lastPassed: number[] = [];
  const events: LabEvent[] = [];
  const ev = (min: number, type: string, data: Record<string, unknown> = {}) => {
    events.push({ seq: ++seq, ts: at(min), type, data });
    return seq;
  };
  ev(0, "attempt-start", { bugCount: 0, stageCount: 5, template: null, assistant: { enabled: false } });
  /** A run that passes the given stages; every other unlocked stage and test in `broken` fails. */
  const run = (min: number, passed: number[], broken: string[] = []) => {
    const failed = NUMBERS.slice(0, unlocked).filter((n) => !passed.includes(n));
    lastPassed = passed;
    return ev(min, "test-run", {
      run: 1, status: "scored",
      score: { passed: passed.length, total: 5, regressions: [...failed.filter((n) => n < unlocked).map(T), ...broken] },
      tests: [
        { name: BASE, status: broken.includes(BASE) ? "failed" : "passed" },
        ...NUMBERS.slice(0, unlocked).map((n) => ({ name: T(n), status: passed.includes(n) ? "passed" : "failed" })),
      ],
      changedFiles: [],
    });
  };
  const unlock = (min: number) => ev(min, "stage-unlock", { stage: ++unlocked, title: `Title ${unlocked}`, run: 1, files: [`tests/test_stage_${unlocked}.py`] });
  const progress = (): StageProgress => ({
    ids, tests: Object.fromEntries(NUMBERS.map((n) => [`id-${n}`, [T(n)]])), unlocked, passed: lastPassed.map((n) => `id-${n}`),
  });
  const report = (over: { diff?: Partial<DiffStats>; assistant?: AssistantSettings; stages?: StageFact[] } = {}): Report => {
    const facts: ChallengeFacts = { timeLimitMin: limit, bugs: [], stages: over.stages ?? NUMBERS.slice(0, unlocked).map(factOf) };
    return buildReport({
      attemptId: "abc123", challenge: { id: "c", title: "C" }, facts, events, outcome: "finished", generatedAt: at(99),
      record: { bugIds: [], bugTests: {}, stages: progress(), createdAt: at(0), lastScore: { passed: lastPassed.length, total: 5, regressions: [] }, assistant: over.assistant },
      diff: { files: [], changedLines: 0, protectedTouched: [], ...over.diff },
    });
  };
  const area = (key: AreaKey, over?: Parameters<typeof report>[0]) => report(over).areas.find((a) => a.key === key)!;
  return { events, ev, run, unlock, report, area, progress };
}
type Session = ReturnType<typeof session>;

/** Pass the first `count` stages, each at its minute, and unlock the one after it. */
function play(s: Session, minutes: number[]) {
  s.run(1, []);
  minutes.forEach((m, i) => {
    s.ev(m - 1, "file-save", { path: "app/main.py", bytes: 1 });
    s.run(m, NUMBERS.slice(0, i + 1));
    if (i < 4) s.unlock(m);
  });
  return s;
}

const main = (lines: number) => ({ files: [{ path: "app/main.py", change: "modified" as const, lines }], changedLines: lines });

describe("the scorecard of a staged round", () => {
  it("time: two stages by minute 15 and four by minute 30 is a 4, in words about stages", () => {
    const s = play(session(), [6, 14, 21, 29]);
    s.ev(40, "finish");
    const a = s.area("time");
    expect(a).toMatchObject({ score: 4, rule: "4: 2 passed by 15 min and 4 by 30 min" });
    expect(a.evidence).toMatch(/^Stages passed: 2 by 15 min and 4 by 30 min of 45/);
  });

  it.each([
    [[6, 20, 29], 3], // 1 by 15, 3 by 30
    [[20], 2],
    [[31], 1],
    [[], 1],
  ])("time: stages passed at %j score %i, on the bug-fix thresholds", (minutes, score) => {
    const s = play(session(), minutes);
    for (let m = 3; m < 45; m += 3) s.ev(m, "file-open", { path: "app/main.py" });
    s.events.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)).forEach((e, i) => (e.seq = i + 1));
    expect(s.area("time").score).toBe(score);
  });

  it("discipline: an earlier stage left broken caps it at 2 and is called a regression", () => {
    const s = play(session(), [5, 10]);
    expect(s.area("discipline").score).toBe(4);
    s.run(20, [2, 3]); // stage 1 fails again
    s.ev(21, "finish");
    const a = s.area("discipline");
    expect(a.score).toBe(2);
    expect(a.rule).toMatch(/capped at 2/);
    expect(a.evidence).toMatch(/1 regression left at the end/);
  });

  it("task breakdown is not scored, says why, and does not move the band", () => {
    const s = play(session(), [5, 10, 15, 20]);
    const r = s.report({ diff: main(40) });
    const a = r.areas.find((x) => x.key === "breakdown")!;
    expect(a).toMatchObject({ score: null, rule: "Not scored" });
    expect(a.reason).toMatch(/round itself sets the order of work/);
    expect(r.suggestions.map((x) => x.area)).not.toContain("breakdown");
    const scored = r.areas.filter((x) => x.score !== null).map((x) => x.key);
    expect(scored).toEqual(["reproduce", "discipline", "quality", "time"]);
  });

  describe("code quality", () => {
    const three = () => play(session(), [5, 10, 15]);

    it("compares the changed lines with the reference of the passed stages only", () => {
      expect(three().report({ diff: main(60) }).signals).toMatchObject({ minimalFixLines: 30, changedLines: 60, fixedBugs: ["id-1", "id-2", "id-3"] });
      expect(three().area("quality", { diff: main(60) })).toMatchObject({ score: 4, rule: "4: changed lines at most 2 times the reference change" });
      expect(three().area("quality", { diff: main(61) }).score).toBe(3);
      expect(three().area("quality", { diff: main(60) }).evidence).toBe("60 lines changed against about 30 for the stages you passed (2x).");
    });

    it("takes nothing off for a new file, whose lines count", () => {
      const files = [...main(20).files, { path: "app/new.py", change: "added" as const, lines: 45 }];
      const r = three().report({ diff: { files, changedLines: 65 } });
      expect(r.signals.unrelatedFiles).toEqual([]);
      expect(r.areas.find((a) => a.key === "quality")).toMatchObject({ score: 3, evidence: expect.stringMatching(/^65 lines changed/) });
    });

    it("takes one off for an existing file no unlocked stage needed, and names it", () => {
      const files = [...main(20).files, { path: "app/cli.py", change: "modified" as const, lines: 5 }, { path: "app/old.py", change: "deleted" as const, lines: 5 }];
      const a = three().area("quality", { diff: { files, changedLines: 30 } });
      expect(a.score).toBe(3);
      expect(a.evidence).toContain("Files no stage needed: app/cli.py, app/old.py.");
      // The same file is fine once a stage that needs it is unlocked.
      expect(play(session(), [5, 10, 15, 20]).area("quality", { diff: { files: files.slice(0, 2), changedLines: 25 } }).score).toBe(4);
    });

    it("takes nothing off for a test the candidate added, and one off for a changed given test", () => {
      const own = { protectedTouched: ["tests/test_mine.py"], protectedAdded: ["tests/test_mine.py"] };
      expect(three().area("quality", { diff: { ...main(20), ...own } }).score).toBe(4);
      const a = three().area("quality", { diff: { ...main(20), protectedTouched: ["tests/test_mine.py", "tests/test_base.py"], protectedAdded: ["tests/test_mine.py"] } });
      expect(a.score).toBe(3);
      expect(a.evidence).toContain("Protected files changed: tests/test_base.py.");
    });

    it("is 1 when no stage was passed", () => {
      const s = session();
      s.run(5, []);
      expect(s.area("quality", { diff: main(9) })).toMatchObject({ score: 1, rule: "1: no stage passed", evidence: "No stage was passed; 9 lines changed." });
    });
  });

  it("band: four of five with an average of 3 or more is on track, one of five needs work", () => {
    const four = play(session(), [6, 14, 21, 29]).report({ diff: main(40) });
    expect(four.band).toBe("on track");
    expect(four.bandRule).toMatch(/at least two thirds passed.*4 of 5 stages passed/);
    const one = play(session(), [6]).report({ diff: main(10) });
    expect(one.band).toBe("needs work");
    expect(one.bandRule).toMatch(/1 of 5 stages passed/);
    expect(play(session(), [6, 14, 21]).report({ diff: main(30) }).band).toBe("borderline");
  });

  it("without a time limit time is not scored, and the assistant areas work as before", () => {
    const s = play(session(null), [5]);
    const p = s.ev(6, "prompt", { text: "why does walk() skip a cell?" });
    s.ev(6, "reply", { promptSeq: p, text: "ok", charged: true });
    expect(s.area("time", { assistant })).toMatchObject({ score: null, reason: "this round had no time limit" });
    expect(s.area("prompts", { assistant }).score).toBe(4);
    expect(s.area("checking", { assistant }).score).toBeNull();
  });

  it("a stage whose definition is gone: nothing is scored by stage, and the final score gives the band", () => {
    const r = play(session(), [5, 10, 15, 20]).report({ stages: [factOf(1)] });
    expect(r.areas.find((a) => a.key === "quality")).toMatchObject({ score: null, reason: expect.stringMatching(/stage definitions/) });
    expect(r.bandRule).toMatch(/4 of 5 stages/);
    expect(r.stages![1]).toMatchObject({ title: expect.stringMatching(/no longer available/) });
  });

  it("a test reported twice, once failing, has not passed its stage", () => {
    const s = session();
    s.ev(1, "test-run", { status: "scored", score: { passed: 0, total: 5, regressions: [] }, tests: [{ name: T(1), status: "passed" }, { name: T(1), status: "failed" }] });
    expect(s.report().signals.fixedBugs).toEqual([]);
  });

  it("no wording mentions bugs, tickets or fixes, whatever the scores", () => {
    const signals = play(session(), [6]).report({ diff: main(10) }).signals;
    const flaw = { file: "app/main.py", kind: "off-by-one", outcome: "shipped" } as any;
    const worst: Partial<Signals>[] = [
      {}, { fixedBugs: [], fixedByMark: [0, 0, 0], runs: 0, firstRun: null, savesBetweenRuns: null, regressionsAtEnd: 2 },
      { changedLines: 900, unrelatedFiles: ["a"], protectedTouched: ["b"], longestStallMinutes: 30, changesBeforeFirstRun: 4, runs: 4, savesBetweenRuns: 9 },
      { prompts: [{ seq: 1, specific: null, broad: true }], broadPrompts: 1, aiPastes: [{ seq: 1, replySeq: 1, checked: false, minutesFromReply: 1 }] },
      { flaws: { drawn: 1, drawnNoFlaw: 0, planted: 1, untrackable: 0, applied: 1, caught: 0, shipped: 1, shippedTested: 0, shippedUntested: 1, flaws: [flaw] } },
      { perBugAvailable: false }, { fixedKnown: false }, { logComplete: false },
    ];
    for (const over of worst) {
      const s = { ...signals, ...over };
      const areas = buildAreas(s, true);
      // One area at a time too, so every suggestion is read and not only the first three.
      const tips = areas.flatMap((a) => buildSuggestions(s, [a]));
      const text = JSON.stringify([areas, tips, buildScorecard(s, { passed: 1, total: 5 }, true).bandRule]);
      expect(text).not.toMatch(/\bbugs?\b|\btickets?\b|\bfix(es)?\b(?! what your change)/i);
    }
  });
});

describe("the report's stages", () => {
  const stopped = () => {
    const s = play(session(), [5, 10]);
    s.ev(20, "finish");
    s.run(21, [1, 2]);
    s.ev(22, "explain-submit", { answers: { S1: "I walked the maze.", S2: " " } });
    return s;
  };

  it("lists passed, not passed and not reached, and of the last only the number", () => {
    const r = stopped().report();
    const one = (n: number, status: string, explanation: string | null): ReportStage =>
      ({ number: n, status, title: `Title ${n}`, task: factOf(n).task, approach: `Approach ${n}.`, explanation }) as ReportStage;
    expect(r.stages).toEqual([
      one(1, "passed", "I walked the maze."), one(2, "passed", null), one(3, "not passed", null),
      { number: 4, status: "not reached" }, { number: 5, status: "not reached" },
    ]);
    expect(r.tickets).toEqual([]);
    expect(r.explanations).toEqual({ status: "submitted", answered: 1 });
    expect(JSON.stringify(r)).not.toMatch(/id-[45]|Title [45]|test_stage_[45]/);
  });

  it("a stage passed earlier and broken at the end is not passed", () => {
    const s = play(session(), [5, 10]);
    s.run(20, [2]);
    expect(s.report().stages!.map((x) => x.status)).toEqual(["not passed", "passed", "not passed", "not reached", "not reached"]);
  });

  it("in Markdown, with the task's own heading replaced", () => {
    const md = renderMarkdown(stopped().report());
    expect(md).toContain("- Final score: 2 of 5 stages passed");
    expect(md).toContain("## Stages\n\n### Stage 1: Title 1 (passed)\n\nTask text 1.\n\n#### Details\n\nMore 1.\n\n**Intended approach:** Approach 1.\n\n**Your explanation:** I walked the maze.\n");
    expect(md).toContain("### Stage 3: Title 3 (not passed)");
    expect(md).toContain("### Stage 4: not reached\n\n### Stage 5: not reached\n\n## What would help most");
    expect(md).not.toMatch(/\bbugs?\b|tickets?/i);
  });

  it("says a stage's result is not known when the log has no results", () => {
    const s = session();
    s.events[0].type = "migrated";
    const r = s.report();
    expect(r.stages![0].status).toBe("unknown");
    expect(r.notes.join(" ")).toMatch(/which stages were passed is not known/);
  });
});

describe("links, timeline and narrative of a staged round", () => {
  it("link each unlocked stage to the first run that passed it", () => {
    const s = play(session(), [5, 10]);
    s.run(20, [2]);
    const runs = s.events.filter((e) => e.type === "test-run").map((e) => e.seq);
    const l = feedbackLinks(s.events, s.report(), { bugIds: [], bugTests: {}, stages: s.progress(), createdAt: at(0) });
    expect(l.stages).toEqual({ S1: runs[1], S2: runs[2], S3: null });
    expect(l.tickets).toEqual({});
    expect(l.areas.time!.slice(0, 2)).toEqual([runs[1], runs[2]]);
    expect(l.areas.breakdown).toBeUndefined();
  });

  it("the timeline has the unlock as its own step, and counts stages", () => {
    const s = play(session(), [5]);
    s.ev(6, "explain-submit", { answers: { S1: "a" } });
    const { steps } = buildTimeline(s.events, at(0));
    expect(steps.find((x) => x.kind === "stage")).toEqual({
      seq: 5, minute: 5, kind: "stage", label: "Unlocked stage 2: Title 2", data: { stage: 2, title: "Title 2", run: 1, files: ["tests/test_stage_2.py"] },
    });
    expect(steps.filter((x) => x.kind === "run").map((x) => x.label)).toEqual(["Test run: 0 of 5 stages passing", "Test run: 1 of 5 stages passing"]);
    expect(steps.at(-1)!.label).toBe("Explained 1 stage");

    const broken = play(session(), [5, 10]);
    broken.run(20, [2], [BASE]);
    expect(buildTimeline(broken.events, at(0)).steps.at(-1)!.label).toBe("Test run: 1 of 5 stages passing, 2 tests failing that passed before");
  });

  it("the narrative is told about stages, never about bugs or a locked stage", () => {
    const s = play(session(), [5, 10]);
    s.run(20, [2], [BASE]);
    const lines = compactLog(s.events, at(0), [T(1), T(2), T(3)], "stages");
    expect(lines).toContain('#5 m5 stage-unlocked 2 "Title 2"');
    // Stage 1 failing again is named once, among the tests that worked before.
    expect(lines.at(-1)).toMatch(new RegExp(`test-run 1 of 5 stages passing; failing: ${T(3)}; other tests failing: ${T(1)}; ${BASE}$`));
    const text = narrativeInput(s.report(), s.events, { createdAt: at(0), targetTests: [], stages: s.progress() });
    expect(text).toContain('"stages":[{"number":1,"status":"not passed","title":"Title 1"}');
    expect(text).toContain('{"number":4,"status":"not reached"}');
    expect(text).toContain('"stageCount":5');
    expect(text).not.toMatch(/\bbugs?\b|bugCount|tickets?\b|Approach|id-[45]|test_stage_[45]/i);
  });

  it("an explained stage is judged by its own approach, under the id S1", () => {
    const s = play(session(), [5]);
    s.ev(6, "explain-submit", { answers: { S1: "I walked back." } });
    expect(explained(s.report())).toEqual([{ id: "S1", problem: "Title 1", reference: "Approach 1.", explanation: "I walked back." }]);
  });
});
