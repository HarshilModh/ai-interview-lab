import { describe, expect, it } from "vitest";
import { buildTimeline, type ReplayStep } from "../src/replay/timeline.js";
import type { LabEvent } from "../src/store/Store.js";

/** Task 1.2: the replay timeline, built from hand-written logs. */

const T0 = Date.parse("2026-01-01T10:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60000).toISOString();

function log() {
  let seq = 0;
  const events: LabEvent[] = [];
  const ev = (min: number, type: string, data: Record<string, unknown> = {}) => {
    const e = { seq: ++seq, ts: at(min), type, data };
    events.push(e);
    return e;
  };
  return { events, ev };
}

const tests = (passed: string[], all: string[]) => all.map((name) => ({ name, status: passed.includes(name) ? "passed" : "failed" }));
const byKind = (steps: ReplayStep[], kind: ReplayStep["kind"]) => steps.filter((s) => s.kind === kind);

/** A log with one event of every kind the server writes, in a plausible order. */
function fullSession() {
  const { events, ev } = log();
  ev(0, "attempt-start", {
    challengeId: "movie-watchlist",
    bugCount: 6,
    assistant: { enabled: true, context: "full-repo", messageBudget: 20, tokenCap: 200000, tier: "strong", provider: "fake", modelId: "fake-strong", style: "guide" },
    template: { id: "open", name: "Open assistant", timeLimitMin: 60 },
  });
  ev(1, "file-open", { path: "src/app.ts", source: "browser" });
  ev(2, "test-run", {
    run: 1, status: "scored",
    score: { passed: 3, total: 6, regressions: [] },
    tests: tests(["a", "b", "c"], ["a", "b", "c", "d", "e", "f"]),
    fileErrors: [], protectedChanges: [], changedFiles: [], durationMs: 900,
  });
  ev(3, "prompt", { text: "Why does   GET /items\nreturn 500?", context: "full-repo", openFile: "src/app.ts", selection: false, testOutput: true, testRun: 1 });
  ev(3.2, "steer", { promptSeq: 4, id: "s1", text: "Look at the route only", delivered: true, step: 1, reason: null, atChar: 10, charged: false });
  ev(3.5, "reply", {
    promptSeq: 4, text: "The handler never checks for a missing list.", blocks: [], toolCalls: [], usage: { inputTokens: 100, outputTokens: 20 },
    contextTokens: 100, modelId: "fake-strong", tier: "strong", provider: "fake", promptVersion: "v3", endReason: "stop", note: null, charged: true, durationMs: 400,
  });
  ev(4, "paste", { path: "src/routes/items.ts", source: "browser", chars: 40, lines: 2, match: { replySeq: 6, block: 0, kind: "exact" } });
  ev(5, "file-save", { path: "src/routes/items.ts", bytes: 1200, snapshot: "ab12", overwroteChange: false });
  ev(6, "terminal-cmd", { session: "t1", command: "npm test", exitStatus: 1, durationMs: 3000 });
  ev(7, "finish", { score: { passed: 4, total: 6, regressions: [] }, trigger: "candidate" });
  ev(7.5, "test-run", {
    run: 2, status: "scored",
    score: { passed: 4, total: 6, regressions: ["other"] },
    tests: tests(["a", "b", "c", "d"], ["a", "b", "c", "d", "e", "f", "other"]),
    fileErrors: [], protectedChanges: [{ path: "test/items.test.ts", change: "modified" }], changedFiles: [], durationMs: 900,
  });
  ev(8, "explain-submit", { answers: { T1: "Added the missing check.", T2: "" } });
  ev(8.1, "report", { outcome: "finished", band: "solid", rulesVersion: 3 });
  ev(8.1, "attempt-end", { finalScore: { passed: 4, total: 6, regressions: ["other"] }, changedFiles: [] });
  return events;
}

describe("buildTimeline", () => {
  it("has one step per event, in sequence order, numbered by the event's seq", () => {
    const events = fullSession();
    const t = buildTimeline([...events].reverse(), at(0));
    expect(t.steps.map((s) => s.seq)).toEqual(events.map((e) => e.seq));
    expect(t.steps.map((s) => s.kind)).toEqual([
      "start", "open", "run", "prompt", "steer", "reply", "paste", "save", "terminal", "finish", "run", "explain", "report", "end",
    ]);
    expect(t.startedAt).toBe(at(0));
    expect(t.migrated).toBe(false);
  });

  it("gives each step the minute from the start", () => {
    const t = buildTimeline(fullSession(), at(0));
    expect(t.steps.map((s) => s.minute)).toEqual([0, 1, 2, 3, 3.2, 3.5, 4, 5, 6, 7, 7.5, 8, 8.1, 8.1]);
  });

  it("labels a scored test run with passed of total", () => {
    const t = buildTimeline(fullSession(), at(0));
    const [first, final] = byKind(t.steps, "run");
    expect(first.label).toBe("Test run: 3 of 6 passing");
    expect(final.label).toBe("Final test run: 4 of 6 passing, 1 other test failing");
    if (first.kind !== "run" || final.kind !== "run") throw new Error("not runs");
    expect(first.data).toMatchObject({ run: 1, status: "scored", final: false, passed: 3, total: 6, regressions: [] });
    expect(first.data.tests).toHaveLength(6);
    expect(final.data).toMatchObject({ final: true, regressions: ["other"], protectedChanges: ["test/items.test.ts"] });
  });

  it("labels runs that errored or timed out", () => {
    const { events, ev } = log();
    ev(0, "attempt-start", {});
    ev(1, "test-run", { run: 1, status: "errored", score: null, tests: [], fileErrors: ["src/app.ts"] });
    ev(2, "test-run", { run: 2, status: "timeout", score: null, tests: [] });
    const runs = byKind(buildTimeline(events, at(0)).steps, "run");
    expect(runs.map((r) => r.label)).toEqual(["Test run: the tests could not run", "Test run: stopped, too slow"]);
    expect(runs[0].data).toMatchObject({ passed: null, total: null, fileErrors: ["src/app.ts"] });
  });

  it("keeps the chat, test and terminal data the replay needs", () => {
    const t = buildTimeline(fullSession(), at(0));
    const step = (kind: ReplayStep["kind"]) => byKind(t.steps, kind)[0];
    expect(step("start").data).toEqual({
      template: { name: "Open assistant", timeLimitMin: 60 },
      assistant: { enabled: true, provider: "fake", model: "fake-strong", context: "full-repo", style: "guide", messageBudget: 20 },
    });
    expect(step("start").label).toBe("Started the Open assistant round");
    expect(step("open")).toMatchObject({ label: "Opened src/app.ts", data: { path: "src/app.ts" } });
    expect(step("prompt").data).toEqual({ text: "Why does   GET /items\nreturn 500?", openFile: "src/app.ts", context: "full-repo", selection: false, testOutput: true });
    expect(step("prompt").label).toBe("Asked: Why does GET /items return 500?");
    expect(step("steer")).toMatchObject({ label: "Steered: Look at the route only", data: { promptSeq: 4, text: "Look at the route only", delivered: true, atChar: 10 } });
    expect(step("reply").data).toEqual({
      promptSeq: 4, text: "The handler never checks for a missing list.", provider: "fake", model: "fake-strong", tier: "strong",
      endReason: "stop", note: null, error: null,
    });
    expect(step("paste")).toMatchObject({
      label: "Pasted 2 lines into src/routes/items.ts from an assistant reply",
      data: { path: "src/routes/items.ts", chars: 40, lines: 2, fromReply: 6, match: "exact", tooLargeToMatch: false },
    });
    expect(step("save")).toMatchObject({ label: "Saved src/routes/items.ts", data: { path: "src/routes/items.ts", bytes: 1200 } });
    expect(step("terminal")).toMatchObject({ label: "Ran npm test", data: { command: "npm test", exitStatus: 1 } });
    expect(step("finish")).toMatchObject({ label: "Finished", data: { trigger: "candidate" } });
    expect(step("explain")).toMatchObject({ label: "Explained 1 fix", data: { skipped: false, answers: { T1: "Added the missing check.", T2: "" } } });
    expect(step("report")).toMatchObject({ label: "Report written", data: { band: "solid" } });
    expect(step("end")).toMatchObject({ label: "Attempt ended", data: { passed: 4, total: 6 } });
  });

  it("never passes through fields outside the allow-list", () => {
    const json = JSON.stringify(buildTimeline(fullSession(), at(0)));
    // A save's snapshot hash, usage, tool calls, durations and the run's file manifest stay out.
    for (const hidden of ["ab12", "snapshot", "usage", "toolCalls", "durationMs", "changedFiles", "tokenCap", "promptVersion", "challengeId"]) {
      expect(json).not.toContain(hidden);
    }
  });

  it("cuts long labels but keeps the full text in the data", () => {
    const { events, ev } = log();
    const long = "word ".repeat(40).trim();
    ev(0, "attempt-start", {});
    ev(1, "prompt", { text: long });
    const [, p] = buildTimeline(events, at(0)).steps;
    expect(p.label.length).toBeLessThanOrEqual("Asked: ".length + 60);
    expect(p.label.endsWith("…")).toBe(true);
    if (p.kind !== "prompt") throw new Error("not a prompt");
    expect(p.data.text).toBe(long);
  });

  it("labels the other endings", () => {
    const { events, ev } = log();
    ev(0, "attempt-start", { assistant: { enabled: false } });
    ev(1, "finish", { trigger: "time-up" });
    ev(2, "explain-submit", { skipped: true });
    ev(3, "abandon", { score: null });
    ev(4, "reply", { promptSeq: 1, text: "", error: { kind: "auth", message: "The key was refused." } });
    const t = buildTimeline(events, at(0));
    expect(t.steps.map((s) => s.label)).toEqual([
      "Started the attempt", "Time ran out", "Skipped the explanations", "Ended the attempt without finishing", "The assistant's reply failed",
    ]);
    expect(t.steps[0].data).toEqual({ template: null, assistant: { enabled: false } });
    expect(t.steps[4].data).toMatchObject({ error: "The key was refused." });
  });

  it("shows a fallible round's planted flaws but never its rate, cap or a key", () => {
    const { events, ev } = log();
    // An attempt-start as an older build might have logged it, with the hidden settings
    // left in: the allow-list must drop them anyway.
    ev(0, "attempt-start", {
      assistant: {
        enabled: true, provider: "claude", modelId: "claude-strong", context: "current-file", style: "proposes", messageBudget: 20,
        fallible: { rate: 0.35, maxPlanted: 2 }, apiKey: "sk-ant-api03-SECRETSECRETSECRETSECRET",
      },
      template: { id: "untrusted", name: "Untrusted assistant", timeLimitMin: 45, fallibleRate: 0.35, maxPlantedFlaws: 2 },
    });
    ev(1, "prompt", { text: "Fix the page bound" });
    ev(1.5, "planted-flaw", {
      promptSeq: 2, kind: "off-by-one", requestedKind: "off-by-one", file: "src/routes/items.ts", summary: "The page bound is one too high.",
      flawed: "if (p <= n + 1) {", correct: "if (p <= n) {", block: 0, trackable: true, reason: null,
    });
    ev(2, "reply", { promptSeq: 2, text: "Change the bound:\n```ts\nif (p <= n + 1) {\n```", modelId: "claude-strong", provider: "claude", flawRequested: "off-by-one" });
    ev(3, "prompt", { text: "And the sort?" });
    ev(3.5, "reply", { promptSeq: 5, text: "The sort is fine.", modelId: "claude-strong", provider: "claude", flawRequested: null });

    const t = buildTimeline(events, at(0));
    const flaws = byKind(t.steps, "flaw");
    expect(flaws).toHaveLength(1);
    expect(flaws[0]).toMatchObject({
      label: "Planted flaw (off-by-one) in src/routes/items.ts",
      data: { promptSeq: 2, kind: "off-by-one", file: "src/routes/items.ts", summary: "The page bound is one too high." },
    });
    const json = JSON.stringify(t);
    for (const hidden of ["0.35", "maxPlanted", "fallible", "flawRequested", "requestedKind", "sk-ant", "SECRET", "apiKey", "trackable", "if (p <= n) {"]) {
      expect(json).not.toContain(hidden);
    }
  });

  it("gives an unknown kind a generic label and no data", () => {
    const { events, ev } = log();
    ev(0, "attempt-start", {});
    ev(1, "something-new", { secret: "do-not-show", path: "x" });
    const [, s] = buildTimeline(events, at(0)).steps;
    expect(s).toEqual({ seq: 2, minute: 1, kind: "other", label: "Other event", data: null });
  });

  it("flags a log upgraded from the earliest layout and measures minutes from the record", () => {
    const { events, ev } = log();
    ev(10, "migrated", { note: "attempt upgraded from the earlier layout; no events before this point" });
    ev(12, "file-save", { path: "src/app.ts", bytes: 10, snapshot: "h" });
    const t = buildTimeline(events, at(5));
    expect(t.migrated).toBe(true);
    expect(t.startedAt).toBe(at(5));
    expect(t.steps.map((s) => [s.kind, s.minute])).toEqual([["migrated", 5], ["save", 7]]);
    expect(t.steps[0].label).toMatch(/starts here/);
  });

  it("is the same for the same log", () => {
    const events = fullSession();
    expect(JSON.stringify(buildTimeline(events, at(0)))).toBe(JSON.stringify(buildTimeline(structuredClone(events), at(0))));
  });
});
