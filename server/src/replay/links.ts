import { stageKey, unitsOf, type UnitRecord } from "../grading/outcome.js";
import type { Report } from "../grading/report.js";
import type { AreaKey } from "../grading/scorecard.js";
import {
  closingEvent, firstRunOf, fixProgress, longestStall, savesBeforeRuns, timeBounds,
} from "../grading/signals.js";
import type { LabEvent } from "../store/Store.js";
import type { Runtime } from "../runtimes.js";
import { normalizePath } from "./files.js";

/**
 * FEEDBACK LINKS (design.md decision 5): for each scored area, suggestion and ticket, the
 * events that decided it. The first link of an area is where the replay opens.
 *
 * Worked out when the report is read and never written into it. A pure function of the
 * stored report, the log and the attempt's bug-to-test mapping, using the same helpers as
 * the signals, so reports saved under older rules versions get links too.
 */

export interface FeedbackLinks {
  /** Event sequence numbers per scored area, without repeats. */
  areas: Partial<Record<AreaKey, number[]>>;
  /** In the order of the report's suggestions: each takes its area's links. */
  suggestions: number[][];
  /** Ticket id -> the first run where all of its tests pass, or null when none did. */
  tickets: Record<string, number | null>;
  /** Only for a staged round: the same for each unlocked stage, keyed S1, S2 and so on. */
  stages?: Record<string, number | null>;
}

/** What the links need from the attempt record; the report does not hold these. */
export interface LinkRecord extends UnitRecord {
  createdAt: string;
  /** The challenge's runtime, so the first run is the one the score used. */
  runtime?: Runtime;
}

const seqs = (events: (LabEvent | undefined)[]) => [...new Set(events.filter((e) => e !== undefined).map((e) => e!.seq))];

export function feedbackLinks(events: LabEvent[], report: Report, record: LinkRecord): FeedbackLinks {
  const evs = [...events].sort((a, b) => a.seq - b.seq);
  const signals = report.signals;
  const testRuns = evs.filter((e) => e.type === "test-run");
  const lastRun = testRuns[testRuns.length - 1];
  const units = unitsOf(record);
  const progress = fixProgress(evs, units);
  // Where an area with nothing to point at goes: the moment the work ended.
  const closing = closingEvent(evs) ?? evs[evs.length - 1];
  const bySeq = (seq: number) => evs.find((e) => e.seq === seq);

  const rules: Record<AreaKey, () => (LabEvent | undefined)[]> = {
    reproduce: () => [firstRunOf(evs, record.runtime)?.event],

    breakdown: () => {
      const most = Math.max(0, ...progress.map((p) => p.fresh.length));
      return [most > 0 ? progress.find((p) => p.fresh.length === most)!.run : undefined];
    },

    discipline: () => {
      const last = progress.length ? progress[progress.length - 1].run : testRuns.filter((e) => (e.data as any).status === "scored").pop();
      if (((last?.data as any)?.score?.regressions?.length ?? 0) > 0) return [last];
      const runs = savesBeforeRuns(evs);
      const most = Math.max(0, ...runs.map((r) => r.saves));
      return [runs.find((r) => r.saves === most)?.run];
    },

    quality: () => {
      const offending = [...(signals.unrelatedFiles ?? []), ...(signals.protectedTouched ?? [])];
      const found = offending.map((file) => {
        const touches = (p: unknown) => typeof p === "string" && normalizePath(p) === file;
        // The first save of the file; a file only changed in the terminal shows at a run.
        return (
          evs.find((e) => e.type === "file-save" && touches(e.data.path)) ??
          testRuns.find((e) => ((e.data as any).changedFiles ?? []).some((f: any) => touches(f?.path)))
        );
      });
      const links = found.filter((e) => e !== undefined).sort((a, b) => a!.seq - b!.seq);
      return links.length ? links : [lastRun];
    },

    time: () => {
      const { startTs, endTs } = timeBounds(evs, record.createdAt);
      const fixes = progress.filter((p) => p.fresh.length > 0).map((p) => p.run);
      return [...fixes, longestStall(evs, startTs, endTs).endedBy ?? undefined];
    },

    prompts: () => {
      const prompts = signals.prompts ?? [];
      const weak = [...prompts.filter((p) => p.broad), ...prompts.filter((p) => !p.broad && p.specific === null)];
      return (weak.length ? weak : prompts.slice(0, 1)).map((p) => bySeq(p.seq));
    },

    checking: () => {
      const flawEvent = (promptSeq: number) => evs.find((e) => e.type === "planted-flaw" && e.data.promptSeq === promptSeq);
      const flaws = signals.flaws?.flaws ?? [];
      const pastes = signals.aiPastes ?? [];
      const failed = [
        ...flaws.filter((f) => f.outcome === "shipped").map((f) => flawEvent(f.promptSeq)),
        ...pastes.filter((p) => !p.checked).map((p) => bySeq(p.seq)),
      ];
      if (failed.length) return failed;
      // Nothing went wrong: show what was checked.
      return pastes.length
        ? pastes.map((p) => bySeq(p.seq))
        : flaws.filter((f) => f.outcome === "caught").map((f) => flawEvent(f.promptSeq));
    },

    explanation: () => [evs.find((e) => e.type === "explain-submit")],
  };

  const areas: Partial<Record<AreaKey, number[]>> = {};
  for (const area of report.areas) {
    if (area.score === null) continue; // nothing decided it
    const links = seqs(rules[area.key]?.() ?? []);
    areas[area.key] = links.length ? links : seqs([closing]);
  }

  const doneAt = (ids: string[], key: (n: number) => string) =>
    Object.fromEntries(ids.map((id, i) => [key(i + 1), progress.find((p) => p.nowFixed.includes(id))?.run.seq ?? null]));

  return {
    areas,
    suggestions: report.suggestions.map((s) => areas[s.area] ?? []),
    tickets: doneAt(record.bugIds, (n) => `T${n}`), // in ticket order: bugIds[0] is ticket T1
    ...(units.staged ? { stages: doneAt(units.given, stageKey) } : {}),
  };
}
