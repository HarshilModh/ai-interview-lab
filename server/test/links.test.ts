import { describe, expect, it } from "vitest";
import type { ChallengeFacts, DiffStats } from "../src/grading/facts.js";
import type { FlawSummary } from "../src/grading/flaws.js";
import { buildReport, type ReportInput } from "../src/grading/report.js";
import { feedbackLinks } from "../src/replay/links.js";
import type { Runtime } from "../src/runtimes.js";
import type { AssistantSettings, LabEvent } from "../src/store/Store.js";

/**
 * Task 3.1: feedback links, one session per area. Each session is scored by the real
 * report, so a link is checked against the event the score was made from.
 */

const T0 = Date.parse("2026-01-01T10:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60000).toISOString();

const bugIds = ["a", "b", "c"];
const bugTests = { a: ["ta"], b: ["tb"], c: ["tc"] };
const facts: ChallengeFacts = {
  timeLimitMin: 60,
  bugs: bugIds.map((id) => ({ id, ticket: `Ticket ${id}`, category: "k", fix: "f", tests: [`t${id}`], files: [`src/${id}.ts`], patchLines: 2 })),
};
const noDiff: DiffStats = { files: [], changedLines: 0, protectedTouched: [] };
const assistant: AssistantSettings = { enabled: true, context: "full-repo", messageBudget: 20, tokenCap: 1000, tier: "strong", provider: "fake", modelId: "m" };

function session() {
  let seq = 0;
  const events: LabEvent[] = [];
  const ev = (min: number, type: string, data: Record<string, unknown> = {}) => {
    events.push({ seq: ++seq, ts: at(min), type, data });
    return seq;
  };
  const start = () => ev(0, "attempt-start");
  const save = (min: number, path = "src/a.ts") => ev(min, "file-save", { path, bytes: 10 });
  const run = (min: number, passed: string[], extra: { regressions?: string[]; changedFiles?: unknown[] } = {}) => {
    const regressions = extra.regressions ?? [];
    return ev(min, "test-run", {
      status: "scored",
      score: { passed: passed.length, total: 3, regressions },
      tests: ["ta", "tb", "tc", ...regressions].map((name) => ({ name, status: passed.includes(name) ? "passed" : "failed" })),
      changedFiles: extra.changedFiles ?? [],
    });
  };
  const finish = (min: number) => ev(min, "finish", { trigger: "candidate" });
  const prompt = (min: number, text: string) => {
    const p = ev(min, "prompt", { text });
    ev(min, "reply", { promptSeq: p, text: "ok", charged: true });
    return p;
  };
  const paste = (min: number, replySeq: number) => ev(min, "paste", { path: "src/a.ts", chars: 9, lines: 1, match: { replySeq, block: 0, kind: "exact" } });

  const links = (over: { diff?: DiffStats; flaws?: FlawSummary; assistant?: AssistantSettings; runtime?: Runtime } = {}) => {
    const record: ReportInput["record"] = { bugIds, bugTests, createdAt: at(0), lastScore: null, assistant: over.assistant };
    const report = buildReport({
      attemptId: "x", challenge: { id: "c", title: "C" }, record, facts: { ...facts, runtime: over.runtime }, events,
      diff: over.diff ?? noDiff, outcome: "finished", generatedAt: at(99), flaws: over.flaws ?? null,
    });
    return { report, ...feedbackLinks(events, report, { bugIds, bugTests, createdAt: at(0), runtime: over.runtime }) };
  };
  return { events, ev, start, save, run, finish, prompt, paste, links };
}

const area = (r: ReturnType<ReturnType<typeof session>["links"]>, key: string) => r.report.areas.find((a) => a.key === key)!;

describe("feedback links", () => {
  it("reproduce links to the first run, a test run or a command that runs the tests", () => {
    const s = session();
    s.start();
    s.save(1);
    const first = s.run(2, []);
    s.run(3, ["ta"]);
    s.finish(4);
    expect(s.links().areas.reproduce).toEqual([first]);

    const t = session();
    t.start();
    const cmd = t.ev(1, "terminal-cmd", { command: "npm test" });
    t.run(2, []);
    t.finish(3);
    expect(t.links().areas.reproduce).toEqual([cmd]);

    // The challenge's runtime decides which commands count, for the score and the link alike.
    const p = session();
    p.start();
    const pytest = p.ev(1, "terminal-cmd", { command: "pytest" });
    const run = p.run(2, []);
    p.finish(3);
    expect(p.links({ runtime: "python" }).areas.reproduce).toEqual([pytest]);
    expect(p.links().areas.reproduce).toEqual([run]);
  });

  it("reproduce with no run before Finish links to the finish event", () => {
    const s = session();
    s.start();
    s.save(1);
    const finish = s.finish(2);
    s.run(3, []); // the system's final run is not the candidate's
    const r = s.links();
    expect(area(r, "reproduce").score).toBe(1);
    expect(r.areas.reproduce).toEqual([finish]);
  });

  it("task breakdown links to the first run that newly fixed the most bugs", () => {
    const s = session();
    s.start();
    s.run(1, []);
    s.run(2, ["ta"]);
    const two = s.run(3, ["ta", "tb", "tc"]);
    s.finish(4);
    const r = s.links();
    expect(area(r, "breakdown").score).toBe(3); // the most fixed in one run was 2
    expect(r.areas.breakdown).toEqual([two]);
  });

  it("testing discipline links to the run left with a regression", () => {
    const s = session();
    s.start();
    s.run(1, []);
    s.save(2);
    const bad = s.run(3, ["ta"], { regressions: ["other"] });
    s.finish(4);
    const r = s.links();
    expect(r.report.signals.regressionsAtEnd).toBe(1);
    expect(r.areas.discipline).toEqual([bad]);
  });

  it("testing discipline otherwise links to the run preceded by the most saves", () => {
    const s = session();
    s.start();
    s.save(1);
    s.run(2, []);
    s.save(3);
    s.save(4);
    s.save(5);
    const most = s.run(6, []);
    s.save(7);
    s.run(8, ["ta"]);
    s.finish(9);
    expect(s.links().areas.discipline).toEqual([most]);
  });

  it("code quality links to the first save of each file no fix needed and each protected file", () => {
    const s = session();
    s.start();
    s.save(1, "src/a.ts");
    const protectedSave = s.save(2, "tests/t.test.ts");
    const unrelated = s.save(3, "./src/other.ts");
    s.save(4, "src/other.ts");
    s.run(5, ["ta"]);
    s.finish(6);
    const diff: DiffStats = {
      files: [{ path: "src/a.ts", change: "modified", lines: 2 }, { path: "src/other.ts", change: "modified", lines: 2 }],
      changedLines: 4, protectedTouched: ["tests/t.test.ts"],
    };
    expect(s.links({ diff }).areas.quality).toEqual([protectedSave, unrelated]);
  });

  it("code quality links to the run that first saw an unrelated file changed in the terminal", () => {
    const s = session();
    s.start();
    s.run(1, []);
    const seen = s.run(2, ["ta"], { changedFiles: [{ path: "notes.md", change: "added", hash: "h" }] });
    s.finish(3);
    const diff: DiffStats = { files: [{ path: "notes.md", change: "added", lines: 1 }], changedLines: 1, protectedTouched: [] };
    expect(s.links({ diff }).areas.quality).toEqual([seen]);
  });

  it("code quality with nothing wrong links to the final run", () => {
    const s = session();
    s.start();
    s.run(1, []);
    s.save(2);
    s.finish(3);
    const final = s.run(4, ["ta"]);
    expect(s.links({ diff: { files: [{ path: "src/a.ts", change: "modified", lines: 2 }], changedLines: 2, protectedTouched: [] } }).areas.quality).toEqual([final]);
  });

  it("time management links to each run that fixed a bug, then the event that ends the longest stall", () => {
    const s = session();
    s.start();
    const fixA = s.run(2, ["ta"]);
    const afterStall = s.save(30, "src/b.ts");
    const fixB = s.run(31, ["ta", "tb"]);
    s.finish(33);
    const r = s.links();
    expect(r.report.signals.longestStallMinutes).toBe(28);
    expect(r.areas.time).toEqual([fixA, fixB, afterStall]);
  });

  it("prompt quality links to the broad prompts, then the other vague ones", () => {
    const s = session();
    s.start();
    const vague = s.prompt(1, "hmm why is this odd");
    s.prompt(2, "why does src/a.ts return 500?");
    const broad = s.prompt(3, "fix all the bugs");
    s.finish(4);
    const r = s.links({ assistant });
    expect(area(r, "prompts").score).not.toBeNull();
    expect(r.areas.prompts).toEqual([broad, vague]);
  });

  it("checking the AI links to the unchecked paste, and so does its suggestion", () => {
    const s = session();
    s.start();
    s.run(1, []);
    const p = s.prompt(2, "why does src/a.ts fail?");
    s.paste(3, p + 1);
    s.run(4, ["ta"]); // checks the first paste
    const unchecked = s.paste(5, p + 1);
    s.finish(6);
    const r = s.links({ assistant });
    expect(area(r, "checking").score).toBe(2);
    expect(r.areas.checking).toEqual([unchecked]);
    const i = r.report.suggestions.findIndex((x) => x.area === "checking");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(r.suggestions[i]).toEqual([unchecked]);
  });

  it("checking the AI links to a shipped planted flaw first", () => {
    const s = session();
    s.start();
    const p = s.prompt(1, "why does src/a.ts fail?");
    const flawSeq = s.ev(2, "planted-flaw", { promptSeq: p });
    const unchecked = s.paste(3, p + 1);
    s.finish(4);
    const flaws: FlawSummary = {
      drawn: 1, drawnNoFlaw: 0, planted: 1, untrackable: 0, applied: 1, caught: 0, shipped: 1, shippedTested: 0, shippedUntested: 1,
      flaws: [{
        promptSeq: p, replySeq: p + 1, minute: 1, kind: "off-by-one", requestedKind: null, file: "src/a.ts", summary: "s",
        flawed: "x", correct: "y", trackable: true, reason: null, outcome: "shipped", via: "paste", testedAfter: false,
      }],
    };
    expect(s.links({ assistant, flaws }).areas.checking).toEqual([flawSeq, unchecked]);
  });

  it("links a ticket to the first run where its tests pass, and null when none did", () => {
    const s = session();
    s.start();
    s.run(1, []);
    const first = s.run(2, ["ta"]);
    s.run(3, ["ta", "tc"]);
    const c = 4;
    s.finish(5);
    expect(s.links().tickets).toEqual({ T1: first, T2: null, T3: c });
  });

  it("gives no links to areas that are not scored, and each suggestion its area's links", () => {
    const s = session();
    s.start();
    s.save(1);
    s.finish(2);
    const r = s.links();
    expect(Object.keys(r.areas).sort()).toEqual(r.report.areas.filter((a) => a.score !== null).map((a) => a.key).sort());
    expect(r.areas.prompts).toBeUndefined();
    expect(r.suggestions).toHaveLength(r.report.suggestions.length);
    r.report.suggestions.forEach((x, i) => expect(r.suggestions[i]).toEqual(r.areas[x.area]));
    // Every scored area points somewhere, even with nothing to point at.
    for (const links of Object.values(r.areas)) expect(links!.length).toBeGreaterThan(0);
  });

  it("is the same each time", () => {
    const s = session();
    s.start();
    s.save(1);
    s.run(2, ["ta"]);
    s.finish(3);
    expect(JSON.stringify(s.links())).toBe(JSON.stringify(s.links()));
  });
});
