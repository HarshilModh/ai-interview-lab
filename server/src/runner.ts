import fs from "node:fs";
import path from "node:path";
import {
  baselineDir, changedManifest, lastRunNumber, logEvent, logUnlock, metaDir, placeStage, stagesOf, unsettle, workspaceDir, type Deps,
} from "./attempts.js";
import { depsVolume, type Challenge } from "./challenges.js";
import { pastDeadline } from "./clock.js";
import { ASSISTANT_LIMITS, config } from "./config.js";
import { HttpError } from "./errors.js";
import { buildStaging, diffProtected, type FileChange } from "./protected.js";
import { reportParsers, type TestResult } from "./reportParsers.js";
import { computeScore, computeStageScore } from "./score.js";
import { addStageToBaseline, loadStage } from "./stages.js";
import { pullFiles } from "./sandbox/sync.js";
import type { AttemptRecord, Score } from "./store/Store.js";

export type RunEvent =
  | { type: "output"; chunk: string }
  | {
      type: "result";
      /** scored: results parsed. errored: no usable results. timeout: stopped at the limit. */
      status: "scored" | "errored" | "timeout";
      tests: TestResult[];
      fileErrors: { file: string; message: string }[];
      /** The attempt's current score: updated when scored, otherwise the last valid one. */
      score: Score | null;
      /** Protected files that differed from the baseline; the originals were used. */
      protectedChanges: FileChange[];
      message: string | null;
      /** Staged round: the stage this run unlocked, if any. Its text comes with the attempt's status. */
      unlocked: { number: number; title: string } | null;
      durationMs: number;
    };

export type RunResult = Extract<RunEvent, { type: "result" }>;

const running = new Set<string>();

/** Each run's output tail is saved as meta/runs/<n>/output.log (hidden from the candidate's tools). */
export const OUTPUT_FILE = "output.log";
/** Beside it, the result as it was sent to the browser, for a page that was not listening (a final run the server made itself). */
export const RESULT_FILE = "result.json";

/** Where run `n` of an attempt keeps its files. */
export const runDirOf = (deps: Pick<Deps, "store">, attemptId: string, n: number) =>
  path.join(metaDir(deps.store, attemptId), "runs", String(n));

export function isRunning(attemptId: string): boolean {
  return running.has(attemptId);
}

/** Refuse with a 503 unless the sandbox engine is up and its image is current. Used before any run (including the final one). */
export async function requireSandboxReady(deps: Pick<Deps, "sandbox">): Promise<void> {
  const { todo } = await deps.sandbox.available();
  if (todo) throw new HttpError(503, `${todo.short}, then try again.`);
}

/**
 * Run the challenge's tests for scoring.
 *
 * The run does not happen in the attempt's own sandbox. The server builds a
 * staging copy (workspace files, with every protected path taken from the
 * baseline) and runs it in a fresh one-off sandbox with its own result folder.
 * So nothing in the workspace's tests or config, and no process the candidate
 * left running, can change the score, and the workspace is never modified.
 */
export async function runTests(
  deps: Deps,
  rec: AttemptRecord,
  challenge: Challenge,
  emit: (e: RunEvent) => void,
): Promise<void> {
  const timeoutMs = deps.testTimeoutMs ?? config.testTimeoutMs;
  if (running.has(rec.id)) throw new HttpError(409, "a test run is already in progress");
  // Counted as running before anything is waited for, so a second request cannot slip in.
  running.add(rec.id);
  try {
    await requireSandboxReady(deps);
    // Before the final run the files were brought in step when the attempt was finished.
    if (rec.status === "active") await pullFiles(deps.sandbox, rec.id);
  } catch (e) {
    running.delete(rec.id);
    throw e;
  }
  const started = Date.now();
  const { store } = deps;
  const n = lastRunNumber(store, rec.id) + 1;
  const runDir = runDirOf(deps, rec.id, n);
  const work = path.join(runDir, "work");
  const out = path.join(runDir, "out");
  try {
    const workspace = workspaceDir(store, rec.id);
    const baseline = baselineDir(store, rec.id);
    const protectedChanges = diffProtected(baseline, workspace, challenge.protected);
    fs.mkdirSync(out, { recursive: true });
    buildStaging(workspace, baseline, challenge.protected, work);

    // Keep the tail of the output, so the assistant can be shown it later when the candidate
    // attaches "the latest test output". Taken from here, never from the browser.
    const keep = ASSISTANT_LIMITS.testOutputChars;
    let output = "";
    const res = await deps.sandbox.runOnce(
      { attemptId: rec.id, runId: String(n), workDir: work, outDir: out, deps: [{ volume: depsVolume(challenge.id), target: challenge.depsTarget }] },
      ["sh", "-lc", challenge.testCmd],
      {
        timeoutMs,
        onOutput: (chunk) => {
          output += chunk;
          if (output.length > keep * 2) output = output.slice(-keep); // trim now and then, not on every chunk
          emit({ type: "output", chunk });
        },
      },
    );

    const finish = async (
      status: "scored" | "errored" | "timeout",
      score: Score | null,
      message: string | null,
      tests: TestResult[] = [],
      fileErrors: { file: string; message: string }[] = [],
      unlock: () => Promise<Unlock> = async () => ({ unlocked: null, log: async () => {} }),
    ) => {
      const durationMs = Date.now() - started;
      try {
        fs.writeFileSync(path.join(runDir, OUTPUT_FILE), output.slice(-keep));
      } catch {
        /* the output is a convenience for the assistant; losing it must not fail the run */
      }
      // What the candidate had changed when the run ended, so before a new stage's files arrive.
      const changedFiles = await changedManifest(store, rec.id).catch(() => []);
      const { unlocked, failed, log } = await unlock();
      const result: RunResult = {
        type: "result", status, tests, fileErrors, score, protectedChanges, unlocked, durationMs,
        message: failed ? "The next stage could not be added. Run the tests again." : message,
      };
      try {
        // Before the log entry: once the run is in the log, its result can be asked for.
        fs.writeFileSync(path.join(runDir, RESULT_FILE), JSON.stringify(result));
      } catch {
        /* only the results panel misses it; the score and the log do not depend on it */
      }
      await logEvent(store, rec.id, "test-run", {
        run: n,
        status,
        score,
        tests: tests.map((t) => ({ name: t.name, status: t.status })),
        fileErrors: fileErrors.map((f) => f.file),
        protectedChanges,
        changedFiles,
        durationMs,
      });
      await log();
      emit(result);
    };

    if (res.timedOut) {
      return await finish("timeout", rec.lastScore, `The run was stopped after ${Math.round(timeoutMs / 1000)} seconds.`);
    }

    const reportPath = path.join(out, challenge.reportFile);
    const parsed = fs.existsSync(reportPath)
      ? reportParsers[challenge.reportParser](fs.readFileSync(reportPath, "utf8"))
      : null;
    if (!parsed) {
      return await finish("errored", rec.lastScore, "The tests could not be run. See the output for the error.");
    }
    if (parsed.fileErrors.length > 0) {
      // Part of the suite did not run, so the results are incomplete: do not score.
      return await finish(
        "errored", rec.lastScore,
        `${parsed.fileErrors.length} test file(s) could not run, usually because the code does not compile. The score is unchanged.`,
        parsed.tests, parsed.fileErrors,
      );
    }
    // Read again: `rec` may be from before an earlier run unlocked a stage.
    const cur = (await store.get(rec.id)) ?? rec;
    if (cur.stages) {
      const { score, passed, clean } = computeStageScore(cur.stages, parsed.tests);
      await store.update(rec.id, { lastScore: score, stages: { ...cur.stages, passed } });
      // Only a run during the round unlocks: not the final run, nor one that ended after the deadline.
      const unlocks = clean && cur.stages.unlocked < cur.stages.ids.length && cur.status === "active" && !pastDeadline(cur.deadline);
      return await finish("scored", score, null, parsed.tests, [], unlocks ? () => unlockNextStage(deps, rec.id, challenge, n) : undefined);
    }
    const score = computeScore(rec.targetTests, parsed.tests);
    await store.update(rec.id, { lastScore: score });
    await finish("scored", score, null, parsed.tests);
  } finally {
    // The staging copy is only needed while the run is alive; the result file is kept.
    fs.rmSync(work, { recursive: true, force: true });
    running.delete(rec.id);
  }
}

interface Unlock {
  unlocked: { number: number; title: string } | null;
  /** The stage could not be unlocked. The run's own result stands. */
  failed?: boolean;
  /** Writes the unlock to the session log, after the run that caused it. */
  log: () => Promise<void>;
}

/**
 * Unlock the next stage: its files go in the baseline, then the record counts it, then the
 * candidate gets the files. The record decides: if the server stops before it is written the
 * stage is still locked, and if it stops after, settleStages (attempts.ts) does the rest.
 */
async function unlockNextStage(deps: Deps, id: string, challenge: Challenge, run: number): Promise<Unlock> {
  const { store } = deps;
  try {
    const rec = await store.get(id);
    if (!rec?.stages) throw new Error("the attempt's record could not be read");
    const source = stagesOf(rec, rec.stages, challenge);
    const number = rec.stages.unlocked + 1;
    const { title } = loadStage(source, number);
    addStageToBaseline(source, number, baselineDir(store, id));
    await store.update(id, { stages: { ...rec.stages, unlocked: number } });
    await placeStage(deps, id, source, number);
    return { unlocked: { number, title }, log: () => logUnlock(store, id, source, number, run) };
  } catch (e) {
    console.error(`[stages] could not unlock the next stage of ${id}:`, e instanceof Error ? e.message : e);
    unsettle(store, id); // the next request removes whatever was added
    return { unlocked: null, failed: true, log: async () => {} };
  }
}
