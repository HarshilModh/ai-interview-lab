import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildStartingRepo, challengeConflicts, listChallenges, loadBug, loadChallenge, taskText, toPublic } from "../src/challenges.js";
import { config } from "../src/config.js";
import { isValidDraw } from "../src/pool.js";
import { protectedMatcher } from "../src/protected.js";
import type { Runtime } from "../src/runtimes.js";
import { ORIGINAL_SIX } from "./helpers.js";

const c = loadChallenge("movie-watchlist")!;

/** Every file that decides which tests run and how, whether or not the solution has it. */
const MUST_PROTECT: Record<Runtime, string[]> = {
  node: ["jest.config.js", "package.json", "package-lock.json"],
  python: [
    "conftest.py", "tests/conftest.py", "bookings/conftest.py", "pytest.ini", ".pytest.ini", "pytest.toml", ".pytest.toml",
    "pyproject.toml", "setup.cfg", "tox.ini", "requirements.txt", "manage.py", "config/settings.py",
  ],
  java: [
    "src/test/java/dev/practice/AnyTest.java", "src/test/resources/junit-platform.properties", "pom.xml", ".mvn/maven.config",
    "junit-platform.properties", "src/main/resources/junit-platform.properties", "src/main/java/junit-platform.properties",
    "src/main/resources/META-INF/services/org.junit.jupiter.api.extension.Extension", "src/main/resources/META-INF/spring.factories",
    "src/main/resources/application.properties", "src/main/resources/application-test.yml", "src/main/resources/config/application.properties",
  ],
};

// Content rules every installed challenge must follow. The sandbox checks
// (tests really fail, draws revert cleanly) are in `npm run verify-challenges`.
describe.each(listChallenges().filter((ch) => ch.mode === "bugfix").map((ch) => [ch.id, ch] as const))("content rules: %s", (_id, ch) => {
  it("draws six bugs from a pool of at least six, with a summary and a 60-minute limit", () => {
    expect(ch.bugCount).toBe(6);
    expect(ch.bugs.length).toBeGreaterThanOrEqual(6);
    expect(ch.summary.length).toBeGreaterThan(10);
    expect(ch.summary.length).toBeLessThanOrEqual(100);
    expect(ch.timeLimitMin).toBe(60);
    expect(ch.typecheckCmd).toBeTruthy();
  });

  it("has task text for the attempt screen", () => {
    expect(taskText(ch).length).toBeGreaterThan(100);
  });

  it("protects the tests, the test config and the package files", () => {
    const isProtected = protectedMatcher(ch.protected);
    for (const f of [ch.runtime === "java" ? "src/test/any/file" : "tests/any/file", ...MUST_PROTECT[ch.runtime]]) expect(isProtected(f), f).toBe(true);
  });

  it("every bug has one test and a ticket that names no file, function or line", () => {
    for (const b of ch.bugs) {
      const bug = loadBug(ch, b);
      expect(bug.ticket.length, b).toBeGreaterThan(20);
      expect(bug.category, b).toBeTruthy();
      // One test per bug, so the score out of N matches the N tickets.
      expect(bug.tests, b).toHaveLength(1);
      expect(Array.isArray(bug.conflictsWith)).toBe(true);
      expect(bug.ticket, b).not.toMatch(/\.(ts|py|java)\b|src\/|bookings\/|\bline\b|Service|Repository|\(\)/);
    }
  });
});

describe("the event booking challenge", () => {
  const eb = loadChallenge("event-booking")!;

  it("is listed with its stack, six bugs per attempt and a pool of at least ten", () => {
    const listed = listChallenges().map(toPublic).find((ch) => ch.id === "event-booking")!;
    expect(listed).toMatchObject({ title: "Event Booking", stack: expect.stringContaining("Django"), mode: "bugfix", bugCount: 6 });
    expect("poolSize" in listed && listed.poolSize).toBeGreaterThanOrEqual(10);
  });

  it("is a Python challenge that protects what decides its tests, and leaves the service open", () => {
    expect(eb).toMatchObject({ runtime: "python", depsTarget: "/opt/venv", reportParser: "junit-xml" });
    const isProtected = protectedMatcher(eb.protected);
    for (const f of MUST_PROTECT.python) expect(isProtected(f), f).toBe(true);
    for (const f of ["bookings/views/events.py", "bookings/clock.py", "config/urls.py", "README.md"]) expect(isProtected(f), f).toBe(false);
  });
});

describe("challenges", () => {
  it("one with no bug or stage yet is not offered, and can still be loaded while it is written", () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-chal-")));
    for (const [id, rest] of Object.entries({
      draft: { bugs: [] }, "draft-staged": { mode: "staged", stages: [] }, ready: { bugs: ["a"] }, "ready-staged": { mode: "staged", stages: ["a"] },
    })) {
      fs.mkdirSync(path.join(root, id));
      fs.writeFileSync(path.join(root, id, "challenge.json"), JSON.stringify({ title: id, ...rest }));
    }
    const saved = config.challengesDir;
    try {
      config.challengesDir = root;
      expect(listChallenges().map((ch) => ch.id)).toEqual(["ready", "ready-staged"]);
      expect(loadChallenge("draft")).not.toBeNull();
    } finally {
      config.challengesDir = saved;
    }
  });

  it("the movie watchlist keeps its original six bugs in the pool", () => {
    expect(c.bugs).toEqual(expect.arrayContaining(ORIGINAL_SIX));
  });

  it("the original six bugs can still be drawn together", () => {
    expect(isValidDraw(ORIGINAL_SIX, c.bugs, challengeConflicts(c))).toBeNull();
  });

  it("a challenge without a draw size gives an attempt its whole pool", () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-chal-")));
    fs.mkdirSync(path.join(root, "tiny"));
    fs.writeFileSync(path.join(root, "tiny", "challenge.json"), JSON.stringify({ title: "Tiny", bugs: ["a", "b", "c"] }));
    const saved = config.challengesDir;
    try {
      (config as { challengesDir: string }).challengesDir = root;
      const tiny = loadChallenge("tiny")!;
      expect(tiny.bugCount).toBe(3);
      expect(toPublic(tiny)).toMatchObject({ bugCount: 3, poolSize: 3 });
    } finally {
      (config as { challengesDir: string }).challengesDir = saved;
    }
  });

  it("rejects ids that are not plain names", () => {
    expect(loadChallenge("../server")).toBeNull();
    expect(loadChallenge("nope")).toBeNull();
  });

  it("public listing carries no answers", () => {
    for (const ch of listChallenges()) {
      const counts = ch.mode === "staged" ? ["stageCount"] : ["bugCount", "poolSize"];
      expect(Object.keys(toPublic(ch)).sort(), ch.id).toEqual([...counts, "id", "mode", "problem", "stack", "stackName", "summary", "title"].sort());
    }
    expect(JSON.stringify(listChallenges().map(toPublic))).not.toContain("typecheck");
    expect(toPublic(c)).toMatchObject({ bugCount: 6, poolSize: c.bugs.length });
  });

  // Regression: attempts live in <project>/attempts, inside the project's git
  // repository, where a plain `git apply` silently does nothing.
  it("applies the bugs even when the workspace is inside another git repository", async () => {
    const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-repo-")));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    fs.writeFileSync(path.join(repo, ".gitignore"), "attempts/\n");
    const dest = path.join(repo, "attempts", "abc", "workspace");
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    await buildStartingRepo(c, ORIGINAL_SIX, dest);
    const read = (f: string) => fs.readFileSync(path.join(dest, f), "utf8");
    expect(read("src/routes/lists.ts")).not.toContain("res.status(201).json(list)");
    expect(read("src/utils/pagination.ts")).toContain("(pageSize - 1)");
    expect(read("src/services/listService.ts")).not.toContain("ConflictError");
    expect(fs.existsSync(path.join(dest, "node_modules"))).toBe(false);
  });

  it("leaves caches an author's local runs left in the solution out of the starting repo", async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-sol-")));
    const sol = path.join(root, "demo", "solution");
    for (const [f, text] of Object.entries({ "app/views.py": "x = 1\n", "app/__pycache__/views.cpython-311.pyc": "old", ".pytest_cache/README.md": "cache", "target/classes/App.class": "old" })) {
      fs.mkdirSync(path.dirname(path.join(sol, f)), { recursive: true });
      fs.writeFileSync(path.join(sol, f), text);
    }
    const dest = path.join(root, "workspace");
    await buildStartingRepo({ ...c, id: "demo", dir: path.join(root, "demo") }, [], dest);
    expect(fs.readFileSync(path.join(dest, "app/views.py"), "utf8")).toBe("x = 1\n");
    expect(fs.existsSync(path.join(dest, "app/__pycache__"))).toBe(false);
    expect(fs.existsSync(path.join(dest, ".pytest_cache"))).toBe(false);
    expect(fs.existsSync(path.join(dest, "target"))).toBe(false);
  });

  it("fails loudly when a bug cannot be applied", async () => {
    const dest = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-dup-"))), "workspace");
    await expect(buildStartingRepo(c, ["create-status", "create-status"], dest)).rejects.toThrow(/create-status could not be applied/);
  });
});
