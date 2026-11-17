import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildStartingRepo, listChallenges, loadBug, loadChallenge, toPublic } from "../src/challenges.js";

const c = loadChallenge("movie-watchlist")!;

describe("challenges", () => {
  it("loads the challenge and its six bugs", () => {
    expect(c.bugs).toHaveLength(6);
    for (const b of c.bugs) {
      const bug = loadBug(c, b);
      expect(bug.ticket.length).toBeGreaterThan(20);
      expect(bug.tests.length).toBeGreaterThan(0);
    }
  });

  it("rejects ids that are not plain names", () => {
    expect(loadChallenge("../server")).toBeNull();
    expect(loadChallenge("nope")).toBeNull();
  });

  it("public listing carries no answers", () => {
    expect(Object.keys(toPublic(listChallenges()[0])).sort()).toEqual(["bugCount", "id", "mode", "stack", "title"]);
  });

  it("tickets describe symptoms and name no file, function or line", () => {
    for (const b of c.bugs) {
      expect(loadBug(c, b).ticket).not.toMatch(/\.ts|src\/|\bline\b|Service|Repository|\(\)/);
    }
  });

  // Regression: attempts live in <project>/attempts, inside the project's git
  // repository, where a plain `git apply` silently does nothing.
  it("applies the bugs even when the workspace is inside another git repository", async () => {
    const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-repo-")));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    fs.writeFileSync(path.join(repo, ".gitignore"), "attempts/\n");
    const dest = path.join(repo, "attempts", "abc", "workspace");
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    await buildStartingRepo(c, c.bugs, dest);
    const read = (f: string) => fs.readFileSync(path.join(dest, f), "utf8");
    expect(read("src/routes/lists.ts")).not.toContain("res.status(201).json(list)");
    expect(read("src/utils/pagination.ts")).toContain("(pageSize - 1)");
    expect(read("src/services/listService.ts")).not.toContain("ConflictError");
    expect(fs.existsSync(path.join(dest, "node_modules"))).toBe(false);
  });

  it("fails loudly when a bug cannot be applied", async () => {
    const dest = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-dup-"))), "workspace");
    await expect(buildStartingRepo(c, ["create-status", "create-status"], dest)).rejects.toThrow(/create-status could not be applied/);
  });
});
