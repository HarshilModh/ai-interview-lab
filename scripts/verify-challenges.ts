#!/usr/bin/env -S npx tsx
// Proves each challenge's bug pool behaves as it claims (docs/authoring-bugs.md):
//   1. structure: a summary and task text (README.md); pool list matches bugs/, conflicts name pool bugs, patches follow
//      the format and touch no protected file, bugCount fits the pool
//   2. the solution passes every test (and the type check, when the challenge declares one);
//      every declared test exists; every test file is protected
//   3. each bug alone fails exactly the tests it declares (and passes the type check)
//   4. every pair that may be drawn together fails exactly the union of their tests
//   5. every bug can be drawn (and how often it is, and how many distinct draws there are)
//   6. 20 seeded draws fail exactly the union, and leaving any one bug out turns exactly its tests green
// A staged challenge has no pool: its checks are in verify-staged.ts (docs/authoring-stages.md).
// Tests run in the sandbox image with no network, like a real attempt.
//
// The versions of a problem in different stacks are compared first (versions.ts).
//
// Options: --challenge <id>   only this challenge (its pool may be empty while it is being authored)
//          --problem <id>     only the versions of this problem
//          --stack <name>     only this tech stack ("Express", "Django", "Spring Boot")
//          --jobs <n>         test runs at once (default 4)
//          --seed <n>         draws use seeds n..n+19 (default 1)
//          --dir <path>       challenges folder (default ./challenges)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import picomatch from "picomatch";
// Plain JavaScript helpers shared with setup and doctor.
import { CHALLENGES_DIR, IMAGE, depsVolume, engineRunning, imageCurrent, lockHash, runtimeOf, volumeHash } from "./lib.mjs";
// The same pool rules the server uses to draw an attempt's bugs.
import {
  canBeDrawn, conflicts, countDraws, draw, patchFiles, patchProblems, unknownConflicts, type Conflicts, type PoolBug,
} from "../server/src/pool.js";
// The same report readers the server scores with, so the two cannot disagree on a test's name or result.
import { reportParsers, type ReportParser } from "../server/src/reportParsers.js";
import { parseProblem } from "../server/src/challenges.js";
import { applyPatch, copySolution } from "../server/src/stages.js";
import { problemsOf, versionProblems, type Version } from "./versions.js";
import { verifyStaged, type Prepared, type StagedRun } from "./verify-staged.js";

const DRAWS = 20;
const FREQUENCY_SEEDS = 1000;

// ---------- options ----------

const args = process.argv.slice(2);
function option(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const v = args[i + 1];
  if (v === undefined || v.startsWith("--")) die(`--${name} needs a value`);
  return v;
}
function intOption(name: string, fallback: number, min: number): number {
  const raw = option(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) die(`--${name} must be a whole number of at least ${min}`);
  return n;
}
const onlyChallenge = option("challenge");
const onlyProblem = option("problem");
const onlyStack = option("stack")?.toLowerCase();
const jobs = intOption("jobs", 4, 1);
const baseSeed = intOption("seed", 1, 0);
const challengesDir = path.resolve(option("dir") ?? CHALLENGES_DIR);

function die(msg: string): never {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

/** Print every problem of a stage and stop. */
function failStage(id: string, problems: string[]): never {
  console.error(`\n✗ ${id}: ${problems.length} problem${problems.length === 1 ? "" : "s"}`);
  for (const p of problems) console.error(`  - ${p.replace(/\n/g, "\n    ")}`);
  process.exit(1);
}

// ---------- challenge files ----------

interface ChallengeDef {
  id: string;
  dir: string;
  title: string;
  problem: string;
  stackName: string | null;
  timeLimitMin: number;
  testCmd: string;
  reportParser: ReportParser;
  reportFile: string;
  runtime?: string;
  mode?: unknown;
  stages: string[];
  depsTarget: string;
  summary?: unknown;
  typecheckCmd?: string;
  bugs: string[];
  bugCount: number | undefined;
  protected: string[];
}

interface BugDef extends PoolBug {
  ticket?: unknown;
  category?: unknown;
  fix?: unknown;
}

function readChallenges(): ChallengeDef[] {
  if (!fs.existsSync(challengesDir)) die(`no challenges folder at ${challengesDir}`);
  return fs
    .readdirSync(challengesDir)
    .filter((d) => fs.existsSync(path.join(challengesDir, d, "challenge.json")))
    .map((id) => {
      const raw = JSON.parse(fs.readFileSync(path.join(challengesDir, id, "challenge.json"), "utf8"));
      return {
        ...raw,
        id,
        dir: path.join(challengesDir, id),
        depsTarget: raw.depsTarget || runtimeOf({ ...raw, id }).depsTarget,
        problem: parseProblem(raw.problem, id),
        stackName: raw.stackName ?? null,
        bugs: Array.isArray(raw.bugs) ? raw.bugs : [],
        stages: Array.isArray(raw.stages) ? raw.stages : [],
        protected: Array.isArray(raw.protected) ? raw.protected : [],
      };
    });
}

function readBug(c: ChallengeDef, id: string): BugDef {
  const dir = path.join(c.dir, "bugs", id);
  const json = JSON.parse(fs.readFileSync(path.join(dir, "bug.json"), "utf8"));
  const patchFile = path.join(dir, "patch.diff");
  return {
    ...json,
    id,
    tests: Array.isArray(json.tests) ? json.tests : [],
    conflictsWith: Array.isArray(json.conflictsWith) ? json.conflictsWith : [],
    patch: fs.existsSync(patchFile) ? fs.readFileSync(patchFile, "utf8") : "",
  };
}

/** What the versions of a problem are compared by. A file that is missing is reported by the structure checks. */
function asVersion(c: ChallengeDef): Version {
  const task = path.join(c.dir, "README.md");
  return {
    id: c.id, problem: c.problem, stackName: c.stackName, title: c.title, summary: String(c.summary ?? ""),
    task: fs.existsSync(task) ? fs.readFileSync(task, "utf8") : "", timeLimitMin: c.timeLimitMin, bugCount: c.bugCount, reportParser: c.reportParser,
    bugs: c.bugs.filter((id) => fs.existsSync(path.join(c.dir, "bugs", id, "bug.json"))).map((id) => {
      const b = readBug(c, id);
      return { id, ticket: String(b.ticket ?? ""), category: String(b.category ?? ""), tests: b.tests };
    }),
  };
}

// ---------- test runs ----------

type RunResult = StagedRun;

/** A small queue so at most `jobs` containers run at once. */
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= jobs) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await work();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** The solution with some bugs applied. */
function withBugs(c: ChallengeDef, ids: string[]): Prepared {
  return {
    what: label(ids),
    build: async (dest) => {
      copySolution(c.dir, dest);
      for (const b of ids) {
        await applyPatch(path.join(c.dir, "bugs", b, "patch.diff"), dest).catch((e) => {
          throw new Error(`bug "${b}" does not apply${ids.length > 1 ? ` together with ${label(ids)}` : ""}:\n${String(e.stderr || e.message).trim()}`);
        });
      }
    },
  };
}

/** Run the challenge's type check on a repository in the sandbox. The problem as text, or null. */
async function typecheck(c: ChallengeDef, repo: Prepared): Promise<string | null> {
  return slot(async () => {
    runCount++;
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-tsc-")));
    try {
      const ws = path.join(base, "workspace");
      await repo.build(ws);
      const r = await exec("docker", [
        "run", "--rm", "--init", "--network", "none",
        "--user", `${process.getuid!()}:${process.getgid!()}`,
        "--tmpfs", "/home/sandbox:rw,mode=1777", "-e", "HOME=/home/sandbox",
        "-v", `${ws}:/workspace`, "-v", `${depsVolume(c.id)}:${c.depsTarget}:ro`,
        "-w", "/workspace", IMAGE, "sh", "-lc", c.typecheckCmd!,
      ]);
      return r.code === 0 ? null : `${repo.what} fails the type check, which would point a candidate at the problem:\n${r.out.trim().slice(0, 2000)}`;
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
}
const typecheckWith = (c: ChallengeDef, ids: string[]) => typecheck(c, withBugs(c, ids)).catch((e) => (e as Error).message);

function exec(cmd: string, argv: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { ...opts, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code: code ?? 1, out }));
    p.on("error", (e) => resolve({ code: 1, out: String(e) }));
  });
}

let runCount = 0;
const label = (ids: string[]) => (ids.length ? `[${ids.join(", ")}]` : "the solution");

/** Run the challenge's tests on a repository in the sandbox. Throws a readable message on failure. */
async function runTests(c: ChallengeDef, repo: Prepared): Promise<RunResult> {
  return slot(async () => {
    runCount++;
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-verify-")));
    try {
      const ws = path.join(base, "workspace");
      const out = path.join(base, "out");
      fs.mkdirSync(out);
      await repo.build(ws);
      const r = await exec("docker", [
        "run", "--rm", "--init", "--network", "none",
        "--user", `${process.getuid!()}:${process.getgid!()}`,
        "--tmpfs", "/home/sandbox:rw,mode=1777", "-e", "HOME=/home/sandbox",
        "-v", `${ws}:/workspace`, "-v", `${out}:/out`,
        "-v", `${depsVolume(c.id)}:${c.depsTarget}:ro`,
        "-w", "/workspace", IMAGE, "sh", "-lc", c.testCmd,
      ]);
      const report = path.join(out, c.reportFile);
      if (!fs.existsSync(report)) throw new Error(`the test run with ${repo.what} produced no report:\n${r.out.trim().slice(-2000)}`);
      const parsed = reportParsers[c.reportParser](fs.readFileSync(report, "utf8"));
      if (!parsed) throw new Error(`the report of the test run with ${repo.what} cannot be read as ${c.reportParser}:\n${r.out.trim().slice(-2000)}`);
      if (parsed.fileErrors.length > 0) {
        const { file, message } = parsed.fileErrors[0];
        throw new Error(`a test file failed to run with ${repo.what}: ${file}\n${message.slice(0, 2000)}`);
      }
      const result: RunResult = { all: new Set(), failed: new Set(), files: new Set(), fileOf: new Map() };
      for (const t of parsed.tests) {
        // Without it the check that every test file is protected would pass by seeing no files.
        if (!t.file) throw new Error(`the report does not say which file "${t.name}" is in (for pytest, add \`-o junit_family=xunit1\` to the test command)`);
        result.files.add(t.file);
        result.fileOf.set(t.name, t.file);
        result.all.add(t.name);
        if (t.status !== "passed") result.failed.add(t.name);
      }
      // A challenge has no skipped tests: one would hide a bug, so it counts as failing.
      for (const name of parsed.skipped) {
        result.all.add(name);
        result.failed.add(name);
      }
      return result;
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
}

/** The same set of bugs (in any order) is only ever run once. */
const memo = new Map<string, Promise<RunResult>>();
function runSet(c: ChallengeDef, ids: string[]): Promise<RunResult> {
  const key = `${c.id}:${[...ids].sort().join(",")}`;
  if (!memo.has(key)) memo.set(key, runTests(c, withBugs(c, [...ids].sort())));
  return memo.get(key)!;
}

const diff = (a: Set<string>, b: Set<string>) => [...a].filter((x) => !b.has(x));
const quote = (xs: string[]) => xs.map((x) => `"${x}"`).join("; ");

/** Empty when `got` fails exactly `want`; otherwise a description of the difference. */
function mismatch(got: Set<string>, want: Set<string>): string {
  const extra = diff(got, want);
  const missing = diff(want, got);
  return [
    extra.length ? `fails tests it should not: ${quote(extra)}` : "",
    missing.length ? `still passes tests it should fail: ${quote(missing)}` : "",
  ].filter(Boolean).join("\n");
}

// ---------- the checks ----------

async function verify(c: ChallengeDef): Promise<void> {
  console.log(`\n${c.id}`);
  if (volumeHash(depsVolume(c.id)) !== lockHash(c.dir, c.runtime)) die(`${c.id}: dependencies missing or out of date. Run \`npm run setup\`.`);

  // 1. Structure
  const problems: string[] = [];
  if (!Object.hasOwn(reportParsers, c.reportParser)) problems.push(`"reportParser" is ${JSON.stringify(c.reportParser)}; expected one of ${Object.keys(reportParsers).join(", ")}`);
  if (typeof c.summary !== "string" || !c.summary.trim()) problems.push(`"summary" is missing: one line on what the service does, shown in the picker`);
  else if (c.summary.length > 100) problems.push(`"summary" is ${c.summary.length} characters; keep it to 100`);
  if (!fs.existsSync(path.join(c.dir, "README.md"))) problems.push(`README.md is missing: the task text shown above the tickets when an attempt starts`);
  if (c.mode !== undefined && c.mode !== "bugfix" && c.mode !== "staged") problems.push(`"mode" is ${JSON.stringify(c.mode)}; expected bugfix or staged`);
  if (c.mode === "staged") {
    if (problems.length) failStage(c.id, problems);
    const result = await verifyStaged(c, { test: (p) => runTests(c, p), typecheck: (p) => typecheck(c, p) }, c);
    if (result.problems.length) failStage(c.id, result.problems);
    for (const line of result.passed) console.log(`  ✓ ${line}`);
    return;
  }
  // While a challenge is being authored its pool may be empty; check the solution only.
  const authoring = c.bugs.length === 0 && onlyChallenge === c.id;
  const bugsDir = path.join(c.dir, "bugs");
  const folders = fs.existsSync(bugsDir) ? fs.readdirSync(bugsDir).filter((d) => fs.statSync(path.join(bugsDir, d)).isDirectory()) : [];
  for (const f of folders) if (!c.bugs.includes(f)) problems.push(`bug folder "${f}" is not in the pool ("bugs" in challenge.json)`);
  for (const id of c.bugs) if (!folders.includes(id)) problems.push(`the pool lists "${id}" but there is no bugs/${id}/ folder`);
  if (new Set(c.bugs).size !== c.bugs.length) problems.push(`the pool lists a bug twice`);
  const bugCount = c.bugCount ?? c.bugs.length;
  if (authoring) { /* no draw size to check yet */ }
  else if (!Number.isInteger(bugCount) || bugCount < 1) problems.push(`"bugCount" must be a whole number of at least 1`);
  else if (bugCount > c.bugs.length) problems.push(`"bugCount" is ${bugCount} but the pool has only ${c.bugs.length} bugs`);
  if (problems.length) failStage(c.id, problems);

  const bugs = c.bugs.map((id) => readBug(c, id));
  const isProtected = c.protected.length ? picomatch(c.protected, { dot: true }) : () => false;
  for (const b of bugs) {
    for (const field of ["ticket", "category", "fix"] as const) {
      if (typeof b[field] !== "string" || !(b[field] as string).trim() || /^TODO/.test(b[field] as string)) problems.push(`bug "${b.id}" has no ${field}`);
    }
    if (!b.tests.length) problems.push(`bug "${b.id}" declares no tests`);
    // The score counts target tests while the score bar and the report count tickets,
    // so they agree only if every bug breaks exactly one test.
    else if (b.tests.length > 1) problems.push(`bug "${b.id}" declares ${b.tests.length} tests; a bug must break exactly one, so the score out of N matches its N tickets`);
    if (!b.patch) problems.push(`bug "${b.id}" has no patch.diff`);
    for (const p of b.patch ? patchProblems(b.patch) : []) problems.push(`bug "${b.id}": ${p}`);
    for (const f of patchFiles(b.patch)) {
      if (isProtected(f)) problems.push(`bug "${b.id}" changes protected file "${f}"; a scored run would undo it`);
    }
  }
  for (const [b, other] of unknownConflicts(bugs)) problems.push(`bug "${b}" lists "${other}" in conflictsWith, but "${other}" is not in the pool`);
  if (problems.length) failStage(c.id, problems);
  const conf = conflicts(bugs);
  console.log(`  ✓ pool of ${bugs.length} bugs, ${bugCount} per attempt; patches follow the format; ${conf.pairs().length} conflicting pair${conf.pairs().length === 1 ? "" : "s"}`);

  // 2. Solution
  const clean = await runSet(c, []).catch((e) => failStage(c.id, [e.message]));
  if (clean.failed.size) failStage(c.id, [`the solution fails ${clean.failed.size} test(s): ${quote([...clean.failed])}`]);
  if (c.typecheckCmd) {
    const t = await typecheckWith(c, []);
    if (t) failStage(c.id, [t]);
  }
  for (const b of bugs) {
    for (const t of b.tests) if (!clean.all.has(t)) problems.push(`bug "${b.id}" declares a test that does not exist: "${t}"`);
  }
  for (const f of clean.files) {
    if (!isProtected(f)) problems.push(`test file "${f}" is not covered by "protected" in challenge.json, so a candidate could edit it to change the score`);
  }
  if (problems.length) failStage(c.id, problems);
  console.log(`  ✓ solution passes all ${clean.all.size} tests${c.typecheckCmd ? " and the type check" : ""}; every declared test exists; all ${clean.files.size} test files are protected`);
  if (authoring) {
    console.log(`  - the pool is empty: stopping after the solution checks`);
    return;
  }

  // 3. Each bug alone
  await Promise.all(bugs.map(async (b) => {
    try {
      const r = await runSet(c, [b.id]);
      if (r.failed.size === 0) problems.push(`bug "${b.id}" breaks no test`);
      else {
        const m = mismatch(r.failed, new Set(b.tests));
        if (m) problems.push(`bug "${b.id}" does not fail exactly its declared tests:\n${m}`);
      }
    } catch (e) {
      problems.push((e as Error).message);
    }
  }));
  if (problems.length) failStage(c.id, problems);
  console.log(`  ✓ each of ${bugs.length} bugs alone fails exactly its declared tests`);
  if (c.typecheckCmd) {
    await Promise.all(bugs.map(async (b) => {
      const t = await typecheckWith(c, [b.id]);
      if (t) problems.push(t);
    }));
    if (problems.length) failStage(c.id, problems);
    console.log(`  ✓ each bug alone passes the type check`);
  }

  // 4. Every pair that may be drawn together
  const byId = new Map(bugs.map((b) => [b.id, b]));
  const union = (ids: string[]) => new Set(ids.flatMap((id) => byId.get(id)!.tests));
  const pairs: [string, string][] = [];
  for (let i = 0; i < bugs.length; i++) {
    for (let j = i + 1; j < bugs.length; j++) if (!conf.has(bugs[i].id, bugs[j].id)) pairs.push([bugs[i].id, bugs[j].id]);
  }
  await Promise.all(pairs.map(async ([a, b]) => {
    try {
      const m = mismatch((await runSet(c, [a, b])).failed, union([a, b]));
      if (m) {
        problems.push(
          `bugs "${a}" and "${b}" interfere: together they do not fail exactly the union of their tests.\n${m}\n` +
            `If they hide each other's failure, add "${b}" to "conflictsWith" in bugs/${a}/bug.json.`,
        );
      }
    } catch (e) {
      problems.push((e as Error).message);
    }
  }));
  if (problems.length) failStage(c.id, problems);
  console.log(`  ✓ all ${pairs.length} pairs that may be drawn together fail exactly the union of their tests`);

  // 5. Reachability (no Docker)
  for (const b of bugs) if (!canBeDrawn(b.id, c.bugs, conf, bugCount)) problems.push(`bug "${b.id}" can never be drawn: it conflicts with too many others (${conflictsOf(b.id, c.bugs, conf).join(", ")})`);
  if (problems.length) failStage(c.id, problems);
  const freq = new Map(c.bugs.map((id) => [id, 0]));
  for (let s = 0; s < FREQUENCY_SEEDS; s++) for (const id of draw(c.bugs, conf, bugCount, s)) freq.set(id, freq.get(id)! + 1);
  const total = countDraws(c.bugs, conf, bugCount);
  console.log(`  ✓ every bug can be drawn; ${total.toLocaleString("en")} distinct draw${total === 1 ? "" : "s"} of ${bugCount}`);
  const width = Math.max(...c.bugs.map((id) => id.length));
  for (const [id, n] of [...freq].sort((x, y) => y[1] - x[1])) {
    const pct = Math.round((n / FREQUENCY_SEEDS) * 100);
    console.log(`      ${id.padEnd(width)}  ${String(pct).padStart(3)}% of draws  ${"▪".repeat(Math.round(pct / 5))}`);
  }

  // 6. Seeded draws, and each draw with one bug left out
  const seeds = Array.from({ length: DRAWS }, (_, i) => baseSeed + i);
  await Promise.all(seeds.map(async (seed) => {
    const ids = draw(c.bugs, conf, bugCount, seed);
    try {
      const m = mismatch((await runSet(c, ids)).failed, union(ids));
      if (m) {
        problems.push(`the draw for seed ${seed} ${label(ids)} does not fail exactly the union of its tests:\n${m}`);
        return;
      }
      await Promise.all(ids.map(async (left) => {
        const rest = ids.filter((x) => x !== left);
        const m2 = mismatch((await runSet(c, rest)).failed, union(rest));
        if (m2) problems.push(`in the draw for seed ${seed} ${label(ids)}, reverting "${left}" does not turn exactly its tests green:\n${m2}`);
      }));
    } catch (e) {
      problems.push(`seed ${seed}: ${(e as Error).message}`);
    }
  }));
  if (problems.length) failStage(c.id, problems);
  console.log(`  ✓ ${DRAWS} draws (seeds ${seeds[0]}–${seeds.at(-1)}) fail exactly their tests, and reverting any one bug turns exactly its tests green`);
}

function conflictsOf(id: string, pool: string[], c: Conflicts): string[] {
  return pool.filter((o) => o !== id && c.has(id, o));
}

// ---------- main ----------

if (!engineRunning()) die("Docker is not running. Start it and try again.");
if (!imageCurrent()) die("Sandbox image missing or out of date. Run `npm run setup` first.");
const all = readChallenges();
const challenges = all.filter((c) =>
  (!onlyChallenge || c.id === onlyChallenge) && (!onlyProblem || c.problem === onlyProblem) && (!onlyStack || c.stackName?.toLowerCase() === onlyStack));
if (challenges.length === 0) {
  const asked = [onlyChallenge && `challenge "${onlyChallenge}"`, onlyProblem && `problem "${onlyProblem}"`, onlyStack && `stack "${onlyStack}"`].filter(Boolean);
  die(asked.length ? `No ${asked.join(" with ")} in ${challengesDir}.` : "No challenges found.");
}

const started = Date.now();
const chosen = new Set(challenges.map((c) => c.problem));
for (const versions of problemsOf(all.filter((c) => chosen.has(c.problem) && c.mode !== "staged").map(asVersion))) {
  const problems = versionProblems(versions);
  if (problems.length) failStage(versions[0].problem, problems);
  console.log(`\n${versions[0].problem}: ${versions.map((v) => v.stackName).join(", ")} are the same problem`);
}
for (const c of challenges) await verify(c);
console.log(`\nAll challenges verified: ${runCount} test runs in ${Math.round((Date.now() - started) / 1000)} s with ${jobs} at once.`);
