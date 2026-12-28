import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { HIDDEN } from "./protected.js";

/**
 * STAGED CHALLENGES (docs/authoring-stages.md). The solution holds the finished code. Each
 * stage has a patch that takes the code back to the stage before it, so the starting
 * repository and a reference for every stage are built from the solution. A stage's task
 * text and tests live in its own folder, never in the solution, so a repository built here
 * cannot contain a later stage by mistake.
 *
 * Used by the server and by scripts/verify-challenges.ts, so it reads no configuration.
 */

const execFileP = promisify(execFile);

/** What the functions here need to know about a challenge. */
export interface StagedSource {
  id: string;
  dir: string;
  /** Stage ids, in the order they are played. */
  stages: string[];
}

export interface Stage {
  id: string;
  /** 1 for the first stage. */
  number: number;
  title: string;
  /** Hidden until the attempt has ended: how the stage is meant to be solved. */
  approach: string;
  /** Hidden: full names of the stage's tests. The stage is passed when all of them pass. */
  tests: string[];
}

/** A file a stage adds to the repository when it unlocks. */
export interface StageFile {
  /** Relative to the repository root, with forward slashes. */
  path: string;
  content: Buffer;
}

export const stageDir = (c: StagedSource, stageId: string) => path.join(c.dir, "stages", stageId);

/** Where a stage's task text is placed in the repository. */
export const stageTaskPath = (n: number) => `tasks/stage-${n}.md`;

/** Stage `n` of a challenge, counted from 1. */
export function loadStage(c: StagedSource, n: number): Stage {
  const id = c.stages[n - 1];
  if (id === undefined) throw new Error(`challenge ${c.id} has no stage ${n}`);
  const raw = JSON.parse(fs.readFileSync(path.join(stageDir(c, id), "stage.json"), "utf8"));
  return { id, number: n, title: raw.title, approach: raw.approach, tests: raw.tests };
}

export function stageTask(c: StagedSource, n: number): string {
  return fs.readFileSync(path.join(stageDir(c, loadStage(c, n).id), "task.md"), "utf8");
}

/** The files stage `n` adds: its task text, and everything under its files/ folder. */
export function stageFiles(c: StagedSource, n: number): StageFile[] {
  const dir = stageDir(c, loadStage(c, n).id);
  const out: StageFile[] = [{ path: stageTaskPath(n), content: fs.readFileSync(path.join(dir, "task.md")) }];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(dir, "files", rel), { withFileTypes: true })) {
      if (HIDDEN.has(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if (e.isFile()) out.push({ path: r, content: fs.readFileSync(path.join(dir, "files", r)) });
      else throw new Error(`stage ${path.basename(dir)} of ${c.id}: files/${r} is not a regular file`);
    }
  };
  walk("");
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Copy a challenge's solution, without installed packages and caches an author's local runs left in it. */
export function copySolution(challengeDir: string, dest: string): void {
  fs.cpSync(path.join(challengeDir, "solution"), dest, { recursive: true, filter: (src) => !HIDDEN.has(path.basename(src)) });
}

/** Apply a patch to a repository built from a solution. Throws when it does not apply. */
export async function applyPatch(patchFile: string, dest: string): Promise<void> {
  // The workspace may sit inside another git repository (this project's own
  // checkout). There, `git apply` resolves patch paths against that repository
  // and silently skips them. The ceiling stops git from finding any repository.
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(dest) };
  await execFileP("git", ["apply", "--whitespace=nowarn", patchFile], { cwd: dest, env });
  // Prove the patch really changed the files: its reverse must now apply.
  await execFileP("git", ["apply", "-R", "--check", patchFile], { cwd: dest, env });
}

/**
 * Build the reference code for stage `n`: the solution with every later stage taken back,
 * last one first. 0 is the code an attempt starts with. No stage's text or tests are added.
 */
export async function buildStageReference(c: StagedSource, n: number, dest: string): Promise<void> {
  if (!Number.isInteger(n) || n < 0 || n > c.stages.length) throw new Error(`challenge ${c.id} has no stage ${n}`);
  copySolution(c.dir, dest);
  for (const id of c.stages.slice(n).reverse()) {
    try {
      await applyPatch(path.join(stageDir(c, id), "patch.diff"), dest);
    } catch (e: any) {
      throw new Error(`stage ${id} could not be taken back in ${c.id}: ${e.stderr || e.message}`);
    }
  }
}

/**
 * Add the text and tests of stages 1 to `n` to a repository the server is building. Only for
 * a folder no candidate has touched: it follows links and replaces what is there.
 */
export function addStageFiles(c: StagedSource, n: number, dest: string): void {
  for (let k = 1; k <= n; k++) {
    for (const f of stageFiles(c, k)) {
      const to = path.join(dest, f.path);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, f.content);
    }
  }
}

/** The repository a staged attempt starts with: the starting code, plus stage 1's text and tests. */
export async function buildStagedStart(c: StagedSource, dest: string): Promise<void> {
  await buildStageReference(c, 0, dest);
  addStageFiles(c, 1, dest);
}

/**
 * Add stage `n`'s files to a running attempt's baseline. Each file is written beside the
 * baseline and renamed into it, so a reader never sees half a file. Read-only, like the rest.
 */
export function addStageToBaseline(c: StagedSource, n: number, baseline: string): void {
  const tmp = `${baseline}.adding`;
  for (const f of stageFiles(c, n)) {
    const to = path.join(baseline, f.path);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, f.content, { mode: 0o444 });
    fs.renameSync(tmp, to);
  }
}

/**
 * Make a baseline hold the files of stages 1 to `unlocked` and of no later stage. The server
 * may have stopped between adding a stage's files and recording that it is unlocked.
 */
export function matchBaselineToStages(c: StagedSource, unlocked: number, baseline: string): void {
  for (let n = 1; n <= c.stages.length; n++) {
    const files = stageFiles(c, n);
    if (n > unlocked) for (const f of files) fs.rmSync(path.join(baseline, f.path), { force: true });
    else if (files.some((f) => !fs.existsSync(path.join(baseline, f.path)))) addStageToBaseline(c, n, baseline);
  }
}
