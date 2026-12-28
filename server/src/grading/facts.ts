import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { loadBug, type Challenge } from "../challenges.js";
import { diffTrees, protectedMatcher } from "../protected.js";
import type { Runtime } from "../runtimes.js";
import { loadStage, stageDir, stageTask, type StagedSource } from "../stages.js";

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

/** What the grader knows about one unlocked stage. The approach stays hidden until the attempt has ended. */
export interface StageFact {
  id: string;
  number: number;
  title: string;
  task: string;
  approach: string;
  tests: string[];
  /** Files the stage's patch touches: the ones the stage needs changed. */
  files: string[];
  /** Lines the patch adds or removes: the size of the reference change. */
  patchLines: number;
}

export interface ChallengeFacts {
  /** The round's time limit; null for a round with none (free practice). */
  timeLimitMin: number | null;
  /** Decides which terminal commands count as a run. */
  runtime?: Runtime;
  bugs: BugFact[];
  /** Only for a staged round, which has no bugs: its unlocked stages. Nothing about a locked stage is ever here. */
  stages?: StageFact[];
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

/** Facts for stages 1 to `unlocked`. A stage that no longer exists is left out. */
export function stageFacts(c: StagedSource, unlocked: number): StageFact[] {
  const out: StageFact[] = [];
  for (let n = 1; n <= unlocked; n++) {
    try {
      const { id, title, approach, tests } = loadStage(c, n);
      const patch = parsePatch(fs.readFileSync(path.join(stageDir(c, id), "patch.diff"), "utf8"));
      out.push({ id, number: n, title, task: stageTask(c, n), approach, tests, files: patch.files, patchLines: patch.lines });
    } catch {
      /* the stage was removed from the challenge */
    }
  }
  return out;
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
  /** Those of them the baseline does not have, such as a test the candidate added. */
  protectedAdded?: string[];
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
    const touched = diffTrees(baseline, workspace, isProtected);
    const added = touched.filter((c) => c.change === "added").map((c) => c.path);
    return {
      files, changedLines: files.reduce((n, f) => n + f.lines, 0), protectedTouched: touched.map((c) => c.path),
      ...(added.length ? { protectedAdded: added } : {}),
    };
  } finally {
    fs.rmSync(empty, { force: true });
  }
}
