#!/usr/bin/env node
// Proves each challenge behaves as it claims:
//   1. the solution passes every test
//   2. every test a bug declares exists
//   3. each bug applied alone fails exactly the tests it declares
//   4. all listed bugs applied together fail exactly the union of their tests
//   5. every test file is covered by the challenge's protected files
//   6. no bug changes a protected file
// Tests run in the sandbox image with no network, like a real attempt.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import picomatch from "picomatch";
import { IMAGE, docker, engineRunning, imageCurrent, listChallenges, depsVolume, lockHash, volumeHash } from "./lib.mjs";

if (!engineRunning()) fail("Docker is not running. Start it and try again.");
if (!imageCurrent()) fail("Sandbox image missing or out of date. Run `npm run setup` first.");

function fail(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

/** Copy the solution, apply bugs, run the tests; returns {all:Set, failed:Set}. */
function runWith(c, bugIds) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-verify-")));
  const ws = path.join(base, "workspace");
  const out = path.join(base, "out");
  fs.mkdirSync(out);
  fs.cpSync(path.join(c.dir, "solution"), ws, { recursive: true, filter: (s) => path.basename(s) !== "node_modules" });
  for (const b of bugIds) {
    try {
      execFileSync("git", ["apply", "--whitespace=nowarn", path.join(c.dir, "bugs", b, "patch.diff")], { cwd: ws, stdio: "pipe", env: { ...process.env, GIT_CEILING_DIRECTORIES: base } });
    } catch (e) {
      fail(`${c.id}: bug "${b}" does not apply${bugIds.length > 1 ? ` together with [${bugIds.join(", ")}]` : ""}:\n${e.stderr}`);
    }
  }
  const r = docker([
    "run", "--rm", "--init", "--network", "none",
    "--user", `${process.getuid()}:${process.getgid()}`,
    "--tmpfs", "/home/sandbox:rw,mode=1777", "-e", "HOME=/home/sandbox",
    "-v", `${ws}:/workspace`, "-v", `${out}:/out`,
    "-v", `${depsVolume(c.id)}:${c.depsTarget}:ro`,
    "-w", "/workspace", IMAGE, "sh", "-lc", c.testCmd,
  ]);
  const report = path.join(out, c.reportFile);
  if (!fs.existsSync(report)) fail(`${c.id}: test run produced no report with bugs [${bugIds.join(", ")}]:\n${r.stdout}${r.stderr}`);
  const json = JSON.parse(fs.readFileSync(report, "utf8"));
  const all = new Set();
  const failed = new Set();
  const files = new Set();
  for (const file of json.testResults) {
    files.add(String(file.name).replace("/workspace/", ""));
    if (file.assertionResults.length === 0 && file.status === "failed") {
      fail(`${c.id}: a test file failed to run with bugs [${bugIds.join(", ")}]:\n${file.message}`);
    }
    for (const t of file.assertionResults) {
      all.add(t.fullName);
      if (t.status !== "passed") failed.add(t.fullName);
    }
  }
  fs.rmSync(base, { recursive: true, force: true });
  return { all, failed, files };
}

const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
const diff = (a, b) => [...a].filter((x) => !b.has(x));

const challenges = listChallenges();
if (challenges.length === 0) fail("No challenges found.");

for (const c of challenges) {
  console.log(`\n${c.id}`);
  if (volumeHash(depsVolume(c.id)) !== lockHash(c.dir)) fail(`${c.id}: dependencies missing or out of date. Run \`npm run setup\`.`);
  const bugs = c.bugs.map((id) => ({ id, ...JSON.parse(fs.readFileSync(path.join(c.dir, "bugs", id, "bug.json"), "utf8")) }));

  // 1. solution passes
  const clean = runWith(c, []);
  if (clean.failed.size) fail(`${c.id}: solution fails ${clean.failed.size} test(s): ${[...clean.failed].join("; ")}`);
  console.log(`  ✓ solution passes all ${clean.all.size} tests`);

  // 2. declared tests exist
  for (const b of bugs) {
    if (!b.tests?.length) fail(`${c.id}: bug "${b.id}" declares no tests`);
    for (const t of b.tests) if (!clean.all.has(t)) fail(`${c.id}: bug "${b.id}" declares a test that does not exist: "${t}"`);
  }
  console.log(`  ✓ every declared test exists`);

  // 3. each bug alone
  for (const b of bugs) {
    const r = runWith(c, [b.id]);
    const want = new Set(b.tests);
    if (r.failed.size === 0) fail(`${c.id}: bug "${b.id}" breaks no test`);
    if (!sameSet(r.failed, want)) {
      const extra = diff(r.failed, want);
      const missing = diff(want, r.failed);
      fail(
        `${c.id}: bug "${b.id}" does not fail exactly its declared tests.` +
          (extra.length ? `\n    breaks undeclared: ${extra.join("; ")}` : "") +
          (missing.length ? `\n    declared but still passing: ${missing.join("; ")}` : ""),
      );
    }
  }
  console.log(`  ✓ each of ${bugs.length} bugs alone fails exactly its declared tests`);

  // 4. all together
  const union = new Set(bugs.flatMap((b) => b.tests));
  const together = runWith(c, bugs.map((b) => b.id));
  if (!sameSet(together.failed, union)) {
    fail(
      `${c.id}: all bugs together do not fail exactly the union of declared tests.` +
        `\n    unexpected failures: ${diff(together.failed, union).join("; ") || "none"}` +
        `\n    expected but passing: ${diff(union, together.failed).join("; ") || "none"}`,
    );
  }
  console.log(`  ✓ all bugs together fail exactly ${union.size} tests; ${together.all.size - union.size} others pass`);

  // 5. test files are protected
  const isProtected = c.protected?.length ? picomatch(c.protected, { dot: true }) : () => false;
  for (const f of clean.files) {
    if (!isProtected(f)) fail(`${c.id}: test file "${f}" is not covered by "protected" in challenge.json, so a candidate could edit it to change the score`);
  }
  console.log(`  ✓ all ${clean.files.size} test files are protected`);

  // 6. bugs do not touch protected files
  for (const b of bugs) {
    const patch = fs.readFileSync(path.join(c.dir, "bugs", b.id, "patch.diff"), "utf8");
    for (const m of patch.matchAll(/^(?:\+\+\+ b|--- a)\/(.+)$/gm)) {
      if (isProtected(m[1])) fail(`${c.id}: bug "${b.id}" changes protected file "${m[1]}"; a scored run would undo it`);
    }
  }
  console.log(`  ✓ no bug changes a protected file`);
}
console.log("\nAll challenges verified.");
