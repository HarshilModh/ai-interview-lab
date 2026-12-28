import fs from "node:fs";
import path from "node:path";
import { baselineDir } from "../attempts.js";
import { HttpError } from "../errors.js";
import { fileHash, HIDDEN } from "../protected.js";
import type { AttemptRecord, LabEvent, Store } from "../store/Store.js";
import { readWorkspaceFile, resolveInside } from "../workspace.js";
import { changedAt, changeOf, notYetAdded, sourceAt, type Change, type ChangedFile } from "./files.js";
import { buildTimeline, type Timeline } from "./timeline.js";

/**
 * The replay's reads, used by the routes in app.ts. Like the report, the replay exists
 * only once an attempt has ended: before that the log, snapshots and planted flaws stay
 * hidden, so an active or finishing attempt is refused with 409 and nothing is read.
 *
 * File content comes from the baseline (kept after the end) and from snapshots named by
 * hashes in this attempt's own events, never by a hash the browser sends (design.md
 * decision 3). Paths are checked with the same `resolveInside` as the file API.
 */

export function requireEnded(rec: AttemptRecord): void {
  if (rec.status !== "ended") throw new HttpError(409, "the replay is available once the attempt has ended");
}

/** `GET /api/attempts/:id/replay`: the timeline of an ended attempt. */
export async function timelineFor(store: Store, rec: AttemptRecord): Promise<Timeline> {
  requireEnded(rec);
  return buildTimeline(await store.readEvents(rec.id), rec.createdAt);
}

/** The step asked for, as a whole number; a step past the last one is the last one. */
export function parseAt(raw: unknown, events: LabEvent[]): number {
  if (typeof raw !== "string" || !/^\d{1,9}$/.test(raw)) throw new HttpError(400, "at must be a step number");
  const last = events.reduce((m, e) => Math.max(m, e.seq), 0);
  return Math.min(Number(raw), last);
}

/** sha256 of a path's baseline content at a step, or null when the baseline did not have it then. */
function baselineHashOf(root: string, missing: Set<string>) {
  return (p: string): string | null => {
    if (missing.has(p)) return null;
    const file = path.resolve(root, p);
    if (!file.startsWith(root + path.sep)) return null; // never look outside the baseline
    return fileHash(file);
  };
}

export interface FilesAtStep {
  at: number;
  files: ChangedFile[];
}

/** `GET /api/attempts/:id/replay/files?at=N`: the files that differ from the baseline at step N. */
export async function filesAtStep(store: Store, rec: AttemptRecord, rawAt: unknown): Promise<FilesAtStep> {
  requireEnded(rec);
  const events = await store.readEvents(rec.id);
  const at = parseAt(rawAt, events);
  const root = fs.realpathSync(baselineDir(store, rec.id));
  return { at, files: changedAt(events, at, baselineHashOf(root, notYetAdded(events, at))) };
}

export interface FileAtStep {
  at: number;
  path: string;
  change: Change | "unchanged";
  /** False when this content was not kept (a file over the snapshot limit, or a missing snapshot). */
  kept: boolean;
  /** The file's text at step `at`; null when deleted or not kept. */
  content: string | null;
  /** The step the file got this content; null when it is the starting content. */
  since: number | null;
}

/** `GET /api/attempts/:id/replay/file?at=N&path=P`: one file's content at step N. */
export async function fileAtStep(store: Store, rec: AttemptRecord, rawAt: unknown, rawPath: unknown): Promise<FileAtStep> {
  requireEnded(rec);
  const events = await store.readEvents(rec.id);
  const at = parseAt(rawAt, events);
  const root = fs.realpathSync(baselineDir(store, rec.id));
  // Rejects absolute paths, `..` and links that lead out of the baseline, as the file API does.
  const target = resolveInside(root, rawPath);
  const rel = path.relative(root, target).split(path.sep).join("/");
  if (rel.split("/").some((part) => HIDDEN.has(part))) throw new HttpError(404, "file not found");

  const src = sourceAt(events, at, rel);
  const missing = notYetAdded(events, at);
  if (src.kind === "baseline" && missing.has(rel)) throw new HttpError(404, "file not found");
  const change = changeOf(src, baselineHashOf(root, missing)(rel)) ?? "unchanged";
  switch (src.kind) {
    case "baseline":
      return { at, path: rel, change, kept: true, content: readWorkspaceFile(root, rel).content, since: null };
    case "content": {
      const buf = await store.getSnapshot(rec.id, src.hash);
      return { at, path: rel, change, kept: buf !== null, content: buf ? buf.toString("utf8") : null, since: src.seq };
    }
    case "deleted":
      return { at, path: rel, change: "deleted", kept: true, content: null, since: src.seq };
    case "not-kept":
      return { at, path: rel, change, kept: false, content: null, since: src.seq };
  }
}
