import { baselineDir, logEvent, workspaceDir, changedManifest, type Deps } from "./attempts.js";
import type { Challenge } from "./challenges.js";
import { HttpError } from "./errors.js";
import { challengeFacts, gatherDiffStats } from "./grading/facts.js";
import { finalRunMissing, fixedBugIds, resolveBugTests } from "./grading/outcome.js";
import { buildReport, renderMarkdown, type Report } from "./grading/report.js";
import { isRunning, runTests, type RunEvent } from "./runner.js";
import type { AttemptRecord } from "./store/Store.js";

export const EXPLANATION_LIMIT = 600;

/** Attempts whose final run is being made by this process right now. */
const finalRunsInFlight = new Set<string>();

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
  const report = buildReport({
    attemptId: rec.id,
    challenge: { id: c.id, title: c.title },
    record: { bugIds: rec.bugIds, bugTests: resolveBugTests(rec, c), createdAt: rec.createdAt, lastScore: rec.lastScore },
    facts: challengeFacts(c, rec.bugIds),
    events,
    diff,
    outcome,
    generatedAt: new Date().toISOString(),
  });
  await store.putReport(rec.id, report, renderMarkdown(report));
  return report;
}

/** Produce the report, then end the attempt. The events follow the order: report, attempt-end. */
async function closeAttempt(deps: Deps, rec: AttemptRecord, c: Challenge, outcome: "finished" | "abandoned"): Promise<AttemptRecord> {
  const { sandbox, store } = deps;
  await deps.onAttemptEnd?.(rec.id);
  await sandbox.stop(rec.id);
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
  // Nothing fixed: there is nothing to explain, so go straight to the report.
  if (fixedBugIds(cur, c, events).length === 0) return closeAttempt(deps, cur, c, "finished");
  return cur;
}

/**
 * Finish: freeze the attempt, remove its sandbox and terminals, run the tests
 * one last time and record the result as the final score. The status is written
 * before the run, so a crash leaves a frozen attempt, never an editable one.
 */
export async function finishAttempt(deps: Deps, rec: AttemptRecord, c: Challenge, emit: (e: RunEvent) => void): Promise<AttemptRecord> {
  const { sandbox, store } = deps;
  if (rec.status === "finishing") throw new HttpError(409, "this attempt has already been finished");
  if (rec.status !== "active") throw new HttpError(409, "this attempt has ended");
  if (isRunning(rec.id) || finalRunsInFlight.has(rec.id)) {
    throw new HttpError(409, "A test run is in progress. Wait for it to finish, then finish the attempt.");
  }
  const health = await sandbox.available();
  if (!health.engine) throw new HttpError(503, "Docker is not running. Start your Docker engine, then try again.");
  if (health.image !== "current") throw new HttpError(503, "Setup is incomplete. Run `npm run setup`, then try again.");

  finalRunsInFlight.add(rec.id);
  try {
    const frozen = await store.update(rec.id, { status: "finishing" });
    await deps.onAttemptEnd?.(rec.id);
    await sandbox.stop(rec.id);
    await logEvent(store, rec.id, "finish", { score: frozen.lastScore });
    await runTests(deps, frozen, c, emit);
    return await afterFinalRun(deps, frozen, c);
  } finally {
    finalRunsInFlight.delete(rec.id);
  }
}

/**
 * An attempt left in the finishing state with no final run recorded (the
 * server stopped mid-run) gets its final run now. Runs in the background.
 */
export function resumeFinalRun(deps: Deps, rec: AttemptRecord, c: Challenge, events: { type: string }[]): void {
  if (rec.status !== "finishing" || !finalRunMissing(events as any)) return;
  if (isRunning(rec.id) || finalRunsInFlight.has(rec.id)) return;
  finalRunsInFlight.add(rec.id);
  void (async () => {
    try {
      await runTests(deps, rec, c, () => {});
      await afterFinalRun(deps, rec, c);
    } catch (e) {
      // Docker down or similar: the attempt stays finishing and is tried again on the next status request.
      console.error(`[finish] final run for ${rec.id} did not complete:`, e instanceof Error ? e.message : e);
    } finally {
      finalRunsInFlight.delete(rec.id);
    }
  })();
}

/** Submit or skip the explanations, then produce the report and end the attempt. */
export async function submitExplanations(deps: Deps, rec: AttemptRecord, c: Challenge, body: any): Promise<AttemptRecord> {
  if (rec.status === "ended") throw new HttpError(409, "this attempt has ended");
  if (rec.status !== "finishing") throw new HttpError(409, "finish the attempt before explaining");
  const events = await deps.store.readEvents(rec.id);
  if (finalRunMissing(events) || isRunning(rec.id) || finalRunsInFlight.has(rec.id)) {
    throw new HttpError(409, "the final test run has not finished yet");
  }
  if (body?.skip === true) {
    await logEvent(deps.store, rec.id, "explain-submit", { skipped: true });
    return closeAttempt(deps, rec, c, "finished");
  }
  const raw = body?.answers;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, "send answers as an object keyed by ticket, or skip");
  const fixed = new Set(rec.bugIds.flatMap((b, i) => (fixedBugIds(rec, c, events).includes(b) ? [`T${i + 1}`] : [])));
  const answers: Record<string, string> = {};
  for (const [ticket, text] of Object.entries(raw)) {
    if (!fixed.has(ticket)) throw new HttpError(400, `${ticket} is not a ticket that was fixed`);
    if (typeof text !== "string") throw new HttpError(400, `the explanation for ${ticket} must be text`);
    if (text.length > EXPLANATION_LIMIT) throw new HttpError(400, `the explanation for ${ticket} is longer than ${EXPLANATION_LIMIT} characters`);
    if (text.trim()) answers[ticket] = text.trim();
  }
  await logEvent(deps.store, rec.id, "explain-submit", { answers });
  return closeAttempt(deps, rec, c, "finished");
}

/** End without a final run or explanations. The report says so. */
export async function abandonAttempt(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<AttemptRecord> {
  if (rec.status === "ended") throw new HttpError(409, "this attempt has ended");
  if (isRunning(rec.id) || finalRunsInFlight.has(rec.id)) {
    throw new HttpError(409, "A test run is in progress. Wait for it to finish, then end the attempt.");
  }
  await logEvent(deps.store, rec.id, "abandon", { score: rec.lastScore });
  return closeAttempt(deps, rec, c, "abandoned");
}

function outcomeFromLog(rec: AttemptRecord, events: { type: string }[]): "finished" | "abandoned" {
  return rec.outcome ?? (events.some((e) => e.type === "abandon") ? "abandoned" : "finished");
}

/** The stored report of an ended attempt; one that ended before reports existed gets its report now. */
export async function reportFor(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<Report> {
  if (rec.status !== "ended") throw new HttpError(409, "the report is available once the attempt has ended");
  const stored = (await deps.store.getReport(rec.id)) as Report | null;
  if (stored) return stored;
  return writeReport(deps, rec, c, outcomeFromLog(rec, await deps.store.readEvents(rec.id)));
}

/** Rebuild the report from stored data. Everything but generatedAt comes out the same. */
export async function regenerateReport(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<Report> {
  if (rec.status !== "ended") throw new HttpError(409, "the report is available once the attempt has ended");
  return writeReport(deps, rec, c, outcomeFromLog(rec, await deps.store.readEvents(rec.id)));
}

