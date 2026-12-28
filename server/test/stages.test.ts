import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildStartingRepo, listChallenges, loadChallenge, toPublic, type Challenge } from "../src/challenges.js";
import { config } from "../src/config.js";
import { listFiles } from "../src/protected.js";
import { addStageFiles, buildStageReference, loadStage, stageFiles, stageTask } from "../src/stages.js";
import { dockerReady } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const FIXTURE = path.join(import.meta.dirname, "fixtures/staged/word-tools");
// Imported by path: the scripts folder is outside the server's own sources.
const { stageProblems }: any = await import(path.join(ROOT, "scripts/verify-staged.ts"));

const made: string[] = [];
const temp = () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-stages-")));
  made.push(d);
  return d;
};
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

/** Load a challenge from another challenges folder. */
function loadFrom(root: string, id: string): Challenge {
  const saved = config.challengesDir;
  config.challengesDir = root;
  try {
    return loadChallenge(id)!;
  } finally {
    config.challengesDir = saved;
  }
}

/** A copy of the fixture that a test may break. */
function copy(id = "word-tools"): { root: string; dir: string; edit: (file: string, from: string, to: string) => void; load: () => Challenge } {
  const root = temp();
  const dir = path.join(root, id);
  fs.cpSync(FIXTURE, dir, { recursive: true });
  return {
    root, dir,
    edit: (file, from, to) => {
      const before = fs.readFileSync(path.join(dir, file), "utf8");
      expect(before).toContain(from);
      fs.writeFileSync(path.join(dir, file), before.replace(from, to));
    },
    load: () => loadFrom(root, id),
  };
}

const fixture = loadFrom(path.dirname(FIXTURE), "word-tools");
const CODE = "words/text.py";

describe("loading a staged challenge", () => {
  it("has its stages in order, and no bugs", () => {
    expect(fixture).toMatchObject({ mode: "staged", stages: ["word-count", "longest-word", "ignored-words"], bugs: [], bugCount: 0, timeLimitMin: 45 });
    expect(loadStage(fixture, 2)).toEqual({
      id: "longest-word", number: 2, title: "Longest word", approach: expect.stringContaining("strict comparison"),
      tests: ["tests.test_stage_2 test_longest_word", "tests.test_stage_2 test_first_of_equal_words"],
    });
    expect(stageTask(fixture, 1)).toContain("# Count the words");
    expect(() => loadStage(fixture, 0)).toThrow("no stage 0");
    expect(() => loadStage(fixture, 4)).toThrow("no stage 4");
  });

  it("a challenge that declares no mode loads as a bug-fix challenge with no stages", () => {
    const all = listChallenges().filter((c) => c.id !== "maze-solver");
    expect(all.map((c) => c.id)).toEqual([
      "community-board", "community-board-django", "community-board-spring",
      "event-booking", "event-booking-express", "event-booking-spring",
      "issue-tracker", "issue-tracker-django", "issue-tracker-spring",
      "loan-service", "loan-service-django", "loan-service-spring",
      "movie-watchlist", "movie-watchlist-django", "movie-watchlist-spring",
    ]);
    for (const c of all) expect([c.mode, c.stages, c.bugCount], c.id).toEqual(["bugfix", [], 6]);
  });

  it("refuses a mode it does not know", () => {
    const c = copy();
    c.edit("challenge.json", '"staged"', '"timed"');
    expect(c.load).toThrow('challenge word-tools: unknown mode "timed"');
  });

  it("is listed with its mode and number of stages, and no stage's name", () => {
    const saved = config.challengesDir;
    config.challengesDir = path.dirname(FIXTURE);
    try {
      expect(listChallenges().map(toPublic)).toEqual([
        {
          id: "word-tools", problem: "word-tools", title: fixture.title, summary: fixture.summary,
          stack: fixture.stack, stackName: null, mode: "staged", stageCount: 3,
        },
      ]);
    } finally {
      config.challengesDir = saved;
    }
    const maze = toPublic(loadChallenge("maze-solver")!);
    expect(maze).toMatchObject({ mode: "staged", stageCount: 5 });
    for (let n = 1; n <= 5; n++) expect(JSON.stringify(maze)).not.toContain(loadStage(loadChallenge("maze-solver")!, n).title);
  });
});

describe("building the code of a stage", () => {
  it("takes the later stages back from the solution", async () => {
    const code: string[] = [];
    for (let n = 0; n <= 3; n++) {
      const dest = path.join(temp(), "repo");
      await buildStageReference(fixture, n, dest);
      expect(listFiles(dest), `stage ${n}`).toEqual(listFiles(path.join(FIXTURE, "solution"))); // no stage's files
      code.push(fs.readFileSync(path.join(dest, CODE), "utf8"));
    }
    expect(code[0]).toContain('text.split(" ")');
    expect(code[1]).toContain("text.split()");
    expect(code[1]).not.toContain("longest");
    expect(code[2]).toContain("longest");
    expect(code[2]).not.toContain("ignore");
    expect(code[3]).toBe(fs.readFileSync(path.join(FIXTURE, "solution", CODE), "utf8"));
  });

  it("starts an attempt with the starting code and stage 1 only", async () => {
    const dest = path.join(temp(), "repo");
    await buildStartingRepo(fixture, [], dest);
    const files = listFiles(dest);
    expect(files.filter((f) => /stage/.test(f))).toEqual(["tasks/stage-1.md", "tests/test_stage_1.py"]);
    const text = files.map((f) => `${f}\n${fs.readFileSync(path.join(dest, f), "utf8")}`).join("\n");
    for (const n of [2, 3]) {
      const s = loadStage(fixture, n);
      for (const hidden of [s.id, s.title, s.approach, ...s.tests.map((t) => t.split(" ")[1])]) expect(text).not.toContain(hidden);
    }
    expect(text).not.toContain(loadStage(fixture, 1).approach);
  });

  it("adds each stage's task text and files", () => {
    expect(stageFiles(fixture, 3).map((f) => f.path)).toEqual(["tasks/stage-3.md", "tests/test_stage_3.py"]);
    const dest = temp();
    addStageFiles(fixture, 2, dest);
    expect(listFiles(dest)).toEqual(["tasks/stage-1.md", "tasks/stage-2.md", "tests/test_stage_1.py", "tests/test_stage_2.py"]);
  });

  it("refuses a link among a stage's files", () => {
    const c = copy();
    fs.symlinkSync("/etc/hosts", path.join(c.dir, "stages/word-count/files/tests/hosts.py"));
    expect(() => stageFiles(c.load(), 1)).toThrow("not a regular file");
  });

  it("names the stage whose patch no longer applies", async () => {
    const c = copy();
    c.edit(`solution/${CODE}`, "skipped =", "left_out =");
    await expect(buildStageReference(c.load(), 0, path.join(temp(), "repo"))).rejects.toThrow("stage ignored-words could not be taken back in word-tools");
  });
});

describe("the structure checks of a staged challenge", () => {
  it("find nothing wrong with the example", () => {
    expect(stageProblems(fixture)).toEqual([]);
  });

  type Copy = ReturnType<typeof copy>;
  const patch = "stages/longest-word/patch.diff";
  const cases: [string, (c: Copy) => void, RegExp][] = [
    ["a folder that is not listed", (c) => c.edit("challenge.json", '"longest-word", ', ""), /stage folder "longest-word" is not in "stages"/],
    ["a listed stage with no folder", (c) => c.edit("challenge.json", '["word-count"', '["warm-up", "word-count"'), /no stages\/warm-up\/ folder/],
    ["a stage listed twice", (c) => c.edit("challenge.json", '["word-count"', '["word-count", "word-count"'), /lists a stage twice/],
    ["a bad stage id", (c) => c.edit("challenge.json", '["word-count"', '["../solution", "word-count"'), /"\.\.\/solution" is not a stage id/],
    ["no stage at all", (c) => { c.edit("challenge.json", '["word-count", "longest-word", "ignored-words"]', "[]"); fs.rmSync(path.join(c.dir, "stages"), { recursive: true }); }, /lists no stage/],
    ["no task text", (c) => fs.writeFileSync(path.join(c.dir, "stages/longest-word/task.md"), "\n"), /stage "longest-word" has no task\.md/],
    ["no patch", (c) => fs.rmSync(path.join(c.dir, patch)), /stage "longest-word" has no patch\.diff/],
    ["no files", (c) => fs.rmSync(path.join(c.dir, "stages/longest-word/files"), { recursive: true }), /stage "longest-word" has no files/],
    ["no approach", (c) => c.edit("stages/longest-word/stage.json", '"approach": "', '"approach": "TODO '), /stage "longest-word" has no approach/],
    ["no declared tests", (c) => fs.writeFileSync(path.join(c.dir, "stages/longest-word/stage.json"), '{"title":"x","approach":"y"}'), /stage "longest-word" declares no tests/],
    ["a test two stages declare", (c) => c.edit("stages/longest-word/stage.json", "tests.test_stage_2 test_longest_word", "tests.test_stage_1 test_spaces_around_the_text"), /stage "longest-word" declares "tests\.test_stage_1 test_spaces_around_the_text", which stage "word-count" declares too/],
    ["an unprotected stage file", (c) => c.edit("challenge.json", '"tasks/**", ', ""), /stage "word-count" adds "tasks\/stage-1\.md", which is not covered by "protected"/],
    ["a stage file already in the solution", (c) => fs.writeFileSync(path.join(c.dir, "solution/tests/test_stage_2.py"), ""), /stage "longest-word" adds "tests\/test_stage_2\.py", which is already in the solution/],
    ["a stage file another stage adds", (c) => fs.writeFileSync(path.join(c.dir, "stages/longest-word/files/tests/test_stage_1.py"), ""), /stage "longest-word" adds "tests\/test_stage_1\.py", which is already in stage "word-count"/],
    ["a patch that edits a protected file", (c) => fs.writeFileSync(path.join(c.dir, patch), fs.readFileSync(path.join(c.dir, patch), "utf8").replaceAll(CODE, "tests/test_base.py")), /patch of stage "longest-word" changes protected file "tests\/test_base\.py"/],
    ["a patch that adds a file", (c) => c.edit(patch, "--- a/words/text.py", "new file mode 100644\n--- /dev/null"), /patch of stage "longest-word": it adds words\/text\.py/],
    ["a bug pool", (c) => c.edit("challenge.json", '"stages":', '"bugs": ["x"],\n  "stages":'), /has no bug pool/],
  ];
  it.each(cases)("report %s", (_what, breakIt, message) => {
    const c = copy();
    breakIt(c);
    const raw = JSON.parse(fs.readFileSync(path.join(c.dir, "challenge.json"), "utf8"));
    expect(stageProblems(c.load(), raw).join("\n")).toMatch(message);
  });
});

// The real command on real runs. The copy is named after the event booking challenge and has
// its requirements, so it uses the packages setup already installed for that one.
describe.skipIf(!dockerReady)("npm run verify-challenges on a staged challenge (needs Docker)", () => {
  const verify = async (breakIt?: (c: ReturnType<typeof copy>) => void): Promise<{ code: number | null; out: string }> => {
    const c = copy("event-booking");
    fs.copyFileSync(path.join(ROOT, "challenges/event-booking/solution/requirements.txt"), path.join(c.dir, "solution/requirements.txt"));
    breakIt?.(c);
    return new Promise((resolve) => {
      const p = spawn("npx", ["tsx", "scripts/verify-challenges.ts", "--dir", c.root], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (out += d));
      p.on("close", (code) => resolve({ code, out }));
    });
  };

  it("passes the example", async () => {
    const r = await verify();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("3 stages");
    expect(r.out).toContain("the finished code passes all 8 tests");
  }, 120_000);

  const STAGE_2 = "stages/longest-word/files/tests/test_stage_2.py";
  const STAGE_3 = "stages/ignored-words/files/tests/test_stage_3.py";
  const cases: [string, (c: ReturnType<typeof copy>) => void, string[]][] = [
    ["a stage the code before it already passes", (c) => {
      c.edit(STAGE_3, '"the cat and the dog", ignore=["the", "and"])["words"] == 2', '"cat dog")["words"] == 2');
      c.edit(STAGE_3, '"The cat", ignore=["the"])["words"] == 1', '"cat")["words"] == 1');
    }, ['stage "ignored-words" is already passed by the reference for stage "longest-word"']],
    ["a later stage that breaks an earlier one", (c) => {
      // In the solution and in the line its patch takes back, so the patch still applies.
      for (const f of [`solution/${CODE}`, "stages/ignored-words/patch.diff"]) c.edit(f, "in text.split() if", 'in text.split(" ") if');
    }, [
      'the reference for stage "ignored-words" fails tests of stage "word-count"', "test_several_spaces_between_words",
    ]],
    ["a reference that fails its own stage", (c) => c.edit(STAGE_2, '["longest"] == "green"', '["longest"] == "tea"'), [
      'the reference for stage "longest-word" fails tests of stage "longest-word"',
    ]],
    ["new tests the code before cannot load", (c) => c.edit(STAGE_3, "from words.text import summary", "from words.text import summary, ignored"), [
      'the reference for stage "longest-word" and the tests of stage "ignored-words"', "would get a run that cannot be scored",
    ]],
    ["a test that is not declared", (c) => c.edit("stages/longest-word/stage.json", ', "tests.test_stage_2 test_first_of_equal_words"', ""), [
      'stage "longest-word" has tests it does not declare: "tests.test_stage_2 test_first_of_equal_words"',
    ]],
    ["a declared test that does not exist", (c) => c.edit("stages/longest-word/stage.json", "test_first_of_equal_words", "test_missing"), [
      'stage "longest-word" declares tests that did not run: "tests.test_stage_2 test_missing"',
    ]],
    ["a base test that fails", (c) => c.edit("solution/tests/test_base.py", '["words"] == 0', '["words"] == 1'), ["the starting code fails base tests"]],
    ["a test file that is not protected", (c) => {
      fs.writeFileSync(path.join(c.dir, "solution/words/test_extra.py"), "def test_extra():\n    pass\n");
      c.edit("solution/pytest.ini", "testpaths = tests", "testpaths = tests words");
    }, ['test file "words/test_extra.py" is not covered by "protected"']],
    ["a patch that no longer applies", (c) => c.edit(`solution/${CODE}`, "skipped =", "left_out ="), ["1 problem", "stage ignored-words could not be taken back"]],
    ["code that fails the type check", (c) => fs.writeFileSync(path.join(c.dir, "solution/words/broken.py"), "def (:\n"), ["fails the type check"]],
  ];
  it.concurrent.each(cases)("fails on %s", async (_what, breakIt, messages) => {
    const r = await verify(breakIt);
    expect(r.code, r.out).toBe(1);
    for (const m of messages) expect(r.out).toContain(m);
  }, 180_000);
});
