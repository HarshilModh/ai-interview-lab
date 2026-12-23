import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { loadBug, type Challenge } from "../challenges.js";
import { diffTrees, protectedMatcher } from "../protected.js";
import type { Runtime } from "../runtimes.js";

const execFileP = promisify(execFile);

/** What the grader knows about one bug. Hidden from the browser until the attempt has ended. */
export interface BugFact {
  id: string;
  ticket: string;
  category: string;
  fix: string;
  tests: string[];
  /** Files the bug's patch touches. */
  files: string[];
  /** Lines the patch adds or removes: the size of the minimal fix. */
  patchLines: number;
}

export interface ChallengeFacts {
  /** The round's time limit; null for a round with none (free practice). */
  timeLimitMin: number | null;
  /** Decides which terminal commands count as a run. */
  runtime?: Runtime;
  bugs: BugFact[];
}

/** Files and changed-line count of a unified diff. */
export function parsePatch(patch: string): { files: string[]; lines: number } {
  const files: string[] = [];
  let lines = 0;
  for (const line of patch.split("\n")) {
    const m = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (m) files.push(m[2]);
    else if (/^[+-]/.test(line) && !/^(\+\+\+|---)( |$)/.test(line)) lines++;
  }
  return { files, lines };
}

/** Per-bug facts for the bugs an attempt was given. A bug that no longer exists is left out. */
export function challengeFacts(c: Challenge, bugIds: string[], timeLimitMin: number | null = c.timeLimitMin): ChallengeFacts {
  const bugs: BugFact[] = [];
  for (const id of bugIds) {
    try {
      const bug = loadBug(c, id);
      const patch = parsePatch(fs.readFileSync(path.join(c.dir, "bugs", id, "patch.diff"), "utf8"));
      bugs.push({ id, ticket: bug.ticket, category: bug.category, fix: bug.fix, tests: bug.tests, files: patch.files, patchLines: patch.lines });
    } catch {
      /* the bug was removed from the challenge: its per-bug signals are unavailable */
    }
  }
  return { timeLimitMin, runtime: c.runtime, bugs };
}

export interface DiffFile {
  path: string;
  change: "modified" | "deleted" | "added";
  /** Lines added plus lines removed. */
  lines: number;
}

export interface DiffStats {
  /** Changed files that are not protected. */
  files: DiffFile[];
  changedLines: number;
  /** Protected files whose content differs from the baseline. */
  protectedTouched: string[];
}

async function numstat(a: string, b: string): Promise<number> {
  try {
    await execFileP("git", ["diff", "--no-index", "--numstat", "--", a, b], { maxBuffer: 8 * 1024 * 1024 });
    return 0; // exit 0: no difference
  } catch (e: any) {
    // git diff --no-index exits 1 when the files differ; the counts are on stdout.
    const out = String(e.stdout ?? "");
    const m = /^(\d+|-)\t(\d+|-)\t/m.exec(out);
    if (!m) return 0;
    if (m[1] === "-") return 1; // binary: count as one changed line
    return Number(m[1]) + Number(m[2]);
  }
}

/**
 * Changed lines per non-protected file between the starting repository and the
 * final workspace, plus the protected files that differ. Works from the files,
 * so a change made in the terminal counts exactly like one made in the editor.
 */
export async function gatherDiffStats(baseline: string, workspace: string, protectedGlobs: string[]): Promise<DiffStats> {
  const isProtected = protectedMatcher(protectedGlobs);
  const empty = path.join(os.tmpdir(), `lab-empty-${process.pid}`);
  fs.writeFileSync(empty, "");
  try {
    const files: DiffFile[] = [];
    for (const c of diffTrees(baseline, workspace, (p) => !isProtected(p))) {
      const from = c.change === "added" ? empty : path.join(baseline, c.path);
      const to = c.change === "deleted" ? empty : path.join(workspace, c.path);
      files.push({ path: c.path, change: c.change, lines: await numstat(from, to) });
    }
    const protectedTouched = diffTrees(baseline, workspace, isProtected).map((c) => c.path);
    return { files, changedLines: files.reduce((n, f) => n + f.lines, 0), protectedTouched };
  } finally {
    fs.rmSync(empty, { force: true });
  }
}
