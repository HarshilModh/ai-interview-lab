import path from "node:path";
import type { LabEvent } from "../store/Store.js";

/**
 * FILE STATE AT A STEP (design.md decision 2). For a path at step N, the most recent event
 * at or before N that says what the path held wins:
 *
 * - a `file-save` of the path: its `snapshot` hash (saves are exact);
 * - a `test-run`: its `changedFiles` manifest lists every file that differed from the
 *   baseline when the run read the workspace, with a snapshot hash or `deleted`. A path the
 *   manifest omits was back to its baseline content at that run. This is how edits made
 *   in the terminal show up: at the next run.
 *
 * - a `sandbox-time-up` (hosted mode): the same list, made when the round's sandbox was removed.
 *
 * - a `stage-unlock` that lists the path (a staged round): the file arrived with its baseline
 *   content, replacing whatever was there.
 *
 * With no such event the path has its baseline content, unless a later stage-unlock added it:
 * until then it did not exist (`notYetAdded`). A manifest entry with no hash
 * (a file over 1 MiB, or not a regular file) is a change whose content was not kept.
 *
 * Pure: it only reads the events, and snapshots are named by hashes from those events.
 */

export type FileSource =
  | { kind: "baseline" }
  | { kind: "content"; hash: string; seq: number }
  | { kind: "deleted"; seq: number }
  | { kind: "not-kept"; seq: number };

export type Change = "added" | "modified" | "deleted";

export interface ChangedFile {
  path: string;
  change: Change;
  /** False when the content at this step was not kept (too large, or not a regular file). */
  kept: boolean;
  /** The step the file got this content. */
  since: number;
}

/** A path as the log and the manifest write it: relative, forward slashes, no `./`. */
export function normalizePath(p: string): string {
  return path.posix.normalize(p.replace(/\\/g, "/")).replace(/^(\.\/)+/, "");
}

/**
 * Every path some event at or before `at` set, with where its content comes from. Paths
 * not in the map have their baseline content.
 */
export function sourcesAt(events: LabEvent[], at: number): Map<string, Exclude<FileSource, { kind: "baseline" }>> {
  let state = new Map<string, Exclude<FileSource, { kind: "baseline" }>>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    if (e.seq > at) break;
    if (e.type === "file-save" && typeof e.data.path === "string") {
      const hash = e.data.snapshot;
      state.set(normalizePath(e.data.path), typeof hash === "string" ? { kind: "content", hash, seq: e.seq } : { kind: "not-kept", seq: e.seq });
    } else if ((e.type === "test-run" || e.type === "sandbox-time-up") && Array.isArray(e.data.changedFiles)) {
      // The manifest is the whole workspace's difference from the baseline at this run.
      const next = new Map<string, Exclude<FileSource, { kind: "baseline" }>>();
      for (const raw of e.data.changedFiles) {
        const entry = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
        if (typeof entry.path !== "string") continue;
        const p = normalizePath(entry.path);
        if (entry.change === "deleted") next.set(p, { kind: "deleted", seq: e.seq });
        else if (typeof entry.hash === "string") next.set(p, { kind: "content", hash: entry.hash, seq: e.seq });
        else next.set(p, { kind: "not-kept", seq: e.seq });
      }
      state = next;
    } else {
      for (const p of filesUnlockedBy(e)) state.delete(p);
    }
  }
  return state;
}

/** The paths a stage-unlock event added; none for any other event. */
const filesUnlockedBy = (e: LabEvent): string[] =>
  e.type === "stage-unlock" && Array.isArray(e.data.files) ? e.data.files.filter((p): p is string => typeof p === "string").map(normalizePath) : [];

/**
 * Paths the baseline has now but did not have at step `at`: the files of the stages that
 * unlocked after it. The baseline grows as stages unlock, and is kept only as it ended.
 */
export function notYetAdded(events: LabEvent[], at: number): Set<string> {
  return new Set(events.filter((e) => e.seq > at).flatMap(filesUnlockedBy));
}

/** Where one path's content comes from at step `at`. */
export function sourceAt(events: LabEvent[], at: number, p: string): FileSource {
  return sourcesAt(events, at).get(normalizePath(p)) ?? { kind: "baseline" };
}

/**
 * How a source differs from the baseline. `baselineHash` is the sha256 of the path's
 * baseline content (the same hash snapshots are named by), or null when the baseline does
 * not have the path. Null means "same as the baseline".
 */
export function changeOf(src: FileSource, baselineHash: string | null): Change | null {
  switch (src.kind) {
    case "baseline":
      return null;
    case "deleted":
      return baselineHash === null ? null : "deleted";
    case "content":
      if (src.hash === baselineHash) return null; // saved back to the starting content
      return baselineHash === null ? "added" : "modified";
    case "not-kept":
      return baselineHash === null ? "added" : "modified";
  }
}

/** The files that differ from the baseline at step `at`, sorted by path. */
export function changedAt(events: LabEvent[], at: number, baselineHash: (p: string) => string | null): ChangedFile[] {
  const out: ChangedFile[] = [];
  for (const [p, src] of sourcesAt(events, at)) {
    const change = changeOf(src, baselineHash(p));
    if (change) out.push({ path: p, change, kept: src.kind !== "not-kept", since: src.seq });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
