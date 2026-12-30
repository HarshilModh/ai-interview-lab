import type { TestResult } from "./reportParsers.js";
import type { Score, StageProgress } from "./store/Store.js";

/**
 * Score a run: how many target tests (those broken by the attempt's bugs) now
 * pass, plus any other test that fails (a regression). A target test missing
 * from the results counts as not passed.
 */
export function computeScore(targetTests: string[], results: TestResult[]): Score {
  const targets = new Set(targetTests);
  const passedNames = new Set(results.filter((r) => r.status === "passed").map((r) => r.name));
  const passed = targetTests.filter((t) => passedNames.has(t)).length;
  const regressions = results.filter((r) => r.status === "failed" && !targets.has(r.name)).map((r) => r.name);
  return { passed, total: targetTests.length, regressions };
}

/**
 * Score a run of a staged round: how many unlocked stages have every test passing, out of all
 * stages. Each stage counts on its own, so breaking stage 1 costs one stage, not all of them.
 * A regression is a failing test that is not the current stage's.
 *
 * `clean`: every test of every unlocked stage passed and nothing else failed, which is what
 * unlocks the next stage. A declared test missing from the results counts as not passed.
 */
export function computeStageScore(stages: StageProgress, results: TestResult[]): { score: Score; passed: string[]; clean: boolean } {
  const unlocked = stages.ids.slice(0, stages.unlocked);
  const passedNames = new Set(results.filter((r) => r.status === "passed").map((r) => r.name));
  // A test reported twice, once failing, has not passed.
  for (const r of results) if (r.status === "failed") passedNames.delete(r.name);
  const passed = unlocked.filter((id) => stages.tests[id].length > 0 && stages.tests[id].every((t) => passedNames.has(t)));
  const current = new Set(stages.tests[unlocked[unlocked.length - 1]]);
  const failed = results.filter((r) => r.status === "failed").map((r) => r.name);
  return {
    score: { passed: passed.length, total: stages.ids.length, regressions: failed.filter((t) => !current.has(t)) },
    passed,
    clean: failed.length === 0 && passed.length === unlocked.length,
  };
}
