import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { conflicts, type Conflicts, type PoolBug } from "./pool.js";
import type { ReportParser } from "./reportParsers.js";
import { parseRuntime, RUNTIMES, type Runtime } from "./runtimes.js";
import type { Packages } from "./sandbox/Sandbox.js";
import { applyPatch, buildStagedStart, copySolution } from "./stages.js";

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

export type ChallengeMode = "bugfix" | "staged";

export interface Challenge {
  id: string;
  title: string;
  /** One line on what the service does, shown in the picker. */
  summary: string;
  stack: string;
  /** The problem this challenge is a version of; its own id when it names none. The versions of a problem differ only in their tech stack. */
  problem: string;
  /** The stack in one name, as the candidate chooses it ("Express"). Null when the challenge declares none. */
  stackName: string | null;
  /** Language the challenge is written in; decides how its dependencies are installed. */
  runtime: Runtime;
  /** bugfix: each attempt draws bugs from the pool. staged: a feature built in the listed stages. */
  mode: ChallengeMode;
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
  /** Staged challenges: the stage ids, in the order they are played. Empty for a bug-fix challenge. */
  stages: string[];
  /** Globs for files a scored run always takes from the baseline (tests and their config). */
  protected: string[];
  dir: string;
}

/** The only challenge fields the browser may see: counts, never a bug's or a stage's name. */
export type PublicChallenge = { id: string; title: string; summary: string; stack: string; problem: string; stackName: string | null } & (
  | {
      mode: "bugfix";
      /** Bugs per attempt. */
      bugCount: number;
      /** Bugs in the pool the attempt's bugs are drawn from. */
      poolSize: number;
    }
  | { mode: "staged"; stageCount: number }
);

const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

/** The challenges on offer. One with no bug or stage yet is still being written, and has nothing to do. */
export function listChallenges(): Challenge[] {
  if (!fs.existsSync(config.challengesDir)) return [];
  return fs
    .readdirSync(config.challengesDir)
    .filter((d) => ID_RE.test(d) && fs.existsSync(path.join(config.challengesDir, d, "challenge.json")))
    .map((d) => loadChallenge(d)!)
    .filter((c) => c.bugs.length > 0 || c.stages.length > 0);
}

export function loadChallenge(id: string): Challenge | null {
  if (!ID_RE.test(id)) return null;
  const dir = path.join(config.challengesDir, id);
  const file = path.join(dir, "challenge.json");
  if (!fs.existsSync(file)) return null;
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const timeLimitMin = Number.isFinite(raw.timeLimitMin) && raw.timeLimitMin > 0 ? raw.timeLimitMin : 60;
  const mode = parseMode(raw.mode, id);
  const bugs: string[] = mode === "bugfix" && Array.isArray(raw.bugs) ? raw.bugs : [];
  const stages: string[] = mode === "staged" && Array.isArray(raw.stages) ? raw.stages : [];
  // Without a draw size an attempt gets the whole pool, as before pools existed.
  const bugCount = Number.isInteger(raw.bugCount) && raw.bugCount > 0 ? Math.min(raw.bugCount, bugs.length) : bugs.length;
  const summary = typeof raw.summary === "string" ? raw.summary : "";
  const runtime = parseRuntime(raw.runtime, id);
  const depsTarget = typeof raw.depsTarget === "string" && raw.depsTarget ? raw.depsTarget : RUNTIMES[runtime].depsTarget;
  return {
    ...raw, summary, runtime, mode, problem: parseProblem(raw.problem, id), stackName: parseStackName(raw.stackName), depsTarget, bugs, bugCount, stages, timeLimitMin,
    protected: Array.isArray(raw.protected) ? raw.protected : [], id, dir,
  };
}

/** The problem a challenge is a version of: itself when it declares none. */
export function parseProblem(value: unknown, challengeId: string): string {
  if (value === undefined) return challengeId;
  if (typeof value === "string" && ID_RE.test(value)) return value;
  throw new Error(`challenge ${challengeId}: "problem" is ${JSON.stringify(value)}; expected lower-case letters, digits and dashes`);
}

const parseStackName = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** A challenge's mode: `bugfix` when it declares none. */
function parseMode(value: unknown, challengeId: string): ChallengeMode {
  if (value === undefined) return "bugfix";
  if (value === "bugfix" || value === "staged") return value;
  throw new Error(`challenge ${challengeId}: unknown mode ${JSON.stringify(value)} (expected bugfix or staged)`);
}

export function toPublic(c: Challenge): PublicChallenge {
  const about = { id: c.id, title: c.title, summary: c.summary, stack: c.stack, problem: c.problem, stackName: c.stackName };
  return c.mode === "staged"
    ? { ...about, mode: c.mode, stageCount: c.stages.length }
    : { ...about, mode: c.mode, bugCount: c.bugCount, poolSize: c.bugs.length };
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

/** The packages a challenge needs, as a sandbox finds them. */
export const packagesOf = (c: Challenge): Packages => ({
  volume: depsVolume(c.id), target: c.depsTarget, runtime: c.runtime, hash: lockHash(c),
});

/** Intro text shown to the candidate (tickets are added separately). */
export function taskText(c: Challenge): string {
  return fs.readFileSync(path.join(c.dir, "README.md"), "utf8");
}

/**
 * Build an attempt's starting repository. Bug-fix: the solution with the given bugs applied;
 * nothing from bugs/ is copied into the destination. Staged: the starting code with stage 1.
 */
export async function buildStartingRepo(c: Challenge, bugIds: string[], dest: string): Promise<void> {
  if (c.mode === "staged") return buildStagedStart(c, dest);
  copySolution(c.dir, dest);
  for (const bugId of bugIds) {
    try {
      await applyPatch(path.join(c.dir, "bugs", bugId, "patch.diff"), dest);
    } catch (e: any) {
      throw new Error(`bug ${bugId} could not be applied to ${c.id}: ${e.stderr || e.message}`);
    }
  }
}
