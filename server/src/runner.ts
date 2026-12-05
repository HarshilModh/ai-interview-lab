import fs from "node:fs";
import path from "node:path";
import { baselineDir, changedManifest, logEvent, metaDir, workspaceDir, type Deps } from "./attempts.js";
import { depsVolume, type Challenge } from "./challenges.js";
import { ASSISTANT_LIMITS, config } from "./config.js";
import { HttpError } from "./errors.js";
import { buildStaging, diffProtected, type FileChange } from "./protected.js";
import { reportParsers, type TestResult } from "./reportParsers.js";
import { computeScore } from "./score.js";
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
      durationMs: number;
    };

const running = new Set<string>();

/** Each run's output tail is saved as meta/runs/<n>/output.log (hidden from the candidate's tools). */
export const OUTPUT_FILE = "output.log";

/** Where run `n` of an attempt keeps its files. */
export const runDirOf = (deps: Pick<Deps, "store">, attemptId: string, n: number) =>
  path.join(metaDir(deps.store, attemptId), "runs", String(n));

export function isRunning(attemptId: string): boolean {
  return running.has(attemptId);
}

/** Refuse with a 503 unless Docker is up and the test image is current. Used before any run (including the final one). */
export async function requireSandboxReady(deps: Pick<Deps, "sandbox">): Promise<void> {
  const health = await deps.sandbox.available();
  if (!health.engine) throw new HttpError(503, "Docker is not running. Start your Docker engine, then try again.");
  if (health.image !== "current") throw new HttpError(503, "Setup is incomplete. Run `npm run setup`, then try again.");
}

function nextRunNumber(runsDir: string): number {
  try {
    return Math.max(0, ...fs.readdirSync(runsDir).map(Number).filter(Number.isInteger)) + 1;
  } catch {
    return 1;
  }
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
  await requireSandboxReady(deps);

  running.add(rec.id);
  const started = Date.now();
  const { store } = deps;
  const runsDir = path.join(metaDir(store, rec.id), "runs");
  const n = nextRunNumber(runsDir);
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
    ) => {
      const durationMs = Date.now() - started;
      try {
        fs.writeFileSync(path.join(runDir, OUTPUT_FILE), output.slice(-keep));
      } catch {
        /* the output is a convenience for the assistant; losing it must not fail the run */
      }
      await logEvent(store, rec.id, "test-run", {
        run: n,
        status,
        score,
        tests: tests.map((t) => ({ name: t.name, status: t.status })),
        fileErrors: fileErrors.map((f) => f.file),
        protectedChanges,
        changedFiles: await changedManifest(store, rec.id).catch(() => []),
        durationMs,
      });
      emit({ type: "result", status, tests, fileErrors, score, protectedChanges, message, durationMs });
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
    const score = computeScore(rec.targetTests, parsed.tests);
    await store.update(rec.id, { lastScore: score });
    await finish("scored", score, null, parsed.tests);
  } finally {
    // The staging copy is only needed while the run is alive; the result file is kept.
    fs.rmSync(work, { recursive: true, force: true });
    running.delete(rec.id);
  }
}
