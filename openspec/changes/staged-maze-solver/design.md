# Design

## Context

Motivation is in `proposal.md`. Today everything is built around bugs: `Challenge.mode` is only `bugfix`, `listChallenges()` hides a challenge with an empty pool, `startAttempt` always draws bugs, `computeScore` counts target tests, the baseline is written once, and the report, explain step, rubric and replay links are lists of bugs.

Two things already fit. `fixProgress` and `fixedBugIds` treat a bug as "an id with test names, fixed when all of them pass", which is also what a stage is. And scored runs take every protected file from the baseline, so whatever tests are in the baseline are the tests that run.

## Goals / Non-Goals

**Goals:** one engine for later staged challenges in any runtime; bug-fix behaviour and prompts stay as they are; the unlock survives a crash at any point.

**Non-Goals:** a general "round type" plugin layer; seeded variation of stages; more than one stage folder layout.

## Decisions

### 1. Layout: a finished solution and one folder per stage
```
challenges/maze-solver/
  challenge.json            mode: "staged", stages: ["wrong-path", "shortest-path", ...]
  README.md                 intro, shown above the stages
  solution/                 finished code and the base tests, no stage tests
  stages/<id>/stage.json    title, tests (full names), approach (shown after the end)
  stages/<id>/task.md
  stages/<id>/files/        what the stage adds, at the same paths: tests/test_stage_<n>.py
  stages/<id>/patch.diff    takes this stage's reference back to the one before it
```
The patch points backwards, like a bug's patch, so the starting repository is the solution with the stage patches applied last to first, using the code `buildStartingRepo` already has. A `files/` folder rather than one named test file keeps the layout the same for a runtime whose tests live elsewhere. Stage tests are not in `solution/`, so they cannot leak into a starting repository by mistake. Alternative, a full copy of the code per stage: easier to read, but five copies drift apart.

### 2. What unlocks a stage
A scored run requested by the candidate in which **no test fails and every declared test of every unlocked stage passed**, while the attempt is active and before its deadline. This is slightly stricter than `PLAN.md` ("the current stage's tests pass"): building on a broken earlier stage would hide the damage until the end. `PLAN.md` is updated to match. A declared test missing from the results counts as not passed.

### 3. The record is the source of truth
`AttemptRecord` gains `stages?: { ids, tests, unlocked, passed }`, copied from the challenge at start like `bugTests`; `bugIds` is empty and `seed` is kept (the fallible draw uses it). On a passing run, inside the run lock and before the result is sent:

1. add the stage's files to the baseline (written beside it, then renamed; read-only);
2. update `unlocked` in the record;
3. add the files to the workspace;
4. log `test-run`, then `stage-unlock`, then send the result with the new stage's number and title.

A crash after step 1 leaves an extra file in the baseline that is not yet unlocked, so the first `requireAttempt` for an active attempt after a server start makes the baseline's stage files match `unlocked` before anything else reads it. If the last unlocked stage has no `stage-unlock` entry, the server stopped after step 2, and steps 3 and 4 are done then. A round whose time runs out goes through `requireAttempt` too. If step 1 or 2 fails while the server runs, the run keeps its score, the candidate is told to run again, and the next request cleans up.

This needs one run at a time, so a run counts as in progress before the server waits for Docker.

### 4. Writing into the workspace safely
The candidate controls the workspace, so a folder on the path may be a link to anywhere on the host. The write walks the path with `lstat`, removes any link or non-folder in the way, creates real folders, and writes to a new file that is renamed into place. If it still fails, the error is logged and the round goes on: the run uses the baseline's copy, and the panel shows the text.

Task text goes in the workspace as `tasks/stage-<n>.md` so the assistant can read it. `tasks/**` and `tests/**` are protected.

### 5. Score and regressions
`score = { passed: unlocked stages whose tests all pass, total: number of stages, regressions }`, the same shape as today. A regression is any failing test that is not in the current stage. Stages are counted separately, not "up to the first failure", so breaking stage 1 costs one stage rather than all of them.

### 6. Grading: the same rules over a neutral list
`ChallengeFacts` gains `stages` (id, number, title, task, approach, tests, files, patch lines) for the unlocked stages only, so nothing about a locked stage can reach a report. `unitsOf` (`grading/outcome.ts`) gives the rules one list to count, bugs or stages, so the thresholds are shared and only wording and these points differ:

| Area | Staged round |
|---|---|
| Reproduce, discipline, time, prompts, checking | Same thresholds |
| Task breakdown | Not scored: one stage per run is all the round allows, so everyone would get 4 |
| Code quality | Reference lines are the patches of the passed stages. "Unrelated" means an existing file that no unlocked stage's patch touches. New files are fine, and test files the candidate added are not counted as protected files changed |
| Band | Same rule over stages passed |

`RULES_VERSION` becomes 4, as version 3 was raised for fallible rounds: bug-fix rounds score exactly as in 3. The stored attempts are regenerated before and after to prove it. The report gains `stages`, absent on older reports, and `tickets` is empty. The measurements keep their stored names (`fixedBugs`, `bugCount`) with `round: "staged"` beside them, because renaming them would change every bug-fix report. Explanations and links name stages `S1`, `S2` and so on, as they name tickets `T1`.

### 7. Assistant
A staged variant of the intro and guide text with its own versions (`full-repo/staged-1`, `current-file/staged-1`), chosen from the attempt's kind. The shared rules and the bug-fix texts stay byte for byte. The proposes style gets the same intro change, so a template that allows it works later. The style stays `guide`, as the shipped template says.

### 8. Replay
The `stage-unlock` event lists its files. Reading a file at step N treats a baseline file as absent when an unlock after N added it, and at the unlock the file has its baseline content, whatever the candidate had at that path. The timeline gets a `stage` step ("Unlocked stage 2: ..."), and the narrative input describes runs as "2 of 5 stages passing".

### 9. The Maze Solver
A small package using only the standard library: `cells.py`, `grid.py`, `parser.py`, `moves.py`, `solver.py`, `render.py`, `cli.py`, `errors.py`, sample mazes, and about a dozen base tests that pass from the start. `python -m maze mazes/small.txt` draws the path. Smaller than a bug-fix repo on purpose: 45 minutes go to building, not reading.

| Stage | Rule | What it forces |
|---|---|---|
| 1 | The returned path must be connected, from `S` to `X`. Backtracking leaves dead-end cells in it | Reading the code, a one-line kind of fix |
| 2 | Shortest path; mazes may have open areas and loops; none returns `None` | Breadth-first search with a visited set |
| 3 | `^ v < >` can be left only in the direction of the arrow | Moves depend on the cell |
| 4 | Keys `a`-`h` open doors `A`-`H`; keys are kept | State is the cell plus keys held |
| 5 | `solve(grid, bombs=n)`: each step into a wall uses one bomb, and the wall closes again behind you | State also holds bombs left |

The wall closing again keeps the state small and makes re-entry unambiguous. Doors stop at `H`, so `S` and `X` never clash with them. Tests check that a path is valid and has the right length, never the exact cells. Stage tests use only names that exist from the start, so an unfinished solver fails tests instead of stopping the suite from loading. Passing `bombs` before stage 5 therefore fails with an ordinary error in the test.

### 10. A time limit per test
The starting solver would search open areas for ever, and a whole-run timeout gives no results at all. `pytest-timeout` in signal mode, 3 seconds per test, set in the protected `pytest.ini`, turns that into one failed test. A solver that hangs on many mazes could still add up to the 120-second limit of a run, so the whole session stops after 90 seconds and reports what it has; tests that did not run count as not passed. It is pinned and hashed like the rest.

### 11. Verifier
`verify-challenges` branches on mode. For staged it makes six runs: the starting repository and each stage's reference, each with the tests of the stage after it, checked against the requirement in `challenge-catalog`. Reports are read by the server's parser, as now.

## Risks / Trade-offs

- Stages are the same every time, so a second attempt is easier → the report does not reveal stages never reached; more staged challenges come later.
- Code under test runs in the same process as pytest and could fake its results, now also to unlock a stage → the same limit as every challenge today; it only fools the candidate.
- The staged template needs a provider key → free practice fits every challenge and does not.
- The time marks (2 stages by minute 15, 4 by minute 30) may be too strict, since later stages are harder → kept equal to bug-fix rounds for now. Changing them later means a new rules version.
- The web files to change hold uncommitted styling work → group 5 builds on top of it, and nothing there is committed without asking.

## Migration Plan

Merge after `django-event-booking`, then `npm run setup` for the new packages. Older attempts have no `stages` and follow the bug-fix path. Rolling back means reverting; staged attempts made meanwhile can no longer be opened, and others are unaffected.
