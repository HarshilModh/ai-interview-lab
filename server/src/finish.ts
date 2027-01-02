import { baselineDir, logEvent, requireAttempt, stagesOf, workspaceDir, changedManifest, type Deps } from "./attempts.js";
import { turnInProgress } from "./assistant/attemptSettings.js";
import { textFiles } from "./assistant/fallible.js";
import { stopTurnForTimeUp } from "./assistant/turn.js";
import type { Challenge } from "./challenges.js";
import { clock, pastDeadline } from "./clock.js";
import { HttpError } from "./errors.js";
import { challengeFacts, gatherDiffStats, stageFacts } from "./grading/facts.js";
import { classifyFlaws, gatherFlawInputs, isFallibleLog } from "./grading/flaws.js";
import { explainKeys, finalRunMissing, resolveBugTests } from "./grading/outcome.js";
import { buildReport, renderMarkdown, type Report } from "./grading/report.js";
import { feedbackLinks, type FeedbackLinks } from "./replay/links.js";
import { isRunning, requireSandboxReady, runTests, type RunEvent, type RunResult } from "./runner.js";
import { pullLastFiles, stopSandbox, takeLastFiles } from "./sandbox/sync.js";
import { sandboxAnswered } from "./workingCopy.js";
import type { AttemptRecord } from "./store/Store.js";

export const EXPLANATION_LIMIT = 600;

/** Attempts whose final run is being made by this process right now. */
const finalRunsInFlight = new Set<string>();

/** A test run or a final run is going on for this attempt, so it must not finish, explain or end yet. */
export const busy = (attemptId: string) => isRunning(attemptId) || finalRunsInFlight.has(attemptId);

/** Assemble the report from stored data and save both forms. The only writer of report files. */
export async function writeReport(
  deps: Deps,
  rec: AttemptRecord,
  c: Challenge,
  outcome: "finished" | "abandoned",
): Promise<Report> {
  const { store } = deps;
  const events = await store.readEvents(rec.id);
  const diff = await gatherDiffStats(baselineDir(store, rec.id), workspaceDir(store, rec.id), c.protected);
  // Planted flaws (a fallible round only): read the snapshots and the final files once here,
  // so the scoring itself stays pure.
  const flaws = isFallibleLog(events)
    ? classifyFlaws(events, await gatherFlawInputs(store, rec.id, events, textFiles(workspaceDir(store, rec.id))), c.runtime)
    : null;
  const report = buildReport({
    attemptId: rec.id,
    challenge: { id: c.id, title: c.title, stack: c.stackName ?? c.stack },
    record: {
      bugIds: rec.bugIds, bugTests: resolveBugTests(rec, c), createdAt: rec.createdAt, lastScore: rec.lastScore, assistant: rec.assistant,
      template: rec.template ?? null, stages: rec.stages, storageFull: rec.storageFull,
    },
    // A round started with a template uses its limit (null: none); otherwise the challenge's.
    facts: {
      ...challengeFacts(c, rec.bugIds, rec.template ? rec.template.timeLimitMin : c.timeLimitMin),
      ...(rec.stages ? { stages: stageFacts(stagesOf(rec, rec.stages, c), rec.stages.unlocked) } : {}),
    },
    events,
    diff,
    outcome,
    generatedAt: new Date().toISOString(),
    flaws,
  });
  await store.putReport(rec.id, report, renderMarkdown(report));
  return report;
}

/** Produce the report, then end the attempt. The events follow the order: report, attempt-end. */
async function closeAttempt(deps: Deps, rec: AttemptRecord, c: Challenge, outcome: "finished" | "abandoned"): Promise<AttemptRecord> {
  const { sandbox, store } = deps;
  await deps.onAttemptEnd?.(rec.id);
  await stopSandbox(sandbox, rec.id);
  const report = await writeReport(deps, rec, c, outcome);
  await logEvent(store, rec.id, "report", { outcome, band: report.band, rulesVersion: report.rulesVersion });
  const ended = await store.update(rec.id, { status: "ended", endedAt: new Date().toISOString(), outcome });
  await logEvent(store, rec.id, "attempt-end", {
    finalScore: ended.lastScore,
    changedFiles: await changedManifest(store, rec.id).catch(() => []),
  });
  return ended;
}

async function afterFinalRun(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<AttemptRecord> {
  const cur = (await deps.store.get(rec.id)) ?? rec;
  if (cur.status !== "finishing") return cur;
  const events = await deps.store.readEvents(rec.id);
  // Nothing fixed or passed: there is nothing to explain, so go straight to the report.
  if (explainKeys(cur, c, events).length === 0) return closeAttempt(deps, cur, c, "finished");
  return cur;
}

/**
 * Bring the last files here, then remove the sandbox. Throws, and leaves the sandbox alone, when
 * the sandbox cannot be reached: the round is never scored without the candidate's last work. Only
 * files that can never be taken (over a limit, for example) are left, because the candidate can no
 * longer correct them and the round would never finish. The report says so.
 */
const collectAndStop = ({ sandbox, store }: Deps, id: string): Promise<void> =>
  takeLastFiles(sandbox, id, (reason) => logEvent(store, id, "files-left", { reason }), (there) => sandboxAnswered(store, id, there));

/**
 * Finish: freeze the attempt, remove its sandbox and terminals, run the tests
 * one last time and record the result as the final score. The status is written
 * before the run, so a crash leaves a frozen attempt, never an editable one.
 */
export async function finishAttempt(
  deps: Deps,
  rec: AttemptRecord,
  c: Challenge,
  emit: (e: RunEvent) => void,
  trigger: "candidate" | "time-up" = "candidate",
): Promise<AttemptRecord> {
  const { sandbox, store } = deps;
  if (rec.status === "finishing") throw new HttpError(409, "this attempt has already been finished");
  if (rec.status !== "active") throw new HttpError(409, "this attempt has ended");
  if (busy(rec.id)) throw new HttpError(409, "A test run is in progress. Wait for it to finish, then finish the attempt.");
  // Claimed before anything is waited for, so a second request cannot slip in.
  finalRunsInFlight.add(rec.id);
  try {
    // The candidate's Finish needs the sandbox engine and the latest files. Time running out does
    // not wait for them: the attempt is frozen anyway, and resumeFinalRun does the rest later.
    if (trigger === "candidate") {
      await requireSandboxReady(deps);
      await sandboxAnswered(store, rec.id, await pullLastFiles(sandbox, rec.id));
    }
    disarmDeadline(rec.id);
    const frozen = await store.update(rec.id, { status: "finishing" });
    await deps.onAttemptEnd?.(rec.id);
    if (trigger === "candidate") await stopSandbox(sandbox, rec.id);
    await logEvent(store, rec.id, "finish", { score: frozen.lastScore, trigger });
    if (trigger === "time-up") {
      try {
        await collectAndStop(deps, rec.id);
        await runTests(deps, frozen, c, emit);
      } catch (e) {
        console.error(`[finish] final run for ${rec.id} did not complete; it is retried on the next status request:`, e instanceof Error ? e.message : e);
        return (await store.get(rec.id)) ?? frozen;
      }
    } else {
      await runTests(deps, frozen, c, emit);
    }
    return await afterFinalRun(deps, frozen, c);
  } finally {
    finalRunsInFlight.delete(rec.id);
  }
}

// ======================================================================
// TIME RUNNING OUT
// ======================================================================
//
// A timed attempt (template with a limit) is finished by the server at its deadline. Three
// ways lead here, all to finishForTimeUp, which makes the finish happen once:
//   - a timer armed when the attempt starts (armDeadline),
//   - timers re-armed for every active timed attempt when the server starts (rearmDeadlines),
//   - any request for an active attempt whose deadline has passed (the backstop, app.ts).

const timers = new Map<string, NodeJS.Timeout>();
const timeUpInFlight = new Map<string, Promise<void>>();

/** How long to wait for a test run (it has its own time limit) or a stopping reply. */
const WAIT_STEP_MS = 100;
const WAIT_LIMIT_MS = 10 * 60_000;

export function disarmDeadline(id: string): void {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}

/** Arm the timer that finishes this attempt at its deadline. Untimed attempts get none. */
export function armDeadline(deps: Deps, rec: AttemptRecord): void {
  if (rec.status !== "active" || !rec.deadline) return;
  disarmDeadline(rec.id);
  // setTimeout holds at most about 24 days; templates allow at most a day.
  const ms = Math.max(0, Math.min(Date.parse(rec.deadline) - clock.now(), 2 ** 31 - 1));
  const t = setTimeout(() => {
    timers.delete(rec.id);
    // Node can fire a timer a moment before the clock reaches the deadline. finishForTimeUp would
    // do nothing then, and nobody would ask again, so wait for what is left.
    if (!pastDeadline(rec.deadline)) return armDeadline(deps, rec);
    void finishForTimeUp(deps, rec.id);
  }, ms);
  t.unref?.();
  timers.set(rec.id, t);
}

/** When the server stops. The next start arms them again, and finishes what came due meanwhile. */
export function disarmDeadlines(): void {
  for (const id of [...timers.keys()]) disarmDeadline(id);
}

/** When the server starts: a timer for every active timed attempt (at once when already due). */
export async function rearmDeadlines(deps: Deps): Promise<number> {
  let n = 0;
  for (const rec of await deps.store.unfinished()) {
    if (rec.status === "active" && rec.deadline) {
      armDeadline(deps, rec);
      n++;
    }
  }
  return n;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Finish an attempt because its time ran out. Safe to call any number of times and from
 * anywhere: it does nothing unless the attempt is active and past its deadline, and two
 * calls share one finish. A running reply is stopped (end reason time-up); a running test
 * run is allowed to complete first. Then the usual Finish runs, with no browser listening.
 */
export function finishForTimeUp(deps: Deps, id: string): Promise<void> {
  const inFlight = timeUpInFlight.get(id);
  if (inFlight) return inFlight;
  if (deps.work?.stopping) return Promise.resolve(); // the next start does it
  const run = (async () => {
    const rec = await deps.store.get(id);
    if (!rec || rec.status !== "active" || !pastDeadline(rec.deadline)) return;
    stopTurnForTimeUp(id);
    const waitStart = Date.now();
    while ((isRunning(id) || turnInProgress(id)) && Date.now() - waitStart < WAIT_LIMIT_MS) await sleep(WAIT_STEP_MS);
    const fresh = await deps.store.get(id);
    if (!fresh || fresh.status !== "active") return; // finished by the candidate meanwhile
    try {
      // Through requireAttempt like any request: after a restart this may be the first to touch the attempt.
      const { rec: ready, challenge } = await requireAttempt(deps, id);
      await finishAttempt(deps, ready, challenge, () => {}, "time-up");
    } catch (e) {
      // Already finishing (the candidate pressed Finish at the same moment): nothing to do.
      if (!(e instanceof HttpError)) console.error(`[finish] could not finish ${id} when its time ran out:`, e instanceof Error ? e.message : e);
    }
  })().finally(() => timeUpInFlight.delete(id));
  timeUpInFlight.set(id, run);
  deps.work?.track(run);
  return run;
}

/** True while the server is finishing this attempt because its time ran out. */
export const timeUpFinishing = (id: string) => timeUpInFlight.has(id);

/**
 * An attempt left in the finishing state with no final run recorded (the
 * server stopped mid-run) gets its final run now. Runs in the background.
 */
export function resumeFinalRun(deps: Deps, rec: AttemptRecord, c: Challenge, events: { type: string }[]): void {
  if (rec.status !== "finishing" || !finalRunMissing(events as any)) return;
  if (busy(rec.id) || deps.work?.stopping) return;
  finalRunsInFlight.add(rec.id);
  const run = (async () => {
    try {
      await collectAndStop(deps, rec.id); // still there if it could not be reached when the round was finished
      await runTests(deps, rec, c, () => {});
      await afterFinalRun(deps, rec, c);
    } catch (e) {
      // Sandbox engine down or similar: the attempt stays finishing and is tried again on the next status request.
      console.error(`[finish] final run for ${rec.id} did not complete:`, e instanceof Error ? e.message : e);
    } finally {
      finalRunsInFlight.delete(rec.id);
    }
  })();
  deps.work?.track(run);
}

/**
 * The final run's result and output, for a page that did not stream it: the server made the
 * run itself, or the page was reloaded. Null when there is none: the attempt is not finished,
 * was abandoned, its final run is still to come, or it is from before results were kept.
 */
export async function finalRunOf(deps: Deps, rec: AttemptRecord): Promise<{ result: RunResult; output: string } | null> {
  const events = await deps.store.readEvents(rec.id);
  const finishAt = events.findIndex((e) => e.type === "finish");
  const run = finishAt === -1 ? undefined : events.slice(finishAt).find((e) => e.type === "test-run")?.data.run;
  if (typeof run !== "number") return null;
  const stored = await deps.store.getRun(rec.id, run);
  return stored?.result ? { result: stored.result as RunResult, output: stored.output } : null;
}

/** Submit or skip the explanations, then produce the report and end the attempt. */
export async function submitExplanations(deps: Deps, rec: AttemptRecord, c: Challenge, body: any): Promise<AttemptRecord> {
  if (rec.status === "ended") throw new HttpError(409, "this attempt has ended");
  if (rec.status !== "finishing") throw new HttpError(409, "finish the attempt before explaining");
  const events = await deps.store.readEvents(rec.id);
  if (finalRunMissing(events) || busy(rec.id)) {
    throw new HttpError(409, "the final test run has not finished yet");
  }
  if (body?.skip === true) {
    await logEvent(deps.store, rec.id, "explain-submit", { skipped: true });
    return closeAttempt(deps, rec, c, "finished");
  }
  const raw = body?.answers;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, `send answers as an object keyed by ${rec.stages ? "stage" : "ticket"}, or skip`);
  const asked = new Set(explainKeys(rec, c, events));
  const answers: Record<string, string> = {};
  for (const [key, text] of Object.entries(raw)) {
    if (!asked.has(key)) throw new HttpError(400, `${key} is not a ${rec.stages ? "stage that was passed" : "ticket that was fixed"}`);
    if (typeof text !== "string") throw new HttpError(400, `the explanation for ${key} must be text`);
    if (text.length > EXPLANATION_LIMIT) throw new HttpError(400, `the explanation for ${key} is longer than ${EXPLANATION_LIMIT} characters`);
    if (text.trim()) answers[key] = text.trim();
  }
  await logEvent(deps.store, rec.id, "explain-submit", { answers });
  return closeAttempt(deps, rec, c, "finished");
}

/** End without a final run or explanations. The report says so. */
export async function abandonAttempt(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<AttemptRecord> {
  if (rec.status === "ended") throw new HttpError(409, "this attempt has ended");
  if (busy(rec.id)) throw new HttpError(409, "A test run is in progress. Wait for it to finish, then end the attempt.");
  await sandboxAnswered(deps.store, rec.id, await pullLastFiles(deps.sandbox, rec.id)); // the report shows the final files
  await logEvent(deps.store, rec.id, "abandon", { score: rec.lastScore });
  return closeAttempt(deps, rec, c, "abandoned");
}

function outcomeFromLog(rec: AttemptRecord, events: { type: string }[]): "finished" | "abandoned" {
  return rec.outcome ?? (events.some((e) => e.type === "abandon") ? "abandoned" : "finished");
}

/** The report as the browser is shown it: the stored report plus links to the events behind it. */
export type ShownReport = Report & { links: FeedbackLinks };

/** Links are worked out from the log on every read and never written into the report files. */
async function withLinks(deps: Deps, rec: AttemptRecord, c: Challenge, report: Report): Promise<ShownReport> {
  const record = { bugIds: rec.bugIds, bugTests: resolveBugTests(rec, c), createdAt: rec.createdAt, runtime: c.runtime, stages: rec.stages };
  return { ...report, links: feedbackLinks(await deps.store.readEvents(rec.id), report, record) };
}

/** The stored report of an ended attempt; one that ended before reports existed gets its report now. */
export async function reportFor(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<ShownReport> {
  if (rec.status !== "ended") throw new HttpError(409, "the report is available once the attempt has ended");
  const stored = (await deps.store.getReport(rec.id)) as Report | null;
  return stored ? withLinks(deps, rec, c, stored) : regenerateReport(deps, rec, c);
}

/** Rebuild the report from stored data. Everything but generatedAt comes out the same. */
export async function regenerateReport(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<ShownReport> {
  if (rec.status !== "ended") throw new HttpError(409, "the report is available once the attempt has ended");
  const report = await writeReport(deps, rec, c, outcomeFromLog(rec, await deps.store.readEvents(rec.id)));
  return withLinks(deps, rec, c, report);
}

