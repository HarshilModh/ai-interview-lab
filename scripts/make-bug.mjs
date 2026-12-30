#!/usr/bin/env node
// Author a bug for a challenge's pool in the bug patch format (docs/authoring-bugs.md).
//
//   npm run make-bug -- start <challenge> <bugId>   copy solution/ to .bug-drafts/<challenge>/<bugId>/
//                                                   (with the bug's current patch applied, if it has one)
//   npm run make-bug -- save  <challenge> <bugId>   write bugs/<bugId>/patch.diff from the draft, add a
//                                                   bug.json skeleton if there is none, add the bug to the pool
//   npm run make-bug -- drop  <challenge> <bugId>   delete the draft
//
// The draft is a git repository with the solution as its only commit, so
// `git diff` inside it shows the bug as it stands.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import picomatch from "picomatch";
import { CHALLENGES_DIR, HIDDEN, ROOT, notHidden } from "./lib.mjs";

const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
const [cmd, challengeId, bugId] = process.argv.slice(2);

function fail(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

if (!["start", "save", "drop"].includes(cmd) || !challengeId || !bugId) {
  fail("usage: npm run make-bug -- start|save|drop <challenge> <bugId>");
}
if (!ID_RE.test(challengeId) || !ID_RE.test(bugId)) fail("challenge and bug ids must be lower-case letters, digits and dashes");

const challengeDir = path.join(CHALLENGES_DIR, challengeId);
const challengeFile = path.join(challengeDir, "challenge.json");
if (!fs.existsSync(challengeFile)) fail(`no challenge "${challengeId}" in ${CHALLENGES_DIR}`);
const challenge = JSON.parse(fs.readFileSync(challengeFile, "utf8"));
const solution = path.join(challengeDir, "solution");
const bugDir = path.join(challengeDir, "bugs", bugId);
const patchFile = path.join(bugDir, "patch.diff");
const draft = path.join(ROOT, ".bug-drafts", challengeId, bugId);

/** Run git in the draft. The draft's own .git is found first, so the project's repository is never touched. */
function git(args, opts = {}) {
  const r = spawnSync("git", ["-c", "core.autocrlf=false", ...args], {
    cwd: draft,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(draft) },
    ...opts,
  });
  if (r.status !== 0 && !opts.allowFail) fail(`git ${args.join(" ")} failed:\n${r.stderr}`);
  return r;
}

if (cmd === "start") {
  if (fs.existsSync(draft)) fail(`a draft already exists at ${path.relative(ROOT, draft)}; save it or drop it first`);
  fs.mkdirSync(path.dirname(draft), { recursive: true });
  fs.cpSync(solution, draft, { recursive: true, filter: notHidden });
  git(["init", "-q"]);
  // Caches written while trying the draft (e.g. running Python on it) are never part of a bug.
  fs.mkdirSync(path.join(draft, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(draft, ".git", "info", "exclude"), [...HIDDEN].filter((h) => h !== ".git").map((h) => `${h}/\n`).join(""));
  git(["add", "-A"]);
  git(["-c", "user.name=make-bug", "-c", "user.email=make-bug@localhost", "commit", "-q", "-m", "solution"]);
  if (fs.existsSync(patchFile)) {
    const r = git(["apply", "--whitespace=nowarn", patchFile], { allowFail: true });
    if (r.status === 0) console.log(`Applied the current patch of "${bugId}".`);
    else console.log(`The current patch of "${bugId}" no longer applies to the solution; the draft starts from the plain solution.\n${r.stderr}`);
  }
  console.log(`Draft ready: ${path.relative(ROOT, draft)}\nEdit it, then run: npm run make-bug -- save ${challengeId} ${bugId}`);
} else if (cmd === "save") {
  if (!fs.existsSync(path.join(draft, ".git"))) fail(`no draft at ${path.relative(ROOT, draft)}; run start first`);
  git(["add", "-A"]);
  const status = git(["diff", "--cached", "--name-status", "--no-renames"]).stdout.trim();
  if (!status) fail("the draft is the same as the solution: there is no bug to save");
  const isProtected = picomatch(challenge.protected ?? [], { dot: true });
  const problems = [];
  for (const line of status.split("\n")) {
    const [kind, file] = line.split("\t");
    if (kind !== "M") problems.push(`${file}: ${kind === "A" ? "added" : kind === "D" ? "deleted" : `change "${kind}"`}; a bug may only modify existing files`);
    else if (isProtected(file)) problems.push(`${file}: protected (tests and their configuration); a scored run would undo it`);
  }
  if (problems.length) fail(`the draft cannot be saved as a bug:\n  ${problems.join("\n  ")}`);
  const diff = git(["diff", "--cached", "--no-color", "--no-ext-diff", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/"]).stdout;
  fs.mkdirSync(bugDir, { recursive: true });
  fs.writeFileSync(patchFile, diff);
  console.log(`Wrote ${path.relative(ROOT, patchFile)}`);
  const bugJson = path.join(bugDir, "bug.json");
  if (!fs.existsSync(bugJson)) {
    const skeleton = { ticket: "TODO: what a user sees, naming no file, function or line", category: "TODO", fix: "TODO: what is wrong and the minimal fix", tests: [] };
    fs.writeFileSync(bugJson, `${JSON.stringify(skeleton, null, 2)}\n`);
    console.log(`Wrote ${path.relative(ROOT, bugJson)}: fill in the ticket, category, fix and the full names of the tests it breaks`);
  }
  if (!challenge.bugs.includes(bugId)) {
    challenge.bugs.push(bugId);
    fs.writeFileSync(challengeFile, `${JSON.stringify(challenge, null, 2)}\n`);
    console.log(`Added "${bugId}" to the pool in ${path.relative(ROOT, challengeFile)}`);
  }
  console.log(`Check it with: npm run verify-challenges -- --challenge ${challengeId}`);
} else {
  fs.rmSync(draft, { recursive: true, force: true });
  console.log(`Removed ${path.relative(ROOT, draft)}`);
}
