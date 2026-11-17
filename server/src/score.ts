import type { TestResult } from "./reportParsers.js";
import type { Score } from "./store/Store.js";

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
