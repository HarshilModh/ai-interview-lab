import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "./config.js";
import { conflicts, type Conflicts, type PoolBug } from "./pool.js";
import { HIDDEN } from "./protected.js";
import type { ReportParser } from "./reportParsers.js";
import { parseRuntime, RUNTIMES, type Runtime } from "./runtimes.js";

const execFileP = promisify(execFile);

export interface Bug {
  id: string;
  /** User-visible symptom shown to the candidate. Never names a file or line. */
  ticket: string;
  category: string;
  /** Hidden: explanation of the fix. */
  fix: string;
  /** Hidden: full names of the tests this bug breaks. */
  tests: string[];
  /** Hidden: other pool bugs it must never be drawn with. */
  conflictsWith: string[];
}

export interface Challenge {
  id: string;
  title: string;
  /** One line on what the service does, shown in the picker. */
  summary: string;
  stack: string;
  /** Language the challenge is written in; decides how its dependencies are installed. */
  runtime: Runtime;
  mode: "bugfix";
  /** Nominal time limit in minutes. Only used to place the time-management marks. */
  timeLimitMin: number;
  testCmd: string;
  /** How the report the test command writes is read. */
  reportParser: ReportParser;
  reportFile: string;
  /** Where the dependency volume is mounted: the challenge's own value, else its runtime's. */
  depsTarget: string;
  /** Hidden: a type-check command the verifier runs on the solution and on each bug alone. */
  typecheckCmd?: string;
  /** The pool: every bug an attempt may be given. */
  bugs: string[];
  /** How many bugs an attempt draws from the pool. */
  bugCount: number;
  /** Globs for files a scored run always takes from the baseline (tests and their config). */
  protected: string[];
  dir: string;
}

/** The only challenge fields the browser may see. */
export interface PublicChallenge {
  id: string;
  title: string;
  summary: string;
  stack: string;
  mode: string;
  /** Bugs per attempt. */
  bugCount: number;
  /** Bugs in the pool the attempt's bugs are drawn from. */
  poolSize: number;
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

/** The challenges on offer. One whose pool is still empty is being written, and has nothing to fix yet. */
export function listChallenges(): Challenge[] {
  if (!fs.existsSync(config.challengesDir)) return [];
  return fs
    .readdirSync(config.challengesDir)
    .filter((d) => ID_RE.test(d) && fs.existsSync(path.join(config.challengesDir, d, "challenge.json")))
    .map((d) => loadChallenge(d)!)
    .filter((c) => c && c.bugs.length > 0);
}

export function loadChallenge(id: string): Challenge | null {
  if (!ID_RE.test(id)) return null;
  const dir = path.join(config.challengesDir, id);
  const file = path.join(dir, "challenge.json");
  if (!fs.existsSync(file)) return null;
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const timeLimitMin = Number.isFinite(raw.timeLimitMin) && raw.timeLimitMin > 0 ? raw.timeLimitMin : 60;
  const bugs: string[] = Array.isArray(raw.bugs) ? raw.bugs : [];
  // Without a draw size an attempt gets the whole pool, as before pools existed.
  const bugCount = Number.isInteger(raw.bugCount) && raw.bugCount > 0 ? Math.min(raw.bugCount, bugs.length) : bugs.length;
  const summary = typeof raw.summary === "string" ? raw.summary : "";
  const runtime = parseRuntime(raw.runtime, id);
  const depsTarget = typeof raw.depsTarget === "string" && raw.depsTarget ? raw.depsTarget : RUNTIMES[runtime].depsTarget;
  return {
    ...raw, summary, runtime, depsTarget, bugs, bugCount, timeLimitMin,
    protected: Array.isArray(raw.protected) ? raw.protected : [], id, dir,
  };
}

export function toPublic(c: Challenge): PublicChallenge {
  return { id: c.id, title: c.title, summary: c.summary, stack: c.stack, mode: c.mode, bugCount: c.bugCount, poolSize: c.bugs.length };
}

export function loadBug(c: Challenge, bugId: string): Bug {
  const raw = JSON.parse(fs.readFileSync(path.join(c.dir, "bugs", bugId, "bug.json"), "utf8"));
  return {
    id: bugId, ticket: raw.ticket, category: raw.category, fix: raw.fix, tests: raw.tests,
    conflictsWith: Array.isArray(raw.conflictsWith) ? raw.conflictsWith : [],
  };
}

/** A bug's patch text. */
export function readPatch(c: Challenge, bugId: string): string {
  return fs.readFileSync(path.join(c.dir, "bugs", bugId, "patch.diff"), "utf8");
}

/** The pool as the pool rules see it. */
export function poolBugs(c: Challenge): PoolBug[] {
  return c.bugs.map((id) => {
    const b = loadBug(c, id);
    return { id, tests: b.tests, conflictsWith: b.conflictsWith, patch: readPatch(c, id) };
  });
}

/** Which of the challenge's bugs may not be drawn together. */
export function challengeConflicts(c: Challenge): Conflicts {
  return conflicts(poolBugs(c));
}

export function depsVolume(challengeId: string): string {
  return `lab-deps-${challengeId}`;
}

/** Must match scripts/lib.mjs: the dependency volume is labelled with this hash. */
export function lockHash(c: Pick<Challenge, "dir" | "runtime">): string {
  const rt = RUNTIMES[c.runtime];
  const h = createHash("sha256");
  if (rt.hashTag) h.update(rt.hashTag);
  for (const f of rt.depsFiles) {
    h.update(fs.readFileSync(path.join(c.dir, "solution", f)));
  }
  return h.digest("hex").slice(0, 16);
}

/** Intro text shown to the candidate (tickets are added separately). */
export function taskText(c: Challenge): string {
  return fs.readFileSync(path.join(c.dir, "README.md"), "utf8");
}

/**
 * Build an attempt's starting repository: the solution with the given bugs
 * applied. Nothing from bugs/ is copied into the destination.
 */
export async function buildStartingRepo(c: Challenge, bugIds: string[], dest: string): Promise<void> {
  fs.cpSync(path.join(c.dir, "solution"), dest, {
    recursive: true,
    // Installed packages and caches an author's local runs left in solution/ stay out.
    filter: (src) => !HIDDEN.has(path.basename(src)),
  });
  // The workspace may sit inside another git repository (this project's own
  // checkout). There, `git apply` resolves patch paths against that repository
  // and silently skips them. The ceiling stops git from finding any repository.
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(dest) };
  for (const bugId of bugIds) {
    const patch = path.join(c.dir, "bugs", bugId, "patch.diff");
    try {
      await execFileP("git", ["apply", "--whitespace=nowarn", patch], { cwd: dest, env });
      // Prove the patch really changed the files: its reverse must now apply.
      await execFileP("git", ["apply", "-R", "--check", patch], { cwd: dest, env });
    } catch (e: any) {
      throw new Error(`bug ${bugId} could not be applied to ${c.id}: ${e.stderr || e.message}`);
    }
  }
}
