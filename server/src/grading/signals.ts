import type { LabEvent } from "../store/Store.js";
import type { ChallengeFacts, DiffStats } from "./facts.js";

export interface SignalRecord {
  bugIds: string[];
  /** Which bug each target test belongs to; null when it cannot be known. */
  bugTests: Record<string, string[]> | null;
  createdAt: string;
}

export interface Signals {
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
  timeLimitMin: number;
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

  // information only
  pastes: number;
  pastedChars: number;
  terminalCommands: number;
}

/** Terminal commands that run the tests or call the service count as a run for the first-run signal. */
const RUN_LIKE = /\b(jest|vitest)\b|\bnpm\s+(run\s+)?(test|start|dev)\b|\bnpx\s+(jest|vitest|tsx|ts-node)\b|\b(curl|wget|http|httpie|node|tsx|ts-node)\b/;

interface TestRunData {
  status?: string;
  score?: { regressions?: string[] } | null;
  tests?: { name: string; status: string }[];
  changedFiles?: { path: string }[];
}

const minutesBetween = (a: string, b: string) => Math.max(0, (Date.parse(b) - Date.parse(a)) / 60000);
const round1 = (n: number) => Math.round(n * 10) / 10;

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Measurements from an attempt's session log, final diff and challenge facts.
 * Pure: the same inputs always give the same result.
 */
export function computeSignals(record: SignalRecord, events: LabEvent[], facts: ChallengeFacts, diff: DiffStats): Signals {
  const evs = [...events].sort((a, b) => a.seq - b.seq);
  const logComplete = evs.length > 0 && evs[0].type === "attempt-start";
  const startTs = evs.find((e) => e.type === "attempt-start")?.ts ?? record.createdAt;

  const finishIdx = evs.findIndex((e) => e.type === "finish");
  const testRuns = evs.filter((e) => e.type === "test-run");
  const lastTestRunTs = testRuns.length ? testRuns[testRuns.length - 1].ts : null;
  const closing = evs.find((e) => e.type === "finish") ?? evs.find((e) => e.type === "abandon") ?? evs.find((e) => e.type === "attempt-end");
  const closeTs = closing?.ts ?? evs[evs.length - 1]?.ts ?? startTs;
  const endTs = lastTestRunTs && Date.parse(lastTestRunTs) > Date.parse(closeTs) ? lastTestRunTs : closeTs;
  const totalMinutes = round1(minutesBetween(startTs, endTs));

  // Runs after Finish are the system's final run, not the candidate's choice.
  const candidateRuns = testRuns.filter((e) => finishIdx === -1 || evs.indexOf(e) < finishIdx);

  // --- per-bug state at each scored run
  const bugTests = record.bugTests;
  const perBugAvailable = !!bugTests && record.bugIds.every((id) => facts.bugs.some((b) => b.id === id) && bugTests[id]);
  const everFixed = new Set<string>();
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
    if (!perBugAvailable) continue;
    const passed = new Set((d.tests ?? []).filter((t) => t.status === "passed").map((t) => t.name));
    const nowFixed = record.bugIds.filter((id) => bugTests![id].length > 0 && bugTests![id].every((t) => passed.has(t)));
    const fresh = nowFixed.filter((id) => !everFixed.has(id));
    for (const id of fresh) {
      everFixed.add(id);
      fixMinutes[id] = Math.min(totalMinutes, round1(minutesBetween(startTs, run.ts)));
    }
    fixedPerRun.push(fresh.length);
    lastFixed = nowFixed;
  }

  // --- first run versus first change
  const saveEvents = evs.filter((e) => e.type === "file-save");
  const terminalEvents = evs.filter((e) => e.type === "terminal-cmd");
  const firstTestRun = candidateRuns[0];
  const firstRunLike = terminalEvents.find((e) => RUN_LIKE.test(String((e.data as any).command ?? "")) && (finishIdx === -1 || evs.indexOf(e) < finishIdx));
  let firstRunEv: LabEvent | undefined = firstTestRun;
  let firstKind: "test" | "terminal" = "test";
  if (firstRunLike && (!firstTestRun || firstRunLike.seq < firstTestRun.seq)) {
    firstRunEv = firstRunLike;
    firstKind = "terminal";
  }
  let changesBeforeFirstRun = 0;
  if (firstRunEv) {
    const changed = new Set(saveEvents.filter((e) => e.seq < firstRunEv!.seq).map((e) => String((e.data as any).path)));
    if (firstKind === "test") for (const f of (firstRunEv.data as TestRunData).changedFiles ?? []) changed.add(f.path);
    changesBeforeFirstRun = changed.size;
  }

  // --- saves between runs
  const savesPerRun: number[] = [];
  let prevSeq = 0;
  for (const run of candidateRuns) {
    savesPerRun.push(saveEvents.filter((e) => e.seq > prevSeq && e.seq < run.seq).length);
    prevSeq = run.seq;
  }

  // --- diff against the minimal fix
  const bugFiles = new Set(facts.bugs.flatMap((b) => b.files));
  const fixedFacts = facts.bugs.filter((b) => lastFixed.includes(b.id));
  const minimalFixLines = fixedFacts.reduce((n, b) => n + b.patchLines, 0);
  const unrelatedFiles = diff.files.map((f) => f.path).filter((p) => !bugFiles.has(p));

  // --- time
  const limit = facts.timeLimitMin;
  const marks: [number, number, number] = [round1(limit / 3), round1((2 * limit) / 3), limit];
  const fixedByMark = marks.map((m) => Object.values(fixMinutes).filter((t) => t <= m).length) as [number, number, number];
  const stamps = [startTs, ...evs.filter((e) => Date.parse(e.ts) <= Date.parse(endTs)).map((e) => e.ts), endTs];
  let stall = 0;
  for (let i = 1; i < stamps.length; i++) stall = Math.max(stall, minutesBetween(stamps[i - 1], stamps[i]));

  const pastes = evs.filter((e) => e.type === "paste");
  const scoredRunSeen = testRuns.some((e) => (e.data as TestRunData).status === "scored");
  return {
    logComplete,
    perBugAvailable,
    fixedKnown: logComplete || scoredRunSeen,
    bugCount: record.bugIds.length,
    totalMinutes,
    timeLimitMin: limit,
    overTime: totalMinutes > limit,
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
    protectedTouched: diff.protectedTouched,
    fixedByMark,
    marksMinutes: marks,
    longestStallMinutes: round1(stall),
    pastes: pastes.length,
    pastedChars: pastes.reduce((n, e) => n + Number((e.data as any).chars ?? 0), 0),
    terminalCommands: terminalEvents.length,
  };
}
