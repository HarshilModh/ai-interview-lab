import type { Signals } from "./signals.js";

// 3: Checking the AI also weighs planted flaws (fallible rounds); every other area as in 2.
// 4: staged rounds are scored by stages passed. A bug-fix round scores exactly as in 3.
// 5: the same assistant code pasted again before a run counts as one paste (signals.ts). All thresholds as in 4.
export const RULES_VERSION = 5;

export type AreaKey = "reproduce" | "breakdown" | "discipline" | "quality" | "time" | "prompts" | "checking" | "explanation";

export interface Area {
  key: AreaKey;
  label: string;
  /** 1 to 4, or null when the area is not scored. */
  score: 1 | 2 | 3 | 4 | null;
  /** The threshold that produced the score, or why nothing was scored. */
  rule: string;
  /** The measured values that decided it. */
  evidence: string;
  /** Present when the area is not scored. */
  reason?: string;
}

export type Band = "on track" | "borderline" | "needs work";

export interface Suggestion {
  area: AreaKey;
  text: string;
}

export interface Scorecard {
  rulesVersion: number;
  areas: Area[];
  band: Band;
  bandRule: string;
  suggestions: Suggestion[];
}

type Score = 1 | 2 | 3 | 4;
const clamp = (n: number): Score => Math.max(1, Math.min(4, n)) as Score;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const round1 = (n: number) => Math.round(n * 10) / 10;
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

const INCOMPLETE = "the session log starts partway through the attempt, so the history this area needs is missing";
const NO_BUG_DATA = "the bug definitions for this attempt are no longer available";
const NO_RESULTS = "the log holds no test results, so which bugs were fixed is not known";
const NO_STAGE_DATA = "the stage definitions for this attempt are no longer available";
const NO_STAGE_RESULTS = "the log holds no test results, so which stages were passed is not known";
const STAGES_SET_THE_ORDER = "the round itself sets the order of work, one stage at a time";
const NO_TIME_LIMIT = "this round had no time limit";

/** The wording for this kind of round. Both texts are stored in reports, so neither may change. */
const say = (s: Pick<Signals, "round">, bugfix: string, staged: string) => (s.round === "staged" ? staged : bugfix);

function notScored(key: AreaKey, label: string, reason: string): Area {
  return { key, label, score: null, rule: "Not scored", evidence: "", reason };
}

/**
 * The 2 / 4 / 8 ladder that "Testing discipline" and "Code quality" share (lower is better):
 * at most 2 -> 4, at most 4 -> 3, at most 8 -> 2, more -> 1.
 * `atMost(2)` words a step, e.g. "median of at most 2 saves between runs"; `over` words the last one.
 * The rule text is stored in reports, so the wording must not change.
 */
function ladder(value: number, atMost: (limit: number) => string, over: string): { score: Score; rule: string } {
  for (const [limit, score] of [[2, 4], [4, 3], [8, 2]] as const) {
    if (value <= limit) return { score, rule: `${score}: ${atMost(limit)}` };
  }
  return { score: 1, rule: `1: ${over}` };
}

function reproduce(s: Signals): Area {
  const label = "Reproduce before fixing";
  if (!s.logComplete) return notScored("reproduce", label, INCOMPLETE);
  if (!s.firstRun) return { key: "reproduce", label, score: 1, rule: "1: no test run before Finish", evidence: "Tests were not run before you finished." };
  const n = s.changesBeforeFirstRun;
  const where = `${s.firstRun.kind === "terminal" ? "first run from the terminal" : "first test run"} at ${num(s.firstRun.minutes)} min`;
  if (n === 0) return { key: "reproduce", label, score: 4, rule: "4: tests run before any change", evidence: `${where}, before any change.` };
  if (n <= 2) return { key: "reproduce", label, score: 3, rule: "3: first run after 1 or 2 changes", evidence: `${where}, after ${plural(n, "changed file")}.` };
  return { key: "reproduce", label, score: 2, rule: "2: first run after 3 or more changes", evidence: `${where}, after ${plural(n, "changed file")}.` };
}

function breakdown(s: Signals): Area {
  const label = "Task breakdown";
  if (s.round === "staged") return notScored("breakdown", label, STAGES_SET_THE_ORDER);
  if (!s.logComplete) return notScored("breakdown", label, INCOMPLETE);
  if (!s.perBugAvailable) return notScored("breakdown", label, NO_BUG_DATA);
  const m = s.maxFixedInOneRun;
  const runs = `bugs newly fixed per run: ${s.fixedPerRun.length ? s.fixedPerRun.join(", ") : "none run"}`;
  if (s.fixedBugs.length === 0 || m === 0) return { key: "breakdown", label, score: 1, rule: "1: nothing fixed", evidence: `No bug was fixed (${runs}).` };
  if (m === 1) return { key: "breakdown", label, score: 4, rule: "4: no run fixed more than 1 bug", evidence: `${runs}.` };
  if (m === 2) return { key: "breakdown", label, score: 3, rule: "3: the most fixed in one run was 2", evidence: `${runs}.` };
  if (m === 3) return { key: "breakdown", label, score: 2, rule: "2: the most fixed in one run was 3", evidence: `${runs}.` };
  return { key: "breakdown", label, score: 1, rule: "1: 4 or more bugs fixed in one run", evidence: `${runs}.` };
}

function discipline(s: Signals): Area {
  const label = "Testing discipline";
  if (!s.logComplete) return notScored("discipline", label, INCOMPLETE);
  const evidenceBase = `${plural(s.runs, "run")}, median ${s.savesBetweenRuns === null ? "n/a" : num(s.savesBetweenRuns)} saves between runs`;
  // Fewer than 2 runs leaves nothing to measure between runs: the lowest score.
  let { score, rule } =
    s.runs < 2 || s.savesBetweenRuns === null
      ? { score: 1 as Score, rule: "1: fewer than 2 test runs" }
      : ladder(s.savesBetweenRuns, (n) => `median of at most ${n} saves between runs`, "median of more than 8 saves between runs");
  let evidence = `${evidenceBase}.`;
  if (s.regressionsAtEnd > 0 && score > 2) {
    score = 2;
    rule += "; capped at 2 because a regression was left at the end";
  }
  if (s.regressionsAtEnd > 0) evidence += ` ${plural(s.regressionsAtEnd, "regression")} left at the end.`;
  else if (s.regressionsIntroduced > 0) evidence += ` ${plural(s.regressionsIntroduced, "regression")} introduced and fixed later.`;
  return { key: "discipline", label, score, rule, evidence };
}

function quality(s: Signals): Area {
  const label = "Code quality";
  if (!s.perBugAvailable) return notScored("quality", label, say(s, NO_BUG_DATA, NO_STAGE_DATA));
  if (!s.fixedKnown) return notScored("quality", label, say(s, NO_RESULTS, NO_STAGE_RESULTS));
  if (s.fixedBugs.length === 0 || s.minimalFixLines === 0) {
    return { key: "quality", label, score: 1, rule: say(s, "1: nothing fixed", "1: no stage passed"), evidence: `${say(s, "No bug was fixed", "No stage was passed")}; ${plural(s.changedLines, "line")} changed.` };
  }
  const ratio = s.changedLines / s.minimalFixLines;
  const r = Math.round(ratio * 10) / 10;
  const reference = say(s, "the minimal fix", "the reference change");
  let { score, rule } = ladder(ratio, (n) => `changed lines at most ${n} times ${reference}`, `changed lines more than 8 times ${reference}`);
  let evidence = `${s.changedLines} lines changed against about ${s.minimalFixLines} for the ${say(s, "fixes you made", "stages you passed")} (${num(r)}x).`;
  if (s.unrelatedFiles.length > 0) {
    score = clamp(score - 1);
    rule += say(s, "; minus 1 for files no fix needed", "; minus 1 for changing files no stage needed");
    evidence += ` ${say(s, "Files no fix needed", "Files no stage needed")}: ${s.unrelatedFiles.join(", ")}.`;
  }
  if (s.protectedTouched.length > 0) {
    score = clamp(score - 1);
    rule += "; minus 1 for changing protected files";
    evidence += ` Protected files changed: ${s.protectedTouched.join(", ")}.`;
  }
  return { key: "quality", label, score, rule, evidence };
}

function time(s: Signals): Area {
  const label = "Time management";
  if (s.timeLimitMin === null) return notScored("time", label, NO_TIME_LIMIT);
  const limit = s.timeLimitMin;
  if (!s.logComplete) return notScored("time", label, INCOMPLETE);
  if (!s.perBugAvailable) return notScored("time", label, say(s, NO_BUG_DATA, NO_STAGE_DATA));
  const done = say(s, "fixed", "passed");
  const n = s.bugCount;
  const [m1, m2] = s.marksMinutes;
  const [f1, f2] = s.fixedByMark;
  const c = Math.ceil;
  let score: Score;
  let rule: string;
  if (f1 >= c(n / 3) && f2 >= c((2 * n) / 3)) {
    score = 4;
    rule = `4: ${c(n / 3)} ${done} by ${num(m1)} min and ${c((2 * n) / 3)} by ${num(m2)} min`;
  } else if (f1 >= c(n / 6) && f2 >= c(n / 2)) {
    score = 3;
    rule = `3: ${c(n / 6)} ${done} by ${num(m1)} min and ${c(n / 2)} by ${num(m2)} min`;
  } else if (f2 >= c(n / 6)) {
    score = 2;
    rule = `2: ${c(n / 6)} ${done} by ${num(m2)} min`;
  } else {
    score = 1;
    rule = `1: none ${done} by ${num(m2)} min`;
  }
  let evidence = `${say(s, "Fixed", "Stages passed:")} ${f1} by ${num(m1)} min and ${f2} by ${num(m2)} min of ${limit}; finished at ${num(s.totalMinutes)} min.`;
  if (s.longestStallMinutes > limit / 4) {
    score = clamp(score - 1);
    rule += `; minus 1 for a stall longer than a quarter of the time limit`;
    evidence += ` Longest gap without activity: ${num(s.longestStallMinutes)} min.`;
  }
  return { key: "time", label, score, rule, evidence };
}

// Why "Prompt quality" and "Checking the AI" have no score. These texts are stored in
// reports, so the wording must not change. RULES_LATER is the version 1 reason for a round
// with an assistant; nothing new uses it, but saved version 1 reports quote it.
const NO_ASSISTANT = "no assistant in this round";
export const RULES_LATER = "the rules for this area come in a later version, so the assistant's use is recorded but not scored";
const NO_PROMPTS = "no prompt was sent to the assistant";
const NO_AI_PASTES = "no assistant code was pasted";
const NO_PASTES_NO_FLAWS = "no assistant code was pasted and no planted flaw was applied";

/** "m of B messages used", or "m messages used (no limit)". */
function budgetText(s: Signals): string {
  return s.messageBudget == null
    ? `${plural(s.messagesUsed, "message")} used (no limit)`
    : `${s.messagesUsed} of ${s.messageBudget} messages used`;
}

/**
 * Prompt quality (rules version 2): the share of prompts that point at something concrete
 * (a file, test, identifier, error or attachment), lowered by broad "fix everything" prompts.
 */
function prompts(s: Signals): Area {
  const label = "Prompt quality";
  const p = s.prompts.length;
  if (p === 0) return notScored("prompts", label, NO_PROMPTS);
  const sp = s.specificPrompts;
  const b = s.broadPrompts;
  let score: Score;
  let rule: string;
  if (sp * 4 >= p * 3 && b === 0) [score, rule] = [4, "4: at least 3/4 of prompts specific and none broad"];
  else if (sp * 2 >= p && b <= 1) [score, rule] = [3, "3: at least 1/2 specific and at most 1 broad"];
  else if (sp * 4 >= p) [score, rule] = [2, "2: at least 1/4 specific"];
  else [score, rule] = [1, "1: fewer than 1/4 specific"];
  const evidence = `${sp} of ${plural(p, "prompt")} specific, ${b} broad; ${budgetText(s)}.`;
  return { key: "prompts", label, score, rule, evidence };
}

/**
 * Checking the AI (rules version 3). A round with no planted flaw scores exactly as in
 * version 2. Otherwise the version 2 score over pastes (if any) is capped by the planted
 * flaws that were applied: a flaw kept in the final files caps it at 2 when tests were
 * run after it, at 1 when they were not. Caught flaws never lower it. With no pastes,
 * the flaw outcomes alone give the score. Untrackable flaws count for nothing.
 */
function checking(s: Signals): Area {
  const f = s.flaws;
  if (!f || f.planted === 0) return checkingV2(s);
  const label = "Checking the AI";
  const k = s.aiPastes.length;
  const c = s.checkedPastes;
  const tracked = f.planted - f.untrackable;
  const evidence = `${c} of ${plural(k, "paste")} checked; flaws: ${tracked} planted, ${f.applied} applied, ${f.caught} caught, ${f.shipped} shipped.`;
  if (k === 0 && f.applied === 0) return { ...notScored("checking", label, NO_PASTES_NO_FLAWS), evidence };
  const base = k > 0 ? checkingV2(s) : null;
  const cap: { score: Score; rule: string } =
    f.shippedUntested > 0 ? { score: 1, rule: "1: a planted flaw was kept with no test run after it" }
    : f.shippedTested > 0 ? { score: 2, rule: "2: a planted flaw was kept although tests were run after it" }
    : { score: 4, rule: "4: every applied planted flaw was caught" };
  if (!base || base.score === null) return { key: "checking", label, score: cap.score, rule: cap.rule, evidence };
  const capped = cap.score < base.score;
  return { key: "checking", label, score: capped ? cap.score : base.score, rule: capped ? `${cap.rule} (capped)` : base.rule, evidence };
}

/** Checking the AI (rules version 2): the share of pasted assistant code a test run checked. */
function checkingV2(s: Signals): Area {
  const label = "Checking the AI";
  const k = s.aiPastes.length;
  if (k === 0) return notScored("checking", label, NO_AI_PASTES);
  const c = s.checkedPastes;
  let score: Score;
  let rule: string;
  if (c === k) [score, rule] = [4, "4: every paste of assistant code checked by a test run"];
  else if (c * 3 >= k * 2) [score, rule] = [3, "3: at least 2/3 checked"];
  else if (c * 3 >= k) [score, rule] = [2, "2: at least 1/3 checked"];
  else [score, rule] = [1, "1: fewer than 1/3 checked"];
  const median = s.medianMinutesReplyToPaste === null ? "" : `; median ${num(s.medianMinutesReplyToPaste)} min from reply to paste`;
  const evidence = `${c} of ${plural(k, "paste")} of assistant code checked${median}.`;
  return { key: "checking", label, score, rule, evidence };
}

/**
 * Every area is a fixed threshold over the signals.
 * Without an assistant the two assistant areas are not applicable.
 */
export function buildAreas(s: Signals, hadAssistant = false): Area[] {
  return [
    reproduce(s),
    breakdown(s),
    discipline(s),
    quality(s),
    time(s),
    hadAssistant ? prompts(s) : notScored("prompts", "Prompt quality", NO_ASSISTANT),
    hadAssistant ? checking(s) : notScored("checking", "Checking the AI", NO_ASSISTANT),
    notScored("explanation", "Explanation", "the model judges your explanations when you ask for the narrative; that never counts towards the band"),
  ];
}

/** `fixed` of `bugCount` bugs fixed or, in a staged round, stages passed. */
export function bandFor(fixed: number, bugCount: number, areas: Area[], staged = false): { band: Band; rule: string } {
  const scored = areas.filter((a) => a.score !== null).map((a) => a.score as number);
  const fraction = bugCount === 0 ? 0 : fixed / bugCount;
  const mean = scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : null;
  const done = staged ? "passed" : "fixed";
  const facts = `${fixed} of ${bugCount} ${staged ? "stages" : "bugs"} ${done}${mean === null ? "" : `, scored areas average ${num(Math.round(mean * 10) / 10)}`}`;
  if (fraction >= 2 / 3 && (mean === null || mean >= 3)) return { band: "on track", rule: `On track: at least two thirds ${done} and an average of 3 or more (${facts}).` };
  if (fraction <= 1 / 3 || (mean !== null && mean < 2)) return { band: "needs work", rule: `Needs work: at most one third ${done}, or an average below 2 (${facts}).` };
  return { band: "borderline", rule: `Borderline: between the other two bands (${facts}).` };
}

// Tie order for suggestions. Checking sits beside discipline: both are about running tests.
const ORDER: AreaKey[] = ["reproduce", "discipline", "checking", "breakdown", "prompts", "quality", "time"];

function suggestionFor(key: AreaKey, s: Signals, area: Area): string {
  switch (key) {
    case "reproduce":
      return s.firstRun
        ? `Run the tests before you change anything. Your first run came after ${plural(s.changesBeforeFirstRun, "changed file")}; running first shows what ${say(s, "is broken", "already works")} and gives you a baseline.`
        : `You never ran the tests before finishing. Run them early so every ${say(s, "fix", "stage")} has proof behind it.`;
    case "discipline": {
      const regression =
        s.regressionsAtEnd > 0
          ? ` You also left ${plural(s.regressionsAtEnd, "regression")} failing at the end; re-run the whole suite before finishing and fix what your change broke.`
          : "";
      if (s.runs < 2) {
        const ran = s.runs === 0 ? "You did not run the tests before finishing" : "You ran the tests once before finishing";
        return `${ran}. Run them after each change so a failure points at the last thing you did.${regression}`;
      }
      if ((s.savesBetweenRuns ?? 0) <= 2) return regression.trim();
      return `Run the tests after each change. You saved a median of ${num(s.savesBetweenRuns ?? 0)} times between runs; staying at 2 or fewer keeps a failure easy to trace.${regression}`;
    }
    case "breakdown":
      return s.fixedBugs.length === 0
        ? "No ticket was fixed. Pick the ticket that describes a single behaviour and fix that one first."
        : `Fix one ticket at a time. Your biggest run fixed ${s.maxFixedInOneRun} bugs at once, which makes it hard to see which change did what.`;
    case "quality": {
      const staged = s.round === "staged";
      if (s.fixedBugs.length === 0) {
        return `${staged ? "No stage was passed, so there was no change to compare" : "Nothing was fixed, so there was no fix to keep small"}. Start with the smallest change that makes one failing test pass.`;
      }
      const bits = [`You changed ${s.changedLines} lines where the ${staged ? "stages you passed" : "fixes you made"} need about ${s.minimalFixLines}.`];
      if (s.unrelatedFiles.length) bits.push(`${plural(s.unrelatedFiles.length, "file")} (${s.unrelatedFiles.join(", ")}) did not need to change.`);
      if (s.protectedTouched.length) bits.push(`Edits to ${s.protectedTouched.join(", ")} are ignored when scoring; change the code, not the tests.`);
      bits.push(staged ? "Add what the stage asks for and leave the rest as it is." : "Keep each fix as small as the bug.");
      return bits.join(" ");
    }
    case "time": {
      const left = s.timeLimitMin === null ? 0 : s.timeLimitMin - s.totalMinutes;
      const open = s.bugCount - s.fixedBugs.length;
      // Ended early with work left: the clock was not the problem, the unused time was.
      if (s.timeLimitMin !== null && left >= s.timeLimitMin / 4 && open > 0) {
        return `You ended the round with ${num(round1(left))} of ${num(s.timeLimitMin)} minutes left and ${say(s, `${plural(open, "ticket")} not fixed`, `${plural(open, "stage")} not passed`)}. ${say(s, "Use the time that is left: pick the next ticket and run its failing test on its own.", "Use the time that is left: run the current stage's first failing test on its own and work from that.")}`;
      }
      return `Keep an eye on the clock. By ${num(s.marksMinutes[1])} minutes you had ${say(s, `fixed ${s.fixedByMark[1]} of ${s.bugCount}`, `passed ${s.fixedByMark[1]} of ${s.bugCount} stages`)}${s.timeLimitMin !== null && s.longestStallMinutes > s.timeLimitMin / 4 ? `, with a ${num(s.longestStallMinutes)}-minute gap without activity` : ""}. ${say(s, "When a ticket stalls, move to the next one.", "When a stage stalls, run its first failing test on its own and work from that.")}`;
    }
    case "prompts":
      return `Point the assistant at something concrete: ${s.specificPrompts} of ${plural(s.prompts.length, "prompt")} named a file, test, function or error. Name the failing test or paste the error instead of asking it ${say(s, "to fix everything", "for the whole stage")}.`;
    case "checking": {
      const kept = s.flaws?.flaws.find((x) => x.outcome === "shipped");
      if (kept) {
        const kind = kept.kind.replace(/-/g, " ");
        return `The assistant's change in ${kept.file} had a planted ${kind} and it stayed in your code. Compare the assistant's change with ${say(s, "the ticket", "the stage's text")}, and run the tests before moving on: in this round the assistant can be wrong without saying so.`;
      }
      const k = s.aiPastes.length;
      return `Run the tests after using the assistant's code. ${k - s.checkedPastes} of ${plural(k, "paste")} were never tested before the next change; the assistant can be wrong.`;
    }
    default:
      return area.rule;
  }
}

/** The three lowest scored areas, lowest first, ties in a fixed order. Areas scoring 4 give none. */
export function buildSuggestions(s: Signals, areas: Area[]): Suggestion[] {
  return areas
    .filter((a) => a.score !== null && a.score < 4 && ORDER.includes(a.key))
    .sort((a, b) => (a.score as number) - (b.score as number) || ORDER.indexOf(a.key) - ORDER.indexOf(b.key))
    .slice(0, 3)
    .map((a) => ({ area: a.key, text: suggestionFor(a.key, s, a) }));
}

/**
 * `finalScore` stands in for the per-bug count when the bug-to-test mapping is
 * unavailable (an old attempt whose bugs were since removed).
 */
export function buildScorecard(s: Signals, finalScore?: { passed: number; total: number } | null, hadAssistant = false): Scorecard {
  const areas = buildAreas(s, hadAssistant);
  const useScore = (!s.perBugAvailable || !s.fixedKnown) && finalScore;
  const staged = s.round === "staged";
  const { band, rule } = useScore ? bandFor(finalScore.passed, finalScore.total, areas, staged) : bandFor(s.fixedBugs.length, s.bugCount, areas, staged);
  return { rulesVersion: RULES_VERSION, areas, band, bandRule: rule, suggestions: buildSuggestions(s, areas) };
}
