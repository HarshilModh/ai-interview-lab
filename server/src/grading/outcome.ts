import type { Challenge } from "../challenges.js";
import { loadBug } from "../challenges.js";
import type { AttemptRecord, LabEvent, StageProgress } from "../store/Store.js";

/**
 * What a round is scored by: its bugs or, in a staged round, its stages. The rules treat
 * both the same: a unit is done when all of its tests pass.
 */
export interface RoundUnits {
  staged: boolean;
  /** Every unit, in ticket or stage order. */
  ids: string[];
  /** The units the candidate was given: every bug, or the unlocked stages. */
  given: string[];
  /** Each given unit's tests; null when they cannot be known. A locked stage has no entry, so it is never done. */
  tests: Record<string, string[]> | null;
}

export interface UnitRecord {
  bugIds: string[];
  /** Which bug each target test belongs to; null when it cannot be known. */
  bugTests: Record<string, string[]> | null;
  /** Only for a staged round, where the two above are empty. */
  stages?: StageProgress;
}

export function unitsOf(r: UnitRecord): RoundUnits {
  if (!r.stages) return { staged: false, ids: r.bugIds, given: r.bugIds, tests: r.bugTests };
  const { ids, unlocked, tests } = r.stages;
  const given = ids.slice(0, unlocked);
  return { staged: true, ids, given, tests: Object.fromEntries(given.map((id) => [id, tests[id] ?? []])) };
}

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

/**
 * What the explain step asks about, by the keys its answers use: the fixed tickets (T1, T2)
 * or, in a staged round, the passed stages (S1, S2).
 */
export function explainKeys(rec: AttemptRecord, c: Challenge, events: LabEvent[]): string[] {
  if (rec.stages) return rec.stages.ids.flatMap((id, i) => (rec.stages!.passed.includes(id) ? [stageKey(i + 1)] : []));
  const fixed = fixedBugIds(rec, c, events);
  return rec.bugIds.flatMap((id, i) => (fixed.includes(id) ? [`T${i + 1}`] : []));
}

/** How stage `n` is named in explanations and in the report's links. */
export const stageKey = (n: number) => `S${n}`;

/** True when the attempt has been finished but no test run has been recorded since. */
export function finalRunMissing(events: LabEvent[]): boolean {
  let finishAt = -1;
  events.forEach((e, i) => {
    if (e.type === "finish") finishAt = i;
  });
  return finishAt !== -1 && !events.slice(finishAt).some((e) => e.type === "test-run");
}
