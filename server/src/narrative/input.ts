import { redact } from "../assistant/providerErrors.js";
import { stageKey, unitsOf } from "../grading/outcome.js";
import type { Report } from "../grading/report.js";
import { buildTimeline, cut, type ReplayStep } from "../replay/timeline.js";
import type { AttemptRecord, LabEvent } from "../store/Store.js";

/**
 * WHAT THE NARRATIVE'S MODEL IS GIVEN (design.md decision 6): a summary of the report and a
 * compact form of the session log, one line per event, so it can cite events by number.
 *
 * Both are built from allow-lists, so no workspace file content, snapshot, credential, or
 * fallible round's rate or cap can reach the provider:
 *   - the report's fields are picked one by one (planted flaws lose their code),
 *   - of the reference fixes, only the words for a bug or stage that the candidate explained are
 *     sent, to judge the explanation by; the report already shows them,
 *   - the log lines come from the replay timeline's steps, which already leave hashes and
 *     hidden settings out, and pasted or saved text is not in the log at all,
 *   - anything shaped like a key in what the candidate typed is masked.
 *
 * A pure function: the same attempt gives the same text twice.
 */

/** Longest text kept from each kind of event. */
export const CUT = { prompt: 300, reply: 200, command: 200, summary: 200, testName: 120 };
/** Above this many lines, consecutive saves of one file become one line. */
export const MERGE_ABOVE_LINES = 600;

/** The measurements the model may see. A field added to Signals is not sent until it is listed here. */
const SIGNAL_KEYS = [
  "logComplete", "bugCount", "totalMinutes", "timeLimitMin", "overTime", "runs", "firstRun", "changesBeforeFirstRun",
  "fixedPerRun", "maxFixedInOneRun", "fixMinutes", "saves", "savesBetweenRuns", "regressionsIntroduced", "regressionsAtEnd",
  "changedLines", "minimalFixLines", "unrelatedFiles", "protectedTouched", "fixedByMark", "marksMinutes",
  "longestStallMinutes", "prompts", "specificPrompts", "broadPrompts", "messagesUsed", "messageBudget", "aiPastes",
  "checkedPastes", "medianMinutesReplyToPaste", "pastes", "pastedChars", "terminalCommands",
] as const;

/** In a staged round the measurements that count bugs count stages, so they are sent under these names. */
const STAGED_NAMES: Partial<Record<(typeof SIGNAL_KEYS)[number], string>> = {
  bugCount: "stageCount", fixedPerRun: "newlyPassedPerRun", maxFixedInOneRun: "maxNewlyPassedInOneRun", fixMinutes: "firstPassedMinutes",
  minimalFixLines: "referenceChangeLines", fixedByMark: "passedByMark",
};

/** The keys of the areas the report scores: the ones the model writes a paragraph for. */
export const scoredAreas = (report: Report) => report.areas.filter((a) => a.score !== null).map((a) => a.key);

/** What the candidate explained, each with what the report says is right. `id` is a ticket's, or S2 for stage 2. */
export function explained(report: Report): { id: string; problem: string; reference: string; explanation: string }[] {
  const all = report.stages
    ? report.stages.flatMap((s) => (s.status === "not reached" ? [] : [{ id: stageKey(s.number), problem: s.title, reference: s.approach, explanation: s.explanation }]))
    : report.tickets.map((t) => ({ id: t.id, problem: t.ticket, reference: t.fix, explanation: t.explanation }));
  return all.flatMap((x) => (x.explanation ? [{ ...x, explanation: x.explanation }] : []));
}

function reportSummary(report: Report): object {
  const signals = (report.signals ?? {}) as unknown as Record<string, unknown>;
  const flaws = report.plantedFlaws?.flaws.map((f) => ({
    minute: f.minute, kind: f.kind, file: f.file, outcome: f.outcome, testedAfter: f.testedAfter,
  }));
  return {
    outcome: report.outcome,
    timeRanOut: report.timeRanOut === true,
    finalScore: report.finalScore,
    band: report.band,
    bandRule: report.bandRule,
    areas: report.areas.map((a) =>
      a.score === null
        ? { key: a.key, label: a.label, notScored: a.reason ?? "" }
        : { key: a.key, label: a.label, score: a.score, rule: a.rule, evidence: a.evidence },
    ),
    ...(report.stages
      ? { stages: report.stages.map((s) => (s.status === "not reached" ? s : { number: s.number, status: s.status, title: s.title })) }
      : { tickets: report.tickets.map((t) => ({ id: t.id, status: t.status, kind: t.category })) }),
    suggestions: report.suggestions.map((s) => ({ area: s.area, text: s.text })),
    signals: Object.fromEntries(SIGNAL_KEYS.map((k) => [(report.stages && STAGED_NAMES[k]) || k, signals[k]])),
    ...(flaws ? { plantedFlaws: flaws } : {}),
  };
}

const quoted = (text: string, n: number) => `"${cut(text, n)}"`;

/** A step as `kind short summary`. */
function describe(step: ReplayStep, targets: Set<string>, unit: "bugs" | "stages"): string {
  switch (step.kind) {
    case "start": {
      const { template, assistant: a } = step.data;
      const who = a.enabled ? `on (${a.context === "current-file" ? "current file only" : "full repository"})` : "off";
      return `start ${template ? `round ${quoted(template.name, 80)}, ` : ""}assistant ${who}`;
    }
    case "save":
      return `save ${step.data.path}`;
    case "open":
      return `open ${step.data.path}`;
    case "paste": {
      const from = step.data.fromReply !== null ? ` from reply #${step.data.fromReply} (${step.data.match} match)` : "";
      return `paste ${step.data.lines} lines into ${step.data.path}${from}`;
    }
    case "run": {
      const r = step.data;
      const name = r.final ? "final-test-run" : "test-run";
      if (r.status !== "scored") return `${name} ${r.status === "timeout" ? "stopped, too slow" : "could not run"}`;
      const list = (names: string[]) => names.map((n) => cut(n, CUT.testName)).join("; ");
      // An earlier stage's failing test is both a stage's test and a regression: it is named once.
      const failing = r.tests.filter((t) => t.status !== "passed" && targets.has(t.name) && !r.regressions.includes(t.name)).map((t) => t.name);
      return [
        `${name} ${r.passed} of ${r.total} ${unit} passing`,
        failing.length ? `; failing: ${list(failing)}` : "",
        r.regressions.length ? `; other tests failing: ${list(r.regressions)}` : "",
      ].join("");
    }
    case "stage":
      return `stage-unlocked ${step.data.stage ?? "?"} ${quoted(step.data.title, 80)}`;
    case "prompt": {
      const d = step.data;
      const attached = [d.openFile ? `file ${d.openFile}` : "", d.selection ? "selection" : "", d.testOutput ? "test output" : ""].filter(Boolean);
      return `prompt ${quoted(d.text, CUT.prompt)}${attached.length ? ` (attached: ${attached.join(", ")})` : ""}`;
    }
    case "steer":
      return `steer ${quoted(step.data.text, CUT.prompt)}${step.data.delivered ? "" : " (not delivered)"}`;
    case "reply":
      return step.data.text.trim() ? `reply ${quoted(step.data.text, CUT.reply)}` : `reply failed or empty`;
    case "flaw":
      return `planted-flaw ${step.data.kind}${step.data.file ? ` in ${step.data.file}` : ""}: ${cut(step.data.summary, CUT.summary)}`;
    case "terminal": {
      const exit = step.data.exitStatus !== null && step.data.exitStatus !== 0 ? ` (exit ${step.data.exitStatus})` : "";
      return `terminal ${quoted(step.data.command, CUT.command)}${exit}`;
    }
    case "finish":
      return step.data.trigger === "time-up" ? "finish (time ran out)" : "finish";
    case "explain":
      return step.data.skipped ? "explanations skipped" : "explanations submitted";
    case "report":
      return "report";
    case "end":
      return "attempt-end";
    case "abandon":
    case "migrated":
    case "other":
      return step.kind;
  }
}

/** The log as numbered lines. In a long session, a run of saves of one file is one line. */
export function compactLog(events: LabEvent[], createdAt: string, targetTests: string[], unit: "bugs" | "stages" = "bugs"): string[] {
  const { steps } = buildTimeline(events, createdAt);
  const targets = new Set(targetTests);
  const merge = steps.length > MERGE_ABOVE_LINES;
  const lines: string[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    let last = i;
    if (merge && step.kind === "save") {
      for (let next = steps[last + 1]; next?.kind === "save" && next.data.path === step.data.path; next = steps[last + 1]) last++;
    }
    const merged = last > i ? ` (${last - i + 1} saves, the last is #${steps[last].seq})` : "";
    lines.push(`#${step.seq} m${step.minute} ${describe(step, targets, unit)}${merged}`);
    i = last;
  }
  return lines;
}

/** The user message of the narrative request. `secrets` are the keys this server knows. */
export function narrativeInput(
  report: Report,
  events: LabEvent[],
  rec: Pick<AttemptRecord, "createdAt" | "targetTests" | "stages">,
  secrets: string[] = [],
): string {
  const keys = scoredAreas(report);
  const log = rec.stages
    ? compactLog(events, rec.createdAt, Object.values(unitsOf({ bugIds: [], bugTests: null, stages: rec.stages }).tests ?? {}).flat(), "stages")
    : compactLog(events, rec.createdAt, rec.targetTests);
  const explanations = explained(report);
  const text = [
    `Write one paragraph for each of these area keys, and no others: ${keys.join(", ") || "(none)"}.`,
    `Judge each of these explanations, and no others: ${explanations.map((e) => e.id).join(", ") || "(none)"}.`,
    "",
    "REPORT",
    JSON.stringify(reportSummary(report)),
    "",
    ...(explanations.length ? ["EXPLANATIONS (what the candidate wrote, and the reference to judge it by)", ...explanations.map((e) => JSON.stringify(e)), ""] : []),
    "EVENT LOG (#number, minute, what happened)",
    ...log,
  ].join("\n");
  return redact(text, secrets);
}
