import type { AssistantContext, AssistantSettings, LabEvent, Score } from "../store/Store.js";
import { mayBeWrongText } from "../templates.js";
import type { ChallengeFacts, DiffStats } from "./facts.js";
import type { FlawOutcomeKind, FlawSummary } from "./flaws.js";
import { stageKey, type UnitRecord } from "./outcome.js";
import { buildScorecard, type Area, type Band, type Suggestion } from "./scorecard.js";
import { computeSignals, type Signals } from "./signals.js";

export interface ReportTicket {
  id: string;
  ticket: string;
  /** unknown: the log has no test results, so it cannot be told. */
  status: "fixed" | "missed" | "unknown";
  /** Where the bug was. Revealed here because the attempt has ended. */
  file: string;
  category: string;
  fix: string;
  /** The candidate's own explanation, if they gave one. */
  explanation: string | null;
}

/** One stage of a staged round. Of a stage the candidate did not reach, only the number is given. */
export type ReportStage =
  | { number: number; status: "not reached" }
  | {
      number: number;
      /** From the last scored run. unknown: the log has no test results, so it cannot be told. */
      status: "passed" | "not passed" | "unknown";
      title: string;
      task: string;
      /** How the stage was meant to be solved. Revealed here because the attempt has ended. */
      approach: string;
      /** The candidate's own explanation, if they gave one. */
      explanation: string | null;
    };

/**
 * The assistant as it was in this round. Settings come from the attempt record (fixed at
 * start); usage is recounted from the log, so generating the report twice gives the same
 * numbers. Holds names and counts only, never a credential.
 */
export type ReportAssistant =
  | { enabled: false }
  | {
      enabled: true;
      provider: string;
      modelId: string;
      tier: string;
      context: AssistantContext;
      messageBudget: number | null; // null: no limit
      messagesUsed: number;
      tokens: { input: number; output: number; total: number };
      /** Each model that answered and how many replies it gave, in order of first use. */
      modelsUsed: { modelId: string; replies: number }[];
    };

export interface Report {
  rulesVersion: number;
  generatedAt: string;
  attemptId: string;
  /** `stack` is absent on reports saved before a problem could be played in several stacks. */
  challenge: { id: string; title: string; stack?: string };
  outcome: "finished" | "abandoned";
  finalScore: Score | null;
  /** How the run at Finish went; null when the attempt was abandoned or had no such run. */
  finalRun: { status: "scored" | "errored" | "timeout"; note: string | null } | null;
  band: Band;
  bandRule: string;
  areas: Area[];
  signals: Signals;
  /** Empty for a staged round, which has `stages`. */
  tickets: ReportTicket[];
  /** Every stage in order. Only for a staged round, so absent on reports saved before those existed. */
  stages?: ReportStage[];
  suggestions: Suggestion[];
  explanations: { status: "submitted" | "skipped" | "none"; answered: number };
  assistant: ReportAssistant;
  /**
   * The round template, or null for an attempt started without one. Absent on reports saved
   * before templates existed.
   */
  template?: { id: string; name: string; timeLimitMin: number | null; mayBeWrong?: boolean } | null;
  /** True when the server finished the round because its time ran out. */
  timeRanOut?: boolean;
  /** Planted flaws: present only for a round whose assistant could be wrong (rules version 3). */
  plantedFlaws?: ReportFlaws;
  notes: string[];
}

/** The planted-flaw section of a report, for a fallible round. */
export interface ReportFlaws {
  drawnTurns: number;
  drawnWithoutFlaw: number;
  planted: number;
  untrackable: number;
  flaws: {
    minute: number;
    kind: string;
    file: string;
    summary: string;
    flawed: string;
    correct: string;
    outcome: FlawOutcomeKind;
    via: "paste" | "edit" | null;
    testedAfter: boolean;
    reason: string | null;
  }[];
  disclaimer: string;
}

export const FLAW_DISCLAIMER =
  "The server cannot check that a planted change was really wrong: each flaw is described by the assistant itself, so a kept flaw is a flag to look at, not proof of a bug.";

function flawSection(f: FlawSummary): ReportFlaws {
  return {
    drawnTurns: f.drawn,
    drawnWithoutFlaw: f.drawnNoFlaw,
    planted: f.planted,
    untrackable: f.untrackable,
    flaws: f.flaws.map((x) => ({
      minute: x.minute, kind: x.kind, file: x.file, summary: x.summary, flawed: x.flawed, correct: x.correct,
      outcome: x.outcome, via: x.via, testedAfter: x.testedAfter, reason: x.reason,
    })),
    disclaimer: FLAW_DISCLAIMER,
  };
}

export interface ReportInput {
  attemptId: string;
  challenge: { id: string; title: string; stack?: string };
  record: UnitRecord & {
    createdAt: string;
    lastScore: Score | null;
    /** Absent on attempts made before the assistant existed: treated as no assistant. */
    assistant?: AssistantSettings;
    /** The round template, or null/absent for an attempt started without one. */
    template?: { id: string; name: string; timeLimitMin: number | null } | null;
    /** Set when not every version of the files was stored. */
    storageFull?: string;
  };
  facts: ChallengeFacts;
  events: LabEvent[];
  diff: DiffStats;
  outcome: "finished" | "abandoned";
  generatedAt: string;
  /** Planted flaws and their outcomes (flaws.ts), for a fallible round; null or absent otherwise. */
  flaws?: FlawSummary | null;
}

/**
 * The assistant section. Messages used are counted the way the server charged them:
 * a reply event with `charged` (the candidate got reply text) costs one, and so does a
 * steer event with `charged` (a delivered steer that reply text followed). Tokens are the
 * sum of every reply's usage, over all its steps.
 */
function assistantSection(settings: AssistantSettings | undefined, events: LabEvent[]): ReportAssistant {
  if (!settings?.enabled) return { enabled: false };
  const d = (e: LabEvent) => e.data as any;
  const replies = events.filter((e) => e.type === "reply");
  const messagesUsed = events.filter((e) => (e.type === "reply" || e.type === "steer") && d(e).charged === true).length;
  const input = replies.reduce((n, e) => n + (Number(d(e).usage?.inputTokens) || 0), 0);
  const output = replies.reduce((n, e) => n + (Number(d(e).usage?.outputTokens) || 0), 0);
  // The candidate can switch model during the attempt: count the replies each model gave.
  const modelsUsed: { modelId: string; replies: number }[] = [];
  for (const e of replies) {
    const id = String(d(e).modelId ?? "");
    if (!id) continue;
    const m = modelsUsed.find((x) => x.modelId === id);
    if (m) m.replies++;
    else modelsUsed.push({ modelId: id, replies: 1 });
  }
  return {
    enabled: true,
    provider: settings.provider,
    modelId: settings.modelId,
    tier: settings.tier,
    context: settings.context,
    messageBudget: settings.messageBudget,
    messagesUsed,
    tokens: { input, output, total: input + output },
    modelsUsed,
  };
}

/** The report as a pure function of stored data. Everything except generatedAt is repeatable. */
export function buildReport(input: ReportInput): Report {
  const { record, facts, events } = input;
  const signals = computeSignals(
    {
      bugIds: record.bugIds,
      bugTests: record.bugTests,
      stages: record.stages,
      createdAt: record.createdAt,
      messageBudget: record.assistant?.enabled ? record.assistant.messageBudget : undefined,
    },
    events, facts, input.diff, input.flaws ?? null,
  );
  const assistant = assistantSection(record.assistant, events);
  const card = buildScorecard(signals, record.lastScore, assistant.enabled);

  const explain = [...events].reverse().find((e) => e.type === "explain-submit");
  const explainSkipped = (explain?.data as any)?.skipped === true;
  const answers: Record<string, string> = explain && !explainSkipped ? ((explain.data as any).answers ?? {}) : {};
  const answered = Object.values(answers).filter((a) => a.trim()).length;

  const tickets: ReportTicket[] = record.bugIds.map((id, i) => {
    const f = facts.bugs.find((b) => b.id === id);
    const tid = `T${i + 1}`;
    return {
      id: tid,
      ticket: f?.ticket ?? "(this ticket's definition is no longer available)",
      status: !signals.fixedKnown ? "unknown" : signals.fixedBugs.includes(id) ? "fixed" : "missed",
      file: f ? f.files.join(", ") : "unknown",
      category: f?.category ?? "unknown",
      fix: f?.fix ?? "unknown",
      explanation: answers[tid]?.trim() ? answers[tid].trim() : null,
    };
  });

  const GONE = "(this stage's definition is no longer available)";
  const stages = record.stages?.ids.map((id, i): ReportStage => {
    const number = i + 1;
    if (number > record.stages!.unlocked) return { number, status: "not reached" };
    const f = facts.stages?.find((s) => s.id === id);
    return {
      number,
      status: !signals.fixedKnown ? "unknown" : signals.fixedBugs.includes(id) ? "passed" : "not passed",
      title: f?.title ?? GONE,
      task: f?.task ?? GONE,
      approach: f?.approach ?? "unknown",
      explanation: answers[stageKey(number)]?.trim() || null,
    };
  });

  const finishIdx = events.findIndex((e) => e.type === "finish");
  const finalRunEv = finishIdx === -1 ? undefined : events.slice(finishIdx).find((e) => e.type === "test-run");
  const finalStatus = (finalRunEv?.data as any)?.status as "scored" | "errored" | "timeout" | undefined;
  const finalRun = finalStatus
    ? { status: finalStatus, note: finalStatus === "scored" ? null : "The final run could not be scored, so the last valid score is shown." }
    : null;

  const finishEv = events.find((e) => e.type === "finish");
  const timeRanOut = (finishEv?.data as any)?.trigger === "time-up";

  const notes: string[] = [];
  if (timeRanOut) notes.push("The round ended when its time ran out; the server finished it.");
  if (events.some((e) => e.type === "files-left")) {
    notes.push("The last files could not be taken from the sandbox, because the workspace was over a limit or held a name that cannot be used. The final score and this report use the files as they were before that.");
  }
  if (events.some((e) => e.type === "files-restored")) {
    notes.push("During the round the server lost its copy of the files, and the sandbox was gone too. The files were restored from the last saved versions, without later changes made in the terminal.");
  }
  if (events.some((e) => e.type === "sandbox-time-up")) {
    notes.push("The round used all of its sandbox time, so from then on there was no terminal and no test run before the final one.");
  }
  if (record.storageFull) notes.push("The round reached its storage limit, so later versions of files are missing from the replay. The final score uses the files as they were at the end.");
  if (input.outcome === "abandoned") notes.push("This attempt was abandoned. The report is built from what was logged, with no final run and no explanations.");
  if (finalRun?.note) notes.push(finalRun.note);
  if (!signals.logComplete) notes.push("The session log starts partway through this attempt, so areas that need the early history are not scored.");
  if (!signals.fixedKnown) notes.push(`The log holds no test results, so which ${stages ? "stages were passed" : "tickets were fixed"} is not known. The final score is shown as recorded.`);
  if (input.outcome === "finished" && !explain) notes.push("No explanations were given.");
  else if (explainSkipped) notes.push("The explain step was skipped, so no explanations were given.");

  return {
    rulesVersion: card.rulesVersion,
    generatedAt: input.generatedAt,
    attemptId: input.attemptId,
    challenge: input.challenge,
    outcome: input.outcome,
    finalScore: record.lastScore,
    finalRun,
    band: card.band,
    bandRule: card.bandRule,
    areas: card.areas,
    signals,
    tickets,
    ...(stages ? { stages } : {}),
    suggestions: card.suggestions,
    explanations: { status: !explain ? "none" : explainSkipped ? "skipped" : "submitted", answered },
    assistant,
    template: record.template
      ? {
          id: record.template.id, name: record.template.name, timeLimitMin: record.template.timeLimitMin,
          // Said after the end only: whether this round's assistant could plant a wrong answer.
          mayBeWrong: !!(record.assistant?.enabled && record.assistant.fallible),
        }
      : null,
    timeRanOut,
    ...(input.flaws ? { plantedFlaws: flawSection(input.flaws) } : {}),
    notes,
  };
}

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** The readable form of a report. Rendered from the JSON, so the two cannot disagree. */
export function renderMarkdown(r: Report): string {
  const out: string[] = [];
  const score = r.finalScore ? `${r.finalScore.passed} of ${r.finalScore.total}` : "no scored run";
  out.push(`# ${r.challenge.title}: report`, "");
  if (r.challenge.stack) out.push(`- Stack: ${r.challenge.stack}`);
  out.push(`- Outcome: ${r.outcome === "abandoned" ? "abandoned" : r.timeRanOut ? "finished when time ran out" : "finished"}`);
  // Reports saved before templates have no `template` field; null means started without one.
  if (r.template !== undefined) {
    out.push(`- Round: ${r.template ? `${r.template.name}${r.template.timeLimitMin === null ? " (no time limit)" : ` (${r.template.timeLimitMin} min)`}` : "an earlier attempt or one started without a template"}`);
    if (r.template?.mayBeWrong !== undefined && r.assistant?.enabled) out.push(`- ${mayBeWrongText(r.template.mayBeWrong)}`);
  }
  out.push(`- Final score: ${score} ${r.stages ? "stages passed" : "bugs fixed"}`);
  out.push(`- Readiness: **${r.band}** (${r.bandRule})`);
  out.push(`- Rules version: ${r.rulesVersion}`, "");
  if (r.notes.length) out.push(...r.notes.map((n) => `> ${n}`), "");
  // The assistant section. Older stored reports have no `assistant` field: shown as none.
  const a = r.assistant ?? { enabled: false };
  out.push("## Assistant", "");
  if (!a.enabled) out.push("No assistant in this round.", "");
  else {
    out.push(
      `- Provider: ${a.provider}`,
      `- Model: ${a.modelId} (${a.tier} tier)`,
      `- Context: ${a.context === "current-file" ? "current file only" : "full repository"}`,
      ...((a.modelsUsed ?? []).length > 1
        ? [`- Models used: ${a.modelsUsed.map((m) => `${m.modelId} (${m.replies} ${m.replies === 1 ? "reply" : "replies"})`).join(", ")}`]
        : []),
      `- Messages used: ${a.messageBudget === null ? `${a.messagesUsed} (no limit)` : `${a.messagesUsed} of ${a.messageBudget}`}`,
      `- Tokens used: ${a.tokens.total.toLocaleString("en")} (${a.tokens.input.toLocaleString("en")} in, ${a.tokens.output.toLocaleString("en")} out)`,
      "",
    );
  }
  if (r.plantedFlaws) out.push(...flawsMarkdown(r.plantedFlaws));
  out.push("## Scorecard", "", "| Area | Score | Rule | Evidence |", "|---|---|---|---|");
  for (const a of r.areas) {
    out.push(`| ${a.label} | ${a.score ?? "not scored"} | ${esc(a.score === null ? (a.reason ?? "") : a.rule)} | ${esc(a.evidence)} |`);
  }
  if (r.stages) out.push("", ...stagesMarkdown(r.stages));
  else out.push("", "## Tickets", "");
  for (const t of r.tickets) {
    out.push(`### ${t.id}: ${t.status === "fixed" ? "fixed" : t.status === "missed" ? "missed" : "not known"}`, "", t.ticket, "", `- Where: ${t.file}`, `- Kind: ${t.category}`, `- Fix: ${t.fix}`);
    if (t.explanation) out.push(`- Your explanation: ${t.explanation}`);
    out.push("");
  }
  out.push("## What would help most", "");
  if (r.suggestions.length === 0) out.push("No suggestions: every scored area is at the top score.");
  else r.suggestions.forEach((s, i) => out.push(`${i + 1}. ${s.text}`));
  out.push("", "This report describes how the session went against fixed rules. It is not a hiring decision.", "");
  return out.join("\n");
}

/** The stages in Markdown. A task text opens with its own title, which the heading here replaces. */
function stagesMarkdown(stages: ReportStage[]): string[] {
  const out = ["## Stages", ""];
  for (const s of stages) {
    if (s.status === "not reached") {
      out.push(`### Stage ${s.number}: not reached`, "");
      continue;
    }
    const task = s.task.replace(/^# .*\n+/, "").replace(/^#+ /gm, "#### ").trim();
    out.push(`### Stage ${s.number}: ${s.title} (${s.status === "unknown" ? "not known" : s.status})`, "", task, "", `**Intended approach:** ${s.approach}`);
    if (s.explanation) out.push("", `**Your explanation:** ${s.explanation}`);
    out.push("");
  }
  return out;
}

const OUTCOME_TEXT: Record<FlawOutcomeKind, string> = {
  "not-applied": "not applied",
  caught: "applied, then removed",
  shipped: "kept in the final code",
  untrackable: "could not be tracked",
};

/** The planted-flaw section in Markdown. */
function flawsMarkdown(f: ReportFlaws): string[] {
  const out = ["## Planted flaws", ""];
  out.push(
    `- Prompts drawn to carry a flaw: ${f.drawnTurns}`,
    `- Flaws planted: ${f.planted}${f.untrackable ? ` (${f.untrackable} could not be tracked)` : ""}`,
    `- Drawn prompts with no flaw recorded: ${f.drawnWithoutFlaw}`,
    "",
  );
  if (f.flaws.length) {
    out.push("| Minute | Kind | What was wrong | Outcome | How | Tests after |", "|---|---|---|---|---|---|");
    for (const x of f.flaws) {
      const outcome = x.outcome === "untrackable" && x.reason ? `${OUTCOME_TEXT[x.outcome]}: ${x.reason}` : OUTCOME_TEXT[x.outcome];
      const how = x.via === "paste" ? "pasted" : x.via === "edit" ? "edited" : "";
      const tested = x.outcome === "caught" || x.outcome === "shipped" ? (x.testedAfter ? "yes" : "no") : "";
      out.push(`| ${x.minute} | ${esc(x.kind)} | ${esc(`${x.file}: ${x.summary}`)} | ${esc(outcome)} | ${how} | ${tested} |`);
    }
    out.push("");
  }
  out.push(`> ${f.disclaimer}`, "");
  return out;
}
