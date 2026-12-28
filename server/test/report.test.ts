import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadChallenge } from "../src/challenges.js";
import { challengeFacts, gatherDiffStats, parsePatch } from "../src/grading/facts.js";
import { buildReport, renderMarkdown, type ReportInput } from "../src/grading/report.js";
import { FsStore } from "../src/store/FsStore.js";
import type { AttemptRecord, LabEvent } from "../src/store/Store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "lab-report-"));
const write = (root: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

describe("parsePatch", () => {
  it("lists files and counts added and removed lines", () => {
    const p = parsePatch("diff --git a/src/x.ts b/src/x.ts\nindex 1..2\n--- a/src/x.ts\n+++ b/src/x.ts\n@@ -1,3 +1,3 @@\n a\n-b\n+c\n d\n");
    expect(p).toEqual({ files: ["src/x.ts"], lines: 2 });
  });
  it("reads the real challenge patches", () => {
    const c = loadChallenge("movie-watchlist")!;
    const f = challengeFacts(c, c.bugs);
    expect(f.timeLimitMin).toBe(60);
    expect(f.bugs).toHaveLength(c.bugs.length); // every bug in the pool has a readable patch
    for (const b of f.bugs) {
      expect(b.files.length).toBeGreaterThan(0);
      expect(b.patchLines).toBeGreaterThan(0);
    }
  });
});

describe("gatherDiffStats", () => {
  it("counts changed lines of non-protected files, including added, deleted and terminal-only edits", async () => {
    const base = tmp(), work = tmp();
    write(base, "src/a.ts", "one\ntwo\nthree\n");
    write(base, "src/gone.ts", "x\ny\n");
    write(base, "tests/t.test.ts", "keep\n");
    write(base, "same.ts", "same\n");
    write(work, "src/a.ts", "one\nTWO\nthree\nfour\n"); // 1 removed, 2 added
    write(work, "src/new.md", "n1\nn2\nn3\n"); // 3 added
    write(work, "tests/t.test.ts", "changed\n");
    write(work, "same.ts", "same\n");
    const d = await gatherDiffStats(base, work, ["tests/**"]);
    expect(d.files).toEqual([
      { path: "src/a.ts", change: "modified", lines: 3 },
      { path: "src/gone.ts", change: "deleted", lines: 2 },
      { path: "src/new.md", change: "added", lines: 3 },
    ]);
    expect(d.changedLines).toBe(8);
    expect(d.protectedTouched).toEqual(["tests/t.test.ts"]);
  });
  it("reports nothing when the trees are identical", async () => {
    const a = tmp();
    write(a, "f.ts", "x\n");
    expect(await gatherDiffStats(a, a, [])).toEqual({ files: [], changedLines: 0, protectedTouched: [] });
  });
});

const T0 = Date.parse("2026-01-01T10:00:00.000Z");
const at = (m: number) => new Date(T0 + m * 60000).toISOString();
let n = 0;
const ev = (m: number, type: string, data: Record<string, unknown> = {}): LabEvent => ({ seq: ++n, ts: at(m), type, data });
const tests = (passed: string[]) => ["ta", "tb"].map((name) => ({ name, status: passed.includes(name) ? "passed" : "failed" }));
function input(over: Partial<ReportInput> = {}): ReportInput {
  n = 0;
  return {
    attemptId: "abc123",
    challenge: { id: "c", title: "Challenge" },
    record: { bugIds: ["a", "b"], bugTests: { a: ["ta"], b: ["tb"] }, createdAt: at(0), lastScore: { passed: 1, total: 2, regressions: [] } },
    facts: {
      timeLimitMin: 60,
      bugs: [
        { id: "a", ticket: "Ticket A", category: "off-by-one", fix: "Fix A", tests: ["ta"], files: ["src/a.ts"], patchLines: 2 },
        { id: "b", ticket: "Ticket B", category: "inverted", fix: "Fix B", tests: ["tb"], files: ["src/b.ts"], patchLines: 2 },
      ],
    },
    events: [
      ev(0, "attempt-start"),
      ev(1, "test-run", { status: "scored", score: { passed: 0, total: 2, regressions: [] }, tests: tests([]), changedFiles: [] }),
      ev(5, "file-save", { path: "src/a.ts" }),
      ev(6, "finish"),
      ev(6.5, "test-run", { status: "scored", score: { passed: 1, total: 2, regressions: [] }, tests: tests(["ta"]), changedFiles: [] }),
      ev(9, "explain-submit", { answers: { T1: "Off by one in the offset." } }),
    ],
    diff: { files: [{ path: "src/a.ts", change: "modified", lines: 2 }], changedLines: 2, protectedTouched: [] },
    outcome: "finished",
    generatedAt: "2026-01-01T11:00:00.000Z",
    ...over,
  };
}

describe("report", () => {
  it("names the stack without changing anything else, and a report saved without one still renders", () => {
    const without = buildReport(input());
    const withStack = buildReport(input({ challenge: { id: "c", title: "Challenge", stack: "Django" } }));
    expect(withStack).toEqual({ ...without, challenge: { id: "c", title: "Challenge", stack: "Django" } });
    expect(renderMarkdown(withStack)).toContain("- Stack: Django\n");
    expect(renderMarkdown(without)).not.toContain("Stack");
  });

  it("lists each ticket as fixed or missed with where, kind, fix and the candidate's explanation", () => {
    const r = buildReport(input());
    expect(r.tickets).toEqual([
      { id: "T1", ticket: "Ticket A", status: "fixed", file: "src/a.ts", category: "off-by-one", fix: "Fix A", explanation: "Off by one in the offset." },
      { id: "T2", ticket: "Ticket B", status: "missed", file: "src/b.ts", category: "inverted", fix: "Fix B", explanation: null },
    ]);
    expect(r.explanations).toEqual({ status: "submitted", answered: 1 });
  });

  it("is repeatable: the same stored data gives the same report apart from the generation time", () => {
    const a = buildReport(input({ generatedAt: "2026-01-01T11:00:00.000Z" }));
    const b = buildReport(input({ generatedAt: "2027-06-01T00:00:00.000Z" }));
    const { generatedAt: _a, ...restA } = a;
    const { generatedAt: _b, ...restB } = b;
    expect(restA).toEqual(restB);
    expect(renderMarkdown({ ...a, generatedAt: "" })).toBe(renderMarkdown({ ...b, generatedAt: "" }));
  });

  it("marks prompt quality and checking the AI as not applicable and explanations as not graded", () => {
    const r = buildReport(input());
    expect(r.areas.find((x) => x.key === "prompts")).toMatchObject({ score: null, reason: "no assistant in this round" });
    expect(r.areas.find((x) => x.key === "explanation")!.score).toBeNull();
  });

  it("says when explanations were skipped or never given", () => {
    const skipped = input();
    skipped.events[skipped.events.length - 1] = ev(9, "explain-submit", { skipped: true });
    const r = buildReport(skipped);
    expect(r.explanations.status).toBe("skipped");
    expect(r.notes.join(" ")).toMatch(/skipped/);
    expect(r.tickets[0].explanation).toBeNull();
  });

  it("says an abandoned attempt was abandoned", () => {
    const r = buildReport(input({ outcome: "abandoned", events: input().events.filter((e) => e.type !== "finish" && e.type !== "explain-submit") }));
    expect(r.outcome).toBe("abandoned");
    expect(r.notes.join(" ")).toMatch(/abandoned/);
    expect(renderMarkdown(r)).toMatch(/abandoned/);
  });

  it("notes a final run that could not be scored and keeps the last valid score", () => {
    const i = input();
    i.events[4] = ev(6.5, "test-run", { status: "errored", score: i.record.lastScore, tests: [], changedFiles: [] });
    const r = buildReport(i);
    expect(r.finalRun).toMatchObject({ status: "errored", note: expect.stringMatching(/could not be scored/) });
    expect(r.finalScore).toEqual({ passed: 1, total: 2, regressions: [] });
  });

  it("explains an incomplete log", () => {
    const i = input();
    i.events.shift();
    i.events.unshift(ev(0, "migrated", {}));
    const r = buildReport(i);
    expect(r.signals.logComplete).toBe(false);
    expect(r.areas.find((a) => a.key === "reproduce")!.score).toBeNull();
    expect(r.notes.join(" ")).toMatch(/partway/);
  });

  it("shows tickets as not known, not missed, when the log holds no test results", () => {
    const i = input();
    i.events = [ev(0, "migrated"), ev(1, "file-save", { path: "src/a.ts" })];
    i.record.lastScore = { passed: 6, total: 6, regressions: [] };
    const r = buildReport(i);
    expect(r.tickets.map((t) => t.status)).toEqual(["unknown", "unknown"]);
    expect(r.notes.join(" ")).toMatch(/not known/);
    expect(r.band).toBe("on track"); // from the recorded final score
    expect(renderMarkdown(r)).toMatch(/not known/);
  });

  it("renders Markdown that holds every area, ticket and suggestion of the JSON", () => {
    const r = buildReport(input());
    const md = renderMarkdown(r);
    for (const a of r.areas) expect(md).toContain(a.label);
    for (const t of r.tickets) {
      expect(md).toContain(t.ticket);
      expect(md).toContain(t.fix);
      expect(md).toContain(t.file);
    }
    for (const s of r.suggestions) expect(md).toContain(s.text);
    expect(md).toContain(r.band);
    expect(md).toContain("Off by one in the offset.");
    expect(md).toMatch(/not a hiring decision/);
  });
});

describe("report: the assistant (6.1)", () => {
  // A round with the weak tier in current-file mode: two prompts, one with a delivered
  // steer that reply text followed, and one turn that failed before any text (not charged).
  const settings = {
    enabled: true as const, context: "current-file" as const, messageBudget: 15, tokenCap: 500_000,
    tier: "weak" as const, provider: "gemini" as const, modelId: "gemini-weak-model",
  };
  function withAssistant(): ReportInput {
    const i = input();
    i.record.assistant = settings;
    const reply = (m: number, charged: boolean, inputTokens: number, outputTokens: number) =>
      ev(m, "reply", { text: charged ? "answer" : "", charged, usage: { inputTokens, outputTokens } });
    const [start, firstRun, ...rest] = i.events;
    i.events = [
      start, firstRun,
      ev(2, "prompt", { text: "What does removeMovie do?" }),
      ev(2.2, "steer", { text: "look at ids.ts too", delivered: true, charged: true }),
      reply(2.5, true, 1200, 300),
      ev(3, "prompt", { text: "And the sort?" }),
      ev(3.1, "steer", { text: "never mind", delivered: false, charged: false }),
      reply(3.2, false, 800, 0),
      ev(4, "prompt", { text: "Thanks" }),
      reply(4.1, true, 900, 100),
      ...rest,
    ];
    return i;
  }

  it("names the provider, model, context, budget, messages used and tokens used", () => {
    expect(buildReport(withAssistant()).assistant).toEqual({
      enabled: true,
      provider: "gemini",
      modelId: "gemini-weak-model",
      tier: "weak",
      context: "current-file",
      messageBudget: 15,
      messagesUsed: 3, // two charged replies and one charged steer
      tokens: { input: 2900, output: 400, total: 3300 },
      modelsUsed: [], // these replies name no model
    });
    const md = renderMarkdown(buildReport(withAssistant()));
    expect(md).toContain("- Provider: gemini");
    expect(md).toContain("- Model: gemini-weak-model (weak tier)");
    expect(md).toContain("- Context: current file only");
    expect(md).toContain("- Messages used: 3 of 15");
    expect(md).toContain("- Tokens used: 3,300 (2,900 in, 400 out)");
    expect(md).not.toContain("Models used");
  });

  it("lists each model that answered when the candidate switched, and says when there was no message limit", () => {
    const i = withAssistant();
    i.record.assistant = { ...i.record.assistant!, messageBudget: null } as typeof i.record.assistant;
    let n = 0;
    i.events = i.events.map((e) => (e.type === "reply" ? { ...e, data: { ...e.data, modelId: n++ === 1 ? "gemini-strong-model" : "gemini-weak-model" } } : e));
    const r = buildReport(i);
    expect(r.assistant).toMatchObject({ messageBudget: null, modelsUsed: [{ modelId: "gemini-weak-model", replies: 2 }, { modelId: "gemini-strong-model", replies: 1 }] });
    const md = renderMarkdown(r);
    expect(md).toContain("- Models used: gemini-weak-model (2 replies), gemini-strong-model (1 reply)");
    expect(md).toContain("- Messages used: 3 (no limit)");
  });

  it("says there was no assistant, for rounds without one and for older records", () => {
    const off = input();
    off.record.assistant = { enabled: false, offReason: "no key" };
    for (const i of [input(), off]) {
      const r = buildReport(i);
      expect(r.assistant).toEqual({ enabled: false });
      expect(renderMarkdown(r)).toContain("## Assistant\n\nNo assistant in this round.");
    }
  });

  it("scores both assistant areas under rules version 5 (as in 2 with no planted flaw), and marks them not applicable without an assistant", () => {
    // Link each reply to the prompt before it, as the server does, and add a pasted block.
    const i = withAssistant();
    let lastPrompt = 0;
    i.events = i.events.map((e) => {
      if (e.type === "prompt") lastPrompt = e.seq;
      return e.type === "reply" ? { ...e, data: { ...e.data, promptSeq: lastPrompt } } : e;
    });
    const firstReply = i.events.find((e) => e.type === "reply")!;
    const finishAt = i.events.findIndex((e) => e.type === "finish");
    const pasteEv = ev(4.5, "paste", { path: "src/a.ts", chars: 10, lines: 1, match: { replySeq: firstReply.seq, block: 0, kind: "exact" } });
    i.events.splice(finishAt, 0, { ...pasteEv, seq: i.events[finishAt].seq - 0.5 }); // just before Finish
    const withA = buildReport(i);
    const without = buildReport(input());
    expect(withA.rulesVersion).toBe(5);
    // "What does removeMovie do?" names a function; "Thanks" names nothing; the failed turn is not counted.
    expect(withA.areas.find((a) => a.key === "prompts")).toMatchObject({
      score: 3, evidence: "1 of 2 prompts specific, 0 broad; 3 of 15 messages used.",
    });
    expect(withA.areas.find((a) => a.key === "checking")).toMatchObject({ score: 1, evidence: expect.stringMatching(/^0 of 1 paste of assistant code checked/) });
    for (const key of ["prompts", "checking"]) {
      expect(without.areas.find((a) => a.key === key)).toMatchObject({ score: null, reason: "no assistant in this round" });
    }
    // The fixture's replies name no prompt, so nothing counts: both areas say why, and the band ignores them.
    const unlinked = buildReport(withAssistant());
    expect(unlinked.areas.find((a) => a.key === "prompts")).toMatchObject({ score: null, reason: "no prompt was sent to the assistant" });
    expect(unlinked.areas.find((a) => a.key === "checking")).toMatchObject({ score: null, reason: "no assistant code was pasted" });
    expect([unlinked.band, unlinked.bandRule]).toEqual([without.band, without.bandRule]);
    // The readable report carries the rule and the evidence of both areas, and the version.
    const md = renderMarkdown(withA);
    expect(md).toContain("- Rules version: 5");
    expect(md).toContain("| Prompt quality | 3 | 3: at least 1/2 specific and at most 1 broad | 1 of 2 prompts specific, 0 broad; 3 of 15 messages used. |");
    expect(md).toMatch(/\| Checking the AI \| 1 \| 1: fewer than 1\/3 checked \| 0 of 1 paste of assistant code checked; median [\d.]+ min from reply to paste\. \|/);
    expect(renderMarkdown(unlinked)).toContain("| Checking the AI | not scored | no assistant code was pasted |  |");
  });

  it("contains no credential", () => {
    // The report only sees stored data, which never holds a key; check nothing key-like leaks in.
    const r = buildReport(withAssistant());
    expect(JSON.stringify(r) + renderMarkdown(r)).not.toMatch(/apiKey|api_key|AIza/i);
  });

  it("is repeatable for a round with replies", () => {
    const a = buildReport({ ...withAssistant(), generatedAt: "2026-01-01T11:00:00.000Z" });
    const b = buildReport({ ...withAssistant(), generatedAt: "2027-06-01T00:00:00.000Z" });
    const { generatedAt: _a, ...restA } = a;
    const { generatedAt: _b, ...restB } = b;
    expect(restA).toEqual(restB);
    expect(renderMarkdown({ ...a, generatedAt: "" })).toBe(renderMarkdown({ ...b, generatedAt: "" }));
  });
});

describe("report storage", () => {
  it("writes both files under meta/ and reads the JSON back, outside the workspace", async () => {
    const store = new FsStore(tmp());
    const rec: AttemptRecord = { id: "aaaaaa1", challengeId: "c", bugIds: [], targetTests: [], status: "ended", createdAt: at(0), endedAt: null, lastScore: null };
    await store.create(rec);
    const report = buildReport(input());
    await store.putReport("aaaaaa1", report, renderMarkdown(report));
    const meta = path.join(store.attemptDir("aaaaaa1"), "meta");
    expect(fs.existsSync(path.join(meta, "report.json"))).toBe(true);
    expect(fs.readFileSync(path.join(meta, "report.md"), "utf8")).toContain("# Challenge: report");
    expect(await store.getReport("aaaaaa1")).toEqual(JSON.parse(JSON.stringify(report)));
    expect(fs.existsSync(path.join(store.attemptDir("aaaaaa1"), "workspace", "report.json"))).toBe(false);
    expect(await store.getReport("nope000")).toBeNull();
  });
});
