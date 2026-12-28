import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { depsVolume, loadChallenge, taskText } from "../src/challenges.js";
import { listFiles, protectedMatcher } from "../src/protected.js";
import { reportParsers } from "../src/reportParsers.js";
import { addStageFiles, buildStageReference, loadStage, stageTask } from "../src/stages.js";
import { dockerReady, testSandbox } from "./helpers.js";

// Content rules of the Maze Solver. That each stage's tests pass and fail when they should is
// checked by `npm run verify-challenges`.
const maze = loadChallenge("maze-solver")!;
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-maze-")));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** What the candidate has when they reach stage `n`: the code of the stage before it, and the files so far. 6 is the finished code. */
const repoAt = (n: number) => path.join(root, `stage-${n}`);
beforeAll(async () => {
  for (let n = 1; n <= maze.stages.length + 1; n++) {
    await buildStageReference(maze, n - 1, repoAt(n));
    addStageFiles(maze, Math.min(n, maze.stages.length), repoAt(n));
  }
});

describe("the Maze Solver's content", () => {
  it("is a 45-minute staged challenge in five stages", () => {
    expect(maze).toMatchObject({ mode: "staged", timeLimitMin: 45, runtime: "python", bugs: [] });
    expect(maze.stages).toEqual(["wrong-path", "shortest-path", "one-way-cells", "keys-and-doors", "bombs"]);
    expect(maze.summary.length).toBeLessThanOrEqual(100);
  });

  it("protects the tests, the task texts and every file pytest reads its settings from", () => {
    const isProtected = protectedMatcher(maze.protected);
    for (const f of [
      "tests/any/file", "tasks/stage-2.md", "mazes/stage-2.txt", "conftest.py", "maze/conftest.py", "pytest.ini", ".pytest.ini",
      "pytest.toml", ".pytest.toml", "pyproject.toml", "setup.cfg", "tox.ini", "requirements.txt",
    ]) expect(isProtected(f), f).toBe(true);
    for (const f of ["maze/solver.py", "maze/new_module.py", "mazes/mine.txt"]) expect(isProtected(f), f).toBe(false);
  });

  // The words that would give a later stage away, by the stage that introduces them.
  const NEW_IN: [number, RegExp][] = [
    [2, /shortest|fewest|breadth|queue|visited|open areas? may/i],
    [3, /one-way|arrow|direction it points/i],
    [4, /\bkeys?\b|\bdoors?\b/i],
    [5, /bomb/i],
  ];
  it.each([1, 2, 3, 4, 5])("nothing at stage %i hints at a later stage", (n) => {
    const seen = [`README: ${taskText(maze)}`, ...listFiles(repoAt(n)).map((f) => `${f}: ${fs.readFileSync(path.join(repoAt(n), f), "utf8")}`)];
    for (const [stage, words] of NEW_IN.filter(([s]) => s > n)) {
      for (const text of seen) expect(words.exec(text)?.[0], `${text.split(":")[0]} mentions stage ${stage}`).toBeUndefined();
      expect(seen.join("\n")).not.toContain(loadStage(maze, stage).title);
    }
    for (let k = 1; k <= 5; k++) expect(seen.join("\n")).not.toContain(loadStage(maze, k).approach);
  });

  it("uses only the formatting the task panel shows", () => {
    for (const text of [taskText(maze), ...maze.stages.map((_, i) => stageTask(maze, i + 1))]) {
      expect(text).not.toMatch(/^(##|```|[ \t]+\S|\d+\. |\* |\|)/m);
    }
  });

  it("states its limits and gives an example in every task text", () => {
    maze.stages.forEach((id, i) => {
      const text = stageTask(maze, i + 1);
      expect(text, id).toMatch(new RegExp(`^# Stage ${i + 1}: ${loadStage(maze, i + 1).title}\n`));
      const mazes = [...text.matchAll(/`([#.SX^v<>a-hA-H]+)`/g)].map((m) => m[1]).join("\n");
      expect(mazes, id).toMatch(/S/);
      expect(mazes, id).toMatch(/X/);
      expect(text, id).toContain("`None`");
    });
  });
});

describe.skipIf(!dockerReady)("a scored run of the Maze Solver (needs Docker)", () => {
  const sandbox = testSandbox();
  const run = async (name: string, from: number, solver: string | null, command = maze.testCmd) => {
    const work = path.join(root, name);
    const out = path.join(root, `${name}-out`);
    fs.cpSync(repoAt(from), work, { recursive: true });
    fs.mkdirSync(out);
    if (solver) fs.writeFileSync(path.join(work, "maze/solver.py"), solver);
    let output = "";
    await sandbox.runOnce(
      { attemptId: name, runId: "1", workDir: work, outDir: out, deps: [{ volume: depsVolume(maze.id), target: maze.depsTarget }] },
      ["sh", "-lc", command],
      { timeoutMs: 120_000, onOutput: (c) => (output += c) },
    );
    const report = path.join(out, maze.reportFile);
    return { output, parsed: fs.existsSync(report) ? reportParsers[maze.reportParser](fs.readFileSync(report, "utf8")) : null };
  };

  it("one endless search fails its own test and hides no other result", async () => {
    const original = fs.readFileSync(path.join(repoAt(2), "maze/solver.py"), "utf8");
    const { parsed } = await run("endless", 1, original.replace("path: list[Position] = []", "path: list[Position] = []\n    while grid.width == 9:\n        pass"));
    const failed = parsed!.tests.filter((t) => t.status === "failed");
    expect(failed.map((t) => t.name)).toEqual(["tests.test_stage_1 test_leaves_out_several_dead_ends"]);
    expect(failed[0].message).toContain("Timeout");
    expect(parsed!.fileErrors).toEqual([]);
    expect(parsed!.tests).toHaveLength(21);
  }, 60_000);

  it("the program prints each stage's sample maze", async () => {
    const at = (n: number, args: string) => run(`commandline${n}`, n, null, `/opt/venv/bin/python -m maze ${args}`);
    const runs = await Promise.all([
      at(1, "mazes/small.txt"), at(3, "mazes/stage-2.txt"), at(4, "mazes/stage-3.txt"), at(5, "mazes/stage-4.txt"),
      at(6, "mazes/stage-5.txt --bombs 1"),
    ]);
    for (const r of runs) expect(r.output).toMatch(/\*[\s\S]*\d+ steps/);
  }, 60_000);
});
