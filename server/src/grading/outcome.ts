import type { Challenge } from "../challenges.js";
import { loadBug } from "../challenges.js";
import type { AttemptRecord, LabEvent } from "../store/Store.js";

/** Which bug each target test belongs to: from the record, or else from the challenge's bug definitions. */
export function resolveBugTests(rec: AttemptRecord, c: Challenge): Record<string, string[]> | null {
  if (rec.bugTests) return rec.bugTests;
  try {
    return Object.fromEntries(rec.bugIds.map((id) => [id, loadBug(c, id).tests]));
  } catch {
    return null;
  }
}

/**
 * The bugs fixed according to the last scored run in the log. A run that could
 * not be scored does not count: the last valid result stands.
 */
export function fixedBugIds(rec: AttemptRecord, c: Challenge, events: LabEvent[]): string[] {
  const bugTests = resolveBugTests(rec, c);
  if (!bugTests) return [];
  const last = [...events].reverse().find((e) => e.type === "test-run" && (e.data as any).status === "scored");
  if (!last) return [];
  const passed = new Set(((last.data as any).tests ?? []).filter((t: any) => t.status === "passed").map((t: any) => t.name));
  return rec.bugIds.filter((id) => (bugTests[id]?.length ?? 0) > 0 && bugTests[id].every((t) => passed.has(t)));
}

/** True when the attempt has been finished but no test run has been recorded since. */
export function finalRunMissing(events: LabEvent[]): boolean {
  let finishAt = -1;
  events.forEach((e, i) => {
    if (e.type === "finish") finishAt = i;
  });
  return finishAt !== -1 && !events.slice(finishAt).some((e) => e.type === "test-run");
}
