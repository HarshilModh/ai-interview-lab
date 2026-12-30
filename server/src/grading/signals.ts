import { isRunCommand, type Runtime } from "../runtimes.js";
import type { LabEvent } from "../store/Store.js";
import type { BugFact, ChallengeFacts, DiffStats } from "./facts.js";
import type { FlawSummary } from "./flaws.js";
import { unitsOf, type RoundUnits, type UnitRecord } from "./outcome.js";

export interface SignalRecord extends UnitRecord {
  createdAt: string;
  /** The attempt's message budget, for the prompt-quality evidence. null: no limit; undefined: no assistant. */
  messageBudget?: number | null;
}

/** How one counted prompt was classed. `specific` names the first pattern that matched, or null. */
export interface PromptSignal {
  seq: number;
  specific: SpecificReason | null;
  broad: boolean;
}

export type SpecificReason = "file" | "test" | "identifier" | "error" | "attachment";

/** One paste of assistant code (a paste matched to a reply's code block). */
export interface PasteSignal {
  seq: number;
  replySeq: number;
  checked: boolean;
  /** Minutes from the reply it came from to the paste. */
  minutesFromReply: number;
}

/**
 * In a staged round a passed stage counts where a bug-fix round counts a fixed bug, and the
 * reference change of a stage where it counts a bug's minimal fix. The names below are the
 * bug-fix ones for both, as in every stored report; `round` says which is meant.
 */
export interface Signals {
  /** Present only for a staged round. */
  round?: "staged";
  logComplete: boolean;
  /** False when the bug-to-test mapping or the bug definitions are missing. */
  perBugAvailable: boolean;
  /**
   * False when the log has no test results and starts partway through the
   * attempt, so which bugs were fixed cannot be told from it.
   */
  fixedKnown: boolean;
  bugCount: number;
  totalMinutes: number;
  /** null: the round had no time limit, so the time marks are all 0 and not used. */
  timeLimitMin: number | null;
  overTime: boolean;

  // reproduce before fixing
  /** Runs the candidate chose to make: test runs before Finish. */
  runs: number;
  firstRun: null | { kind: "test" | "terminal"; minutes: number };
  changesBeforeFirstRun: number;
  firstRunBeforeFirstChange: boolean;

  // task breakdown
  fixedPerRun: number[];
  maxFixedInOneRun: number;
  fixedBugs: string[];
  fixMinutes: Record<string, number>;

  // testing discipline
  saves: number;
  savesBetweenRuns: number | null;
  regressionsIntroduced: number;
  regressionsAtEnd: number;

  // code quality
  changedLines: number;
  minimalFixLines: number;
  unrelatedFiles: string[];
  protectedTouched: string[];

  // time management
  /** Bugs fixed by the first mark, the second mark and the end of the time limit. */
  fixedByMark: [number, number, number];
  marksMinutes: [number, number, number];
  longestStallMinutes: number;

  // prompt quality
  /** Prompts whose reply was charged; steering messages are not counted. */
  prompts: PromptSignal[];
  specificPrompts: number;
  broadPrompts: number;
  /** Messages charged (replies and steers), and the budget (null: no limit; undefined: no assistant). */
  messagesUsed: number;
  messageBudget: number | null | undefined;

  // checking the AI
  /** Pastes matched to a reply's code block, before Finish. */
  aiPastes: PasteSignal[];
  checkedPastes: number;
  medianMinutesReplyToPaste: number | null;
  /** Planted flaws and their outcomes (flaws.ts); null when the round was not fallible. */
  flaws: FlawSummary | null;

  // information only
  pastes: number;
  pastedChars: number;
  terminalCommands: number;
}

interface TestRunData {
  status?: string;
  score?: { regressions?: string[] } | null;
  tests?: { name: string; status: string }[];
  changedFiles?: { path: string }[];
}

// ---- prompt classification (design.md decisions 2 and 3). Text patterns only, so the
// result depends on nothing but the log and the challenge facts.
const SOURCE_EXT = /\.(tsx?|jsx?|mjs|cjs|json|py|java|kt|go|rb|sql|ya?ml|xml)\b/i;
const PATH_TOKEN = /[\w.-]+\/[\w./-]*\w/; // a token with a slash: src/routes/a.ts
const URL_PATH = /\b(GET|POST|PUT|PATCH|DELETE)\s+\/\S+/i; // an HTTP method and path counts as error/HTTP detail
const IDENTIFIER = [
  /`[^`\n]+`/, // a backticked span
  /\b[a-z]+[A-Z]\w*\b/, // camelCase
  /\b[a-z0-9]+_[a-z0-9_]+\b/i, // snake_case
  /\b[A-Za-z_]\w*\(/, // name(
  /\b[A-Za-z_]\w*\.[A-Za-z_]\w*\b/, // a.b member access
];
const ERROR_DETAIL = [/\b[1-5]\d\d\b/, URL_PATH, /\b\w*(Error|Exception)\b/];
const BROAD = /\b(fix|solve|do|find|resolve)\b.{0,40}\b(all|everything|every|each|whole|entire|the (bugs|issues|tickets|tests))\b/i;
const BROAD_WHOLE = /^\s*(fix it|fix this|make the tests pass|make it work)\s*[.!?]*\s*$/i;

/** Why a prompt is specific (the first pattern in the table that matches), or null. */
export function specificReason(
  text: string,
  attached: { selection: boolean; testOutput: boolean },
  testNames: string[],
): SpecificReason | null {
  // A path with a slash that is really an HTTP route is error detail, not a file.
  const withoutRoutes = text.replace(URL_PATH, " ");
  if (withoutRoutes.split(/\s+/).some((tok) => PATH_TOKEN.test(tok) && !/^https?:/.test(tok)) || SOURCE_EXT.test(text)) return "file";
  // Whole words only, so a short test name never matches inside another word.
  const escape = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (testNames.some((n) => n.trim() && new RegExp(`(^|\\W)${escape(n.trim())}(\\W|$)`, "i").test(text))) return "test";
  if (IDENTIFIER.some((re) => re.test(text))) return "identifier";
  if (ERROR_DETAIL.some((re) => re.test(text))) return "error";
  if (attached.selection || attached.testOutput) return "attachment";
  return null;
}

/** A prompt that asks for everything and points at nothing. A specific prompt is never broad. */
export function isBroad(text: string, specific: SpecificReason | null): boolean {
  return specific === null && (BROAD.test(text) || BROAD_WHOLE.test(text));
}

const minutesBetween = (a: string, b: string) => Math.max(0, (Date.parse(b) - Date.parse(a)) / 60000);
const round1 = (n: number) => Math.round(n * 10) / 10;

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ---- which events decided a measurement. computeSignals and the replay's feedback links
// (replay/links.ts) both use these, so a link always points at the event the score used.
// `evs` is the whole log in sequence order.

/** The test runs the candidate chose to make: runs after Finish are the system's final run. */
export function candidateRunsOf(evs: LabEvent[]): LabEvent[] {
  const finishIdx = evs.findIndex((e) => e.type === "finish");
  return evs.filter((e, i) => e.type === "test-run" && (finishIdx === -1 || i < finishIdx));
}

/** The first run before Finish: a test run, or a terminal command that runs the tests or calls the service. */
export function firstRunOf(evs: LabEvent[], runtime?: Runtime): { event: LabEvent; kind: "test" | "terminal" } | null {
  const finishIdx = evs.findIndex((e) => e.type === "finish");
  const test = candidateRunsOf(evs)[0];
  const command = evs.find((e, i) => isRunCommand(e, runtime) && (finishIdx === -1 || i < finishIdx));
  if (command && (!test || command.seq < test.seq)) return { event: command, kind: "terminal" };
  return test ? { event: test, kind: "test" } : null;
}

/** The event that ended the candidate's work: Finish, else abandoning, else the attempt's end. */
export function closingEvent(evs: LabEvent[]): LabEvent | undefined {
  return evs.find((e) => e.type === "finish") ?? evs.find((e) => e.type === "abandon") ?? evs.find((e) => e.type === "attempt-end");
}

/** When the attempt started and when its work ended (a final run after Finish counts). */
export function timeBounds(evs: LabEvent[], createdAt: string): { startTs: string; endTs: string } {
  const startTs = evs.find((e) => e.type === "attempt-start")?.ts ?? createdAt;
  const testRuns = evs.filter((e) => e.type === "test-run");
  const lastTestRunTs = testRuns.length ? testRuns[testRuns.length - 1].ts : null;
  const closeTs = closingEvent(evs)?.ts ?? evs[evs.length - 1]?.ts ?? startTs;
  const endTs = lastTestRunTs && Date.parse(lastTestRunTs) > Date.parse(closeTs) ? lastTestRunTs : closeTs;
  return { startTs, endTs };
}

/** Each scored run with the bugs fixed (or stages passed) at it, and those that were at no earlier run. */
export function fixProgress(evs: LabEvent[], units: RoundUnits): { run: LabEvent; nowFixed: string[]; fresh: string[] }[] {
  const tests = units.tests;
  if (!tests) return [];
  const everFixed = new Set<string>();
  return evs
    .filter((e) => e.type === "test-run" && (e.data as TestRunData).status === "scored")
    .map((run) => {
      const results = (run.data as TestRunData).tests ?? [];
      const passed = new Set(results.filter((t) => t.status === "passed").map((t) => t.name));
      // As computeStageScore: a test reported twice, once failing, has not passed its stage.
      if (units.staged) for (const t of results) if (t.status === "failed") passed.delete(t.name);
      const nowFixed = units.ids.filter((id) => (tests[id]?.length ?? 0) > 0 && tests[id].every((t) => passed.has(t)));
      const fresh = nowFixed.filter((id) => !everFixed.has(id));
      for (const id of fresh) everFixed.add(id);
      return { run, nowFixed, fresh };
    });
}

/** How many saves came before each of the candidate's runs, since the run before it. */
export function savesBeforeRuns(evs: LabEvent[]): { run: LabEvent; saves: number }[] {
  const saveEvents = evs.filter((e) => e.type === "file-save");
  let prevSeq = 0;
  return candidateRunsOf(evs).map((run) => {
    const saves = saveEvents.filter((e) => e.seq > prevSeq && e.seq < run.seq).length;
    prevSeq = run.seq;
    return { run, saves };
  });
}

/** The longest gap without a logged event, and the event that ended it (null: the end of the attempt). */
export function longestStall(evs: LabEvent[], startTs: string, endTs: string): { minutes: number; endedBy: LabEvent | null } {
  let minutes = 0;
  let endedBy: LabEvent | null = null;
  let prev = startTs;
  for (const e of evs.filter((x) => Date.parse(x.ts) <= Date.parse(endTs))) {
    const gap = minutesBetween(prev, e.ts);
    if (gap > minutes) [minutes, endedBy] = [gap, e];
    prev = e.ts;
  }
  const tail = minutesBetween(prev, endTs);
  if (tail > minutes) [minutes, endedBy] = [tail, null];
  return { minutes, endedBy };
}

/** Two pastes of the same piece of a reply into the same file: same block, same length. */
function samePaste(a: LabEvent, b: LabEvent): boolean {
  const key = ({ data }: LabEvent) => {
    const d = data as any;
    return JSON.stringify([d.path, d.chars, d.lines, d.match.replySeq, d.match.block]);
  };
  return key(a) === key(b);
}

/**
 * Measurements from an attempt's session log, final diff and challenge facts.
 * Pure: the same inputs always give the same result.
 */
export function computeSignals(
  record: SignalRecord,
  events: LabEvent[],
  facts: ChallengeFacts,
  diff: DiffStats,
  flaws: FlawSummary | null = null,
): Signals {
  const evs = [...events].sort((a, b) => a.seq - b.seq);
  const logComplete = evs.length > 0 && evs[0].type === "attempt-start";
  const { startTs, endTs } = timeBounds(evs, record.createdAt);
  const totalMinutes = round1(minutesBetween(startTs, endTs));

  const finishIdx = evs.findIndex((e) => e.type === "finish");
  const testRuns = evs.filter((e) => e.type === "test-run");
  const candidateRuns = candidateRunsOf(evs);

  // --- per-bug state at each scored run
  const units = unitsOf(record);
  const unitFacts: Pick<BugFact, "id" | "tests" | "files" | "patchLines">[] = units.staged ? (facts.stages ?? []) : facts.bugs;
  const perBugAvailable = !!units.tests && units.given.every((id) => unitFacts.some((u) => u.id === id) && units.tests![id]);
  const fixMinutes: Record<string, number> = {};
  const fixedPerRun: number[] = [];
  let lastFixed: string[] = [];
  let lastScoredRegressions: string[] = [];
  const regressionNames = new Set<string>();
  for (const run of testRuns) {
    const d = run.data as TestRunData;
    if (d.status !== "scored") continue;
    const regs = d.score?.regressions ?? [];
    for (const r of regs) regressionNames.add(r);
    lastScoredRegressions = regs;
  }
  for (const { run, nowFixed, fresh } of perBugAvailable ? fixProgress(evs, units) : []) {
    for (const id of fresh) fixMinutes[id] = Math.min(totalMinutes, round1(minutesBetween(startTs, run.ts)));
    fixedPerRun.push(fresh.length);
    lastFixed = nowFixed;
  }

  // --- first run versus first change
  const saveEvents = evs.filter((e) => e.type === "file-save");
  const terminalEvents = evs.filter((e) => e.type === "terminal-cmd");
  const first = firstRunOf(evs, facts.runtime);
  const firstRunEv = first?.event;
  const firstKind = first?.kind ?? "test";
  let changesBeforeFirstRun = 0;
  if (firstRunEv) {
    const changed = new Set(saveEvents.filter((e) => e.seq < firstRunEv.seq).map((e) => String((e.data as any).path)));
    if (firstKind === "test") for (const f of (firstRunEv.data as TestRunData).changedFiles ?? []) changed.add(f.path);
    changesBeforeFirstRun = changed.size;
  }

  // --- saves between runs
  const savesPerRun = savesBeforeRuns(evs).map((r) => r.saves);

  // --- diff against the minimal fix
  const neededFiles = new Set(unitFacts.flatMap((u) => u.files));
  const fixedFacts = unitFacts.filter((u) => lastFixed.includes(u.id));
  const minimalFixLines = fixedFacts.reduce((n, b) => n + b.patchLines, 0);
  // Building a feature may take new files and new tests, so in a staged round neither counts against it.
  const unrelatedFiles = diff.files.filter((f) => !neededFiles.has(f.path) && !(units.staged && f.change === "added")).map((f) => f.path);
  const protectedTouched = units.staged ? diff.protectedTouched.filter((p) => !diff.protectedAdded?.includes(p)) : diff.protectedTouched;

  // --- time
  const limit = facts.timeLimitMin;
  const marks: [number, number, number] = limit === null ? [0, 0, 0] : [round1(limit / 3), round1((2 * limit) / 3), limit];
  const fixedByMark = (limit === null ? [0, 0, 0] : marks.map((m) => Object.values(fixMinutes).filter((t) => t <= m).length)) as [number, number, number];
  const stall = longestStall(evs, startTs, endTs).minutes;

  // --- prompts (counted when their reply was charged; steers are not prompts)
  const chargedPromptSeqs = new Set(
    evs.filter((e) => e.type === "reply" && (e.data as any).charged === true).map((e) => Number((e.data as any).promptSeq)),
  );
  const testNames = [...new Set([
    ...unitFacts.flatMap((u) => u.tests),
    ...testRuns.flatMap((e) => ((e.data as TestRunData).tests ?? []).map((t) => t.name)),
  ])];
  const prompts: PromptSignal[] = evs
    .filter((e) => e.type === "prompt" && chargedPromptSeqs.has(e.seq) && typeof (e.data as any).text === "string")
    .map((e) => {
      const d = e.data as any;
      const specific = specificReason(d.text, { selection: d.selection === true, testOutput: d.testOutput === true }, testNames);
      return { seq: e.seq, specific, broad: isBroad(d.text, specific) };
    });
  const messagesUsed = evs.filter((e) => (e.type === "reply" || e.type === "steer") && (e.data as any).charged === true).length;

  // --- pastes of assistant code, and whether a run checked each one (design.md decision 5)
  const replyTs = new Map(evs.filter((e) => e.type === "reply").map((e) => [e.seq, e.ts]));
  const beforeFinish = (e: LabEvent) => finishIdx === -1 || evs.indexOf(e) < finishIdx;
  const checks = evs.filter(
    (e) => beforeFinish(e) && (e.type === "test-run" || isRunCommand(e, facts.runtime)),
  );
  // The same code pasted again (an undo, a second try) is one paste: the last one stands for it,
  // unless a run came in between.
  const matched = evs
    .filter((e) => e.type === "paste" && beforeFinish(e) && (e.data as any).match && typeof (e.data as any).match.replySeq === "number")
    .filter((p, i, all) => {
      const next = all[i + 1];
      return !next || !samePaste(p, next) || checks.some((c) => c.seq > p.seq && c.seq < next.seq);
    });
  const aiPastes: PasteSignal[] = matched.map((p, i) => {
    const until = matched[i + 1]?.seq ?? Infinity;
    const replySeq = Number((p.data as any).match.replySeq);
    const rTs = replyTs.get(replySeq);
    return {
      seq: p.seq,
      replySeq,
      checked: checks.some((c) => c.seq > p.seq && c.seq < until),
      minutesFromReply: rTs ? round1(minutesBetween(rTs, p.ts)) : 0,
    };
  });
  const replyToPaste = median(aiPastes.map((p) => p.minutesFromReply));

  const pastes = evs.filter((e) => e.type === "paste");
  const scoredRunSeen = testRuns.some((e) => (e.data as TestRunData).status === "scored");
  return {
    ...(units.staged ? { round: "staged" as const } : {}),
    logComplete,
    perBugAvailable,
    fixedKnown: logComplete || scoredRunSeen,
    bugCount: units.ids.length,
    totalMinutes,
    timeLimitMin: limit,
    overTime: limit !== null && totalMinutes > limit,
    runs: candidateRuns.length,
    firstRun: firstRunEv ? { kind: firstKind, minutes: round1(minutesBetween(startTs, firstRunEv.ts)) } : null,
    changesBeforeFirstRun,
    firstRunBeforeFirstChange: !!firstRunEv && changesBeforeFirstRun === 0,
    fixedPerRun,
    maxFixedInOneRun: Math.max(0, ...fixedPerRun),
    fixedBugs: lastFixed,
    fixMinutes,
    saves: saveEvents.length,
    savesBetweenRuns: median(savesPerRun),
    regressionsIntroduced: regressionNames.size,
    regressionsAtEnd: lastScoredRegressions.length,
    changedLines: diff.changedLines,
    minimalFixLines,
    unrelatedFiles,
    protectedTouched,
    fixedByMark,
    marksMinutes: marks,
    longestStallMinutes: round1(stall),
    prompts,
    specificPrompts: prompts.filter((p) => p.specific !== null).length,
    broadPrompts: prompts.filter((p) => p.broad).length,
    messagesUsed,
    messageBudget: record.messageBudget,
    aiPastes,
    checkedPastes: aiPastes.filter((p) => p.checked).length,
    medianMinutesReplyToPaste: replyToPaste === null ? null : round1(replyToPaste),
    flaws,
    pastes: pastes.length,
    pastedChars: pastes.reduce((n, e) => n + Number((e.data as any).chars ?? 0), 0),
    terminalCommands: terminalEvents.length,
  };
}
