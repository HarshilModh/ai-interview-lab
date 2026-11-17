import type { LabEvent, Score } from "../store/Store.js";
import type { ChallengeFacts, DiffStats } from "./facts.js";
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

export interface Report {
  rulesVersion: number;
  generatedAt: string;
  attemptId: string;
  challenge: { id: string; title: string };
  outcome: "finished" | "abandoned";
  finalScore: Score | null;
  /** How the run at Finish went; null when the attempt was abandoned or had no such run. */
  finalRun: { status: "scored" | "errored" | "timeout"; note: string | null } | null;
  band: Band;
  bandRule: string;
  areas: Area[];
  signals: Signals;
  tickets: ReportTicket[];
  suggestions: Suggestion[];
  explanations: { status: "submitted" | "skipped" | "none"; answered: number };
  notes: string[];
}

export interface ReportInput {
  attemptId: string;
  challenge: { id: string; title: string };
  record: { bugIds: string[]; bugTests: Record<string, string[]> | null; createdAt: string; lastScore: Score | null };
  facts: ChallengeFacts;
  events: LabEvent[];
  diff: DiffStats;
  outcome: "finished" | "abandoned";
  generatedAt: string;
}

/** The report as a pure function of stored data. Everything except generatedAt is repeatable. */
export function buildReport(input: ReportInput): Report {
  const { record, facts, events } = input;
  const signals = computeSignals(
    { bugIds: record.bugIds, bugTests: record.bugTests, createdAt: record.createdAt },
    events, facts, input.diff,
  );
  const card = buildScorecard(signals, record.lastScore);

  const explain = [...events].reverse().find((e) => e.type === "explain-submit");
  const answers: Record<string, string> = explain && !(explain.data as any).skipped ? ((explain.data as any).answers ?? {}) : {};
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

  const finishIdx = events.findIndex((e) => e.type === "finish");
  const finalRunEv = finishIdx === -1 ? undefined : events.slice(finishIdx).find((e) => e.type === "test-run");
  const finalStatus = (finalRunEv?.data as any)?.status as "scored" | "errored" | "timeout" | undefined;
  const finalRun = finalStatus
    ? { status: finalStatus, note: finalStatus === "scored" ? null : "The final run could not be scored, so the last valid score is shown." }
    : null;

  const notes: string[] = [];
  if (input.outcome === "abandoned") notes.push("This attempt was abandoned. The report is built from what was logged, with no final run and no explanations.");
  if (finalRun?.note) notes.push(finalRun.note);
  if (!signals.logComplete) notes.push("The session log starts partway through this attempt, so areas that need the early history are not scored.");
  if (!signals.fixedKnown) notes.push("The log holds no test results, so which tickets were fixed is not known. The final score is shown as recorded.");
  if (input.outcome === "finished" && !explain) notes.push("No explanations were given.");
  else if (explain && (explain.data as any).skipped) notes.push("The explain step was skipped, so no explanations were given.");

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
    suggestions: card.suggestions,
    explanations: { status: !explain ? "none" : (explain.data as any).skipped ? "skipped" : "submitted", answered },
    notes,
  };
}

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** The readable form of a report. Rendered from the JSON, so the two cannot disagree. */
export function renderMarkdown(r: Report): string {
  const out: string[] = [];
  const score = r.finalScore ? `${r.finalScore.passed} of ${r.finalScore.total}` : "no scored run";
  out.push(`# ${r.challenge.title}: report`, "");
  out.push(`- Outcome: ${r.outcome === "abandoned" ? "abandoned" : "finished"}`);
  out.push(`- Final score: ${score} bugs fixed`);
  out.push(`- Readiness: **${r.band}** (${r.bandRule})`);
  out.push(`- Rules version: ${r.rulesVersion}`, "");
  if (r.notes.length) out.push(...r.notes.map((n) => `> ${n}`), "");
  out.push("## Scorecard", "", "| Area | Score | Rule | Evidence |", "|---|---|---|---|");
  for (const a of r.areas) {
    out.push(`| ${a.label} | ${a.score ?? "not scored"} | ${esc(a.score === null ? (a.reason ?? "") : a.rule)} | ${esc(a.evidence)} |`);
  }
  out.push("", "## Tickets", "");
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
