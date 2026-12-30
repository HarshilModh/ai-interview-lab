# Authoring a staged challenge

A staged challenge is a feature built in stages. The candidate starts with working code and stage 1's task and tests. When everything so far passes, the next stage's task and tests appear. This page describes the files, how to write them, and what the verifier checks. For everything a staged challenge shares with a bug-fix one (the runtime, dependency files, test report and protected files), see [authoring-bugs.md](authoring-bugs.md#writing-a-new-challenge).

## Layout

```
challenges/<challenge>/
  challenge.json          "mode": "staged", "stages": the stage ids in the order they are played,
                          and the same fields as any challenge ("bugs" and "bugCount" are not used)
  README.md               the introduction, shown above the stages
  solution/               the finished code after the last stage, and the base tests
  stages/<stageId>/
    stage.json            title, tests, approach
    task.md               the task text
    files/                what the stage adds to the repository, at the same paths:
      tests/test_stage_1.py
    patch.diff            takes the code back to the stage before this one
```

Every folder under `stages/` must be listed in `challenge.json`'s `stages`, and every listed id must have a folder. Stage ids are lower-case letters, digits and dashes.

**The patches point backwards.** `solution/` is the code after the last stage. Applying the last stage's patch gives the code after the stage before it, and so on; applying all of them, last one first, gives the code an attempt starts with. So there is one copy of the code, and any stage can be rebuilt from it.

**Task texts use simple formatting.** The task panel shows `# ` headings, `- ` lists, paragraphs, `code` and **bold**. It has no code blocks or smaller headings, so write a maze or a table as list rows in `code`.

**Stage tests are never in `solution/`.** A stage's task text and tests exist only in its own folder, so a starting repository cannot contain a later stage by mistake. The base tests in `solution/` must pass at every stage, from the starting code to the finished code.

## `stage.json`

```json
{
  "title": "Longest word",
  "approach": "Keep the longest word seen while walking the words; a strict comparison keeps the first of equal ones.",
  "tests": ["tests.test_stage_2 test_longest_word", "tests.test_stage_2 test_first_of_equal_words"]
}
```

| Field | Shown to the candidate | Rules |
|---|---|---|
| `title` | When the stage unlocks | A few words. |
| `approach` | In the report, after the end | How the stage is meant to be solved, in one or two sentences. |
| `tests` | The tests themselves, when the stage unlocks | The full name of every test in the stage's `files/`, no more and no fewer. The stage is passed when all of them pass. Names are written as the report gives them (see [Test report](authoring-bugs.md#test-report)). |

## `task.md`

It is shown in the task panel and placed in the repository as `tasks/stage-<n>.md`.

- State every rule the tests check, with an example. A candidate should never have to read a test to learn a rule.
- Say nothing about later stages. The same goes for comments, names and error messages in the starting code.
- Later stages may add rules but must not change earlier ones: the tests of earlier stages keep running.

## Tests

- **Use only names that exist from the start.** The candidate's first run of a new stage uses the code of the stage before it. If the new test file imports something that is not there yet, the suite does not load and the run cannot be scored. Call an existing function with a new argument or new input instead.
- **Accept every correct answer.** When several answers are right, check the properties of the answer, not one exact value.
- **Give each test a time limit.** An unfinished solution may loop for ever, and a run stopped at the overall limit (120 seconds) has no results at all. For pytest, the Maze Solver's `pytest.ini` sets `timeout` for one test and `session_timeout` for all of them together.

## `patch.diff`

A `git diff` with the same rules as a bug's patch: it only modifies existing text files, uses the `a/` and `b/` prefixes, and touches no protected file. If a stage needs a new module, put it in the starting code with the little that is needed there, or keep the code in a module that exists.

## Writing one

1. Write the finished `solution/` with its base tests, and each stage's `stage.json`, `task.md` and `files/`.
2. Make a draft of the solution as a small git repository:

   ```bash
   mkdir -p .bug-drafts && cp -R challenges/<challenge>/solution .bug-drafts/<challenge>-stages
   ```

   ```bash
   cd .bug-drafts/<challenge>-stages && git init -q && git add -A && git commit -qm solution
   ```

3. Take the **last** stage back: edit the draft until it is the code a candidate would have before that stage. Save the change as the stage's patch, then commit it:

   ```bash
   git diff > ../../challenges/<challenge>/stages/<last stage>/patch.diff
   ```

   ```bash
   git commit -qam "before <last stage>"
   ```

4. Do the same for the stage before it, and so on down to stage 1. What is left in the draft is the starting code.
5. Run `npm run setup` once for a new challenge, so its packages are installed, then check it:

   ```bash
   npm run verify-challenges -- --challenge <challenge>
   ```

`.bug-drafts/` is ignored by git; delete the draft when you are done. After a change to `solution/`, check again: a patch that no longer applies is reported by name and has to be written again.

There is a small working example in `server/test/fixtures/staged/word-tools`.

## What the verifier checks

Tests run in the sandbox image with no network. A problem is reported with the stage's name.

1. **Structure:** a `summary` of at most 100 characters and a `README.md`; `stages` matches the `stages/` folders; every stage has a title, an approach, tests, a task text, at least one file and a patch in the right format; no test is declared twice; every file a stage adds is protected and is not already in the solution or in another stage; no patch changes a protected file.
2. **Each stage's reference** passes the base tests and the tests of that stage and every stage before it, and the type check when `typecheckCmd` is set.
3. **The code before each stage** gives a run that can be scored with that stage's tests added, and fails at least one of them. Otherwise the stage would be passed without any work.
4. **Declared tests** are exactly the tests found in each stage's files, and every test file is protected.
