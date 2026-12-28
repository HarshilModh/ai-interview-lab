import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import picomatch from "picomatch";

/**
 * Folders that are never part of the candidate's repository: installed packages,
 * version control, the lab's own files, and what Python, pytest and Maven write
 * while running. Hidden folders are not listed, not readable by the assistant, not
 * counted as changes and never copied into a scored run. Mirrored by HIDDEN in
 * scripts/lib.mjs.
 */
export const HIDDEN = new Set(["node_modules", ".git", ".lab", "__pycache__", ".pytest_cache", "target"]);

export type Change = "modified" | "deleted" | "added";
export interface FileChange {
  path: string;
  change: Change;
}

export function protectedMatcher(globs: string[]): (relPath: string) => boolean {
  if (globs.length === 0) return () => false;
  return picomatch(globs, { dot: true });
}

/** Relative paths (forward slashes) of all files and links under root, skipping hidden folders. */
export function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (HIDDEN.has(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else out.push(r); // files and links; links are never followed
    }
  };
  walk(root, "");
  return out.sort();
}

/** Content hash of a file; a link is identified by where it points, not what it points at. */
export function fileHash(file: string): string | null {
  try {
    const st = fs.lstatSync(file);
    if (st.isSymbolicLink()) return "link:" + fs.readlinkSync(file);
    if (!st.isFile()) return null;
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

/** Differences between two trees, optionally limited to paths accepted by `only`. */
export function diffTrees(baseline: string, workspace: string, only?: (p: string) => boolean): FileChange[] {
  const keep = only ?? (() => true);
  const base = listFiles(baseline).filter(keep);
  const work = new Set(listFiles(workspace).filter(keep));
  const changes: FileChange[] = [];
  for (const p of base) {
    if (!work.has(p)) changes.push({ path: p, change: "deleted" });
    else if (fileHash(path.join(baseline, p)) !== fileHash(path.join(workspace, p))) changes.push({ path: p, change: "modified" });
    work.delete(p);
  }
  for (const p of work) changes.push({ path: p, change: "added" });
  return changes.sort((a, b) => a.path.localeCompare(b.path));
}

/** Protected files in the workspace that differ from the baseline. */
export function diffProtected(baseline: string, workspace: string, globs: string[]): FileChange[] {
  return diffTrees(baseline, workspace, protectedMatcher(globs));
}

/**
 * Build the folder a scored run executes in: the workspace's files, except that
 * every protected path comes from the baseline and only from the baseline.
 * So a protected file that was modified, deleted or added in the workspace
 * ends up exactly as it was when the attempt started.
 */
export function buildStaging(workspace: string, baseline: string, globs: string[], dest: string): void {
  const isProtected = protectedMatcher(globs);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const copy = (fromRoot: string, rel: string) => {
    const from = path.join(fromRoot, rel);
    const to = path.join(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const st = fs.lstatSync(from);
    if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), to);
    else fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
  };
  for (const rel of listFiles(workspace)) if (!isProtected(rel)) copy(workspace, rel);
  for (const rel of listFiles(baseline)) if (isProtected(rel)) copy(baseline, rel);
}
