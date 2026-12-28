// The checks for a staged challenge (docs/authoring-stages.md), used by verify-challenges.ts.
// Kept apart from the Docker calls, which come in as `StagedRunner`, so each check can be tested alone.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import picomatch from "picomatch";
import { patchFiles, patchProblems } from "../server/src/pool.js";
import { listFiles } from "../server/src/protected.js";
import { addStageFiles, buildStageReference, stageDir, stageFiles, type StagedSource } from "../server/src/stages.js";

export interface StagedDef extends StagedSource {
  protected: string[];
  typecheckCmd?: string;
}

/** The outcome of one test run, as verify-challenges.ts reads it. */
export interface StagedRun {
  all: Set<string>;
  failed: Set<string>;
  files: Set<string>;
  /** The file each test is in. A skipped test has none. */
  fileOf: Map<string, string>;
}

/** A repository to run something in: `what` names it in messages, `build` fills an empty folder. */
export interface Prepared {
  what: string;
  build: (dest: string) => Promise<void>;
}

export interface StagedRunner {
  /** Run the tests. Throws a readable message when the run could not be scored. */
  test(p: Prepared): Promise<StagedRun>;
  /** Run the type check; the problem as text, or null. */
  typecheck(p: Prepared): Promise<string | null>;
}

interface StageDef {
  id: string;
  number: number;
  title?: unknown;
  approach?: unknown;
  tests: string[];
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
const quote = (xs: Iterable<string>) => [...xs].map((x) => `"${x}"`).join("; ");
const written = (v: unknown) => typeof v === "string" && v.trim() !== "" && !/^TODO/.test(v);

function readStages(c: StagedDef): StageDef[] {
  return c.stages.map((id, i) => {
    const raw = JSON.parse(fs.readFileSync(path.join(stageDir(c, id), "stage.json"), "utf8"));
    return { ...raw, id, number: i + 1, tests: Array.isArray(raw.tests) ? raw.tests : [] };
  });
}

/** What is wrong with a staged challenge's files. Needs no Docker. */
export function stageProblems(c: StagedDef, raw: { bugs?: unknown } = {}): string[] {
  const problems: string[] = [];
  if (Array.isArray(raw.bugs) && raw.bugs.length) problems.push(`"bugs" is set, but a staged challenge has no bug pool`);
  if (c.stages.length === 0) problems.push(`"stages" lists no stage`);
  if (new Set(c.stages).size !== c.stages.length) problems.push(`"stages" lists a stage twice`);
  const root = path.join(c.dir, "stages");
  const folders = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => fs.statSync(path.join(root, d)).isDirectory()) : [];
  for (const f of folders) if (!c.stages.includes(f)) problems.push(`stage folder "${f}" is not in "stages" in challenge.json`);
  for (const id of c.stages) {
    if (typeof id !== "string" || !ID_RE.test(id)) problems.push(`"${id}" is not a stage id: use lower-case letters, digits and dashes`);
    else if (!folders.includes(id)) problems.push(`"stages" lists "${id}" but there is no stages/${id}/ folder`);
    else {
      for (const f of ["stage.json", "task.md", "patch.diff"]) {
        const file = path.join(stageDir(c, id), f);
        if (!fs.existsSync(file) || !fs.readFileSync(file, "utf8").trim()) problems.push(`stage "${id}" has no ${f}`);
      }
      const files = path.join(stageDir(c, id), "files");
      if (!fs.existsSync(files) || listFiles(files).length === 0) problems.push(`stage "${id}" has no files/: it adds no test`);
    }
  }
  if (problems.length) return problems;

  const isProtected = c.protected.length ? picomatch(c.protected, { dot: true }) : () => false;
  const owner = new Map(listFiles(path.join(c.dir, "solution")).map((f) => [f, "the solution"]));
  const declaredBy = new Map<string, string>();
  for (const s of readStages(c)) {
    const name = `stage "${s.id}"`;
    if (!written(s.title)) problems.push(`${name} has no title`);
    if (!written(s.approach)) problems.push(`${name} has no approach`);
    if (s.tests.length === 0) problems.push(`${name} declares no tests`);
    for (const t of s.tests) {
      const other = declaredBy.get(t);
      if (other) problems.push(`${name} declares "${t}", which ${other === name ? "it already declares" : `${other} declares too`}`);
      declaredBy.set(t, name);
    }
    for (const f of stageFiles(c, s.number)) {
      if (!isProtected(f.path)) problems.push(`${name} adds "${f.path}", which is not covered by "protected" in challenge.json, so a candidate could edit it to change the score`);
      const other = owner.get(f.path);
      if (other) problems.push(`${name} adds "${f.path}", which is already in ${other}`);
      owner.set(f.path, name);
    }
    const patch = fs.readFileSync(path.join(stageDir(c, s.id), "patch.diff"), "utf8");
    for (const p of patchProblems(patch)) problems.push(`the patch of ${name}: ${p}`);
    for (const f of patchFiles(patch)) if (isProtected(f)) problems.push(`the patch of ${name} changes protected file "${f}"; a scored run would undo it`);
  }
  return problems;
}

/**
 * Judge the run of stage `done`'s reference with the tests of the stage after it added.
 * `done` is 0 for the starting code, and the last stage has no stage after it.
 */
export function runProblems(c: StagedDef, stages: StageDef[], done: number, r: StagedRun): string[] {
  const problems: string[] = [];
  const isProtected = c.protected.length ? picomatch(c.protected, { dot: true }) : () => false;
  const code = done === 0 ? "the starting code" : `the reference for stage "${stages[done - 1].id}"`;
  const present = stages.slice(0, done + 1);
  const next = stages[done];

  for (const f of r.files) if (!isProtected(f)) problems.push(`test file "${f}" is not covered by "protected" in challenge.json, so a candidate could edit it to change the score`);

  const declared = new Set(present.flatMap((s) => s.tests));
  for (const s of present) {
    const mine = new Set(stageFiles(c, s.number).map((f) => f.path));
    const missing = s.tests.filter((t) => !r.all.has(t));
    if (missing.length) problems.push(`stage "${s.id}" declares tests that did not run: ${quote(missing)}`);
    const extra = [...r.all].filter((t) => mine.has(r.fileOf.get(t) ?? "") && !s.tests.includes(t));
    if (extra.length) problems.push(`stage "${s.id}" has tests it does not declare: ${quote(extra)}`);
    const elsewhere = s.tests.filter((t) => r.fileOf.has(t) && !mine.has(r.fileOf.get(t)!));
    if (elsewhere.length) problems.push(`stage "${s.id}" declares tests that are not in its files: ${quote(elsewhere)}`);
  }

  // Everything but the next stage must pass: the base tests and the stages done so far.
  for (const s of stages.slice(0, done)) {
    const bad = s.tests.filter((t) => r.failed.has(t));
    if (bad.length) problems.push(`${code} fails tests of stage "${s.id}": ${quote(bad)}`);
  }
  const own = new Set(present.flatMap((s) => stageFiles(c, s.number).map((f) => f.path)));
  const base = [...r.failed].filter((t) => !declared.has(t) && !own.has(r.fileOf.get(t) ?? ""));
  if (base.length) problems.push(`${code} fails base tests: ${quote(base)}`);

  if (next && !next.tests.some((t) => r.failed.has(t))) {
    problems.push(`stage "${next.id}" is already passed by ${code}: none of its tests fail, so it would need no work`);
  }
  return problems;
}

/** Run every check. Returns the problems found, or the lines that say what passed. */
export async function verifyStaged(c: StagedDef, runner: StagedRunner, raw: { bugs?: unknown } = {}): Promise<{ problems: string[]; passed: string[] }> {
  const structure = stageProblems(c, raw);
  if (structure.length) return { problems: structure, passed: [] };
  const stages = readStages(c);
  const steps = [0, ...stages.map((s) => s.number)]; // how many stages the code has done
  const name = (n: number) => (n === 0 ? "the starting code" : `the reference for stage "${stages[n - 1].id}"`);
  const build = (code: number, tests: number) => async (dest: string) => {
    await buildStageReference(c, code, dest);
    addStageFiles(c, tests, dest);
  };

  // Building the starting code applies every patch, so a broken one is reported once, here.
  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-stages-")));
  try {
    await buildStageReference(c, 0, path.join(scratch, "repo"));
  } catch (e) {
    return { problems: [(e as Error).message.trim()], passed: [] };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }

  let total = 0;
  const found = await Promise.all(steps.map(async (n) => {
    const next = stages[n];
    const problems: string[] = [];
    try {
      const run = await runner.test({ what: `${name(n)}${next ? ` and the tests of stage "${next.id}"` : ""}`, build: build(n, Math.min(n + 1, stages.length)) });
      if (!next) total = run.all.size;
      problems.push(...runProblems(c, stages, n, run));
    } catch (e) {
      const message = (e as Error).message;
      const hint = next && stageFiles(c, next.number).some((f) => message.includes(f.path)) ? `\nA candidate who unlocks stage "${next.id}" would get a run that cannot be scored. Its tests may only use names that exist in the code before it.` : "";
      problems.push(`${message}${hint}`);
    }
    if (c.typecheckCmd) {
      const t = await runner.typecheck({ what: name(n), build: build(n, n) }).catch((e) => (e as Error).message);
      if (t) problems.push(t);
    }
    return problems;
  }));
  // A test in a stage's files is seen in several runs: report each problem once.
  const problems = [...new Set(found.flat())];
  if (problems.length) return { problems, passed: [] };
  return {
    problems: [],
    passed: [
      `${stages.length} stages; patches follow the format; every file a stage adds is protected`,
      `each stage's reference passes the base tests and every stage up to it${c.typecheckCmd ? ", and the type check" : ""}; the finished code passes all ${total} tests`,
      `the code before each stage gives a scored run that fails that stage: ${stages.map((s) => s.id).join(", ")}`,
      `the declared tests are exactly the ones that run`,
    ],
  };
}
