# Tasks

## 1. Staged challenge format

- [x] 1.1 Load staged challenges: `mode: "staged"`, stage definitions, and building the starting repository and each stage's reference from the solution (design decision 1). Keep them out of the listing for now. Verify with unit tests on a small fixture challenge, and that the five existing challenges load the same.
- [x] 1.2 Teach `scripts/verify-challenges.ts` the staged checks. Verify with a healthy fixture and one broken fixture for each failure named in the `challenge-catalog` spec.
- [x] 1.3 Document the stage format in a new `docs/authoring-stages.md`. Verify by following it to write the fixture.

## 2. Maze Solver

- [x] 2.1 Write the finished solution with its base tests, sample mazes, pinned and hashed requirements, and the per-test time limit. Verify with `npm run setup`, the base tests in the sandbox, and an endless loop that fails one test only.
- [x] 2.2 Write stages 1 to 3: task text, tests, approach and patch. Verify with `npm run verify-challenges -- --challenge maze-solver`.
- [x] 2.3 Write stages 4 and 5 the same way. Verify with the same command, and check the solver against a brute-force search on a few hundred small random mazes per stage.
- [x] 2.4 Read each task text against its tests: every rule tested is stated, no later stage is hinted at, here or in the starting code. Verify by solving each stage from its text alone, using only what is unlocked.

## 3. The round

- [x] 3.1 Start a staged attempt: stage 1's files in the baseline and workspace, the `stages` record, the stage count in the start event. Verify with API tests, including template and challenge modes that do not fit.
- [x] 3.2 Score a run by stage, with regressions. Verify with unit tests for each scenario in the `test-runner` spec.
- [x] 3.3 Unlock on a passing run in the order of design decision 3, with safe writes, and log `stage-unlock`. Verify with integration tests: stage 1 unlocks stage 2, a broken earlier stage blocks, no unlock from an errored, final or late run, a linked test folder writes nothing outside, and a restart after each step.
- [x] 3.4 Return stages in the attempt view and the run result. Verify with a test that searches every response, the log, the workspace and the assistant's tool results for text of locked stages.

## 4. Report, explain step, replay and assistant

- [x] 4.1 Score staged rounds with rules version 4. Verify with scorecard tests for each scenario, and that all stored bug-fix attempts regenerate the same except for the version.
- [x] 4.2 List stages in the report (JSON and Markdown) and ask about passed stages in the explain step. Verify with API tests, including that stages not reached show a number only.
- [x] 4.3 Add the unlock step to the replay, hide stage files before their unlock, link stages to the run that passed them, and word the narrative input for stages. Verify with replay and narrative tests.
- [x] 4.4 Add the staged assistant instructions. Verify with prompt tests that bug-fix texts and versions are unchanged, and that a scripted turn in a staged round records the staged version.

## 5. Interface and docs

- [x] 5.1 List staged challenges and make the "Staged build" round available; show stages in the picker card, on top of the uncommitted styling work. Verify with API and web tests, and in the browser in both themes with and without a provider.
- [x] 5.2 Show stages in the task panel, top bar and rubric, and announce an unlock. Verify with web tests and in the browser: unsaved edits survive an unlock, and keyboard and screen reader names are right.
- [x] 5.3 Show stages in the explain step, report and replay. Verify with web tests and in the browser, including a report saved before this change.
- [x] 5.4 Update `PLAN.md` (sections 3, 8, 11 and 14), `PRODUCT.md`, `README.md`, `docs/templates.md` and `site/index.html`. Verify each claim against the code.

## 6. Whole attempt

- [x] 6.1 In the browser, play a Maze Solver attempt in free practice: pass stage 1 and see stage 2 unlock (`PLAN.md` section 14), pass at least three stages, use the terminal, finish, explain, and read the report and replay.
- [x] 6.2 Run a staged round to its deadline with a shortened limit. Verify it finishes by itself, a late pass unlocks nothing, and the report says time ran out.
- [x] 6.3 Run the sandbox, integrity, content and grading checks of `PLAN.md` section 14 on a staged attempt, with `stages/` added to the folders the terminal cannot reach. Verify an edited, deleted or added test changes neither the score nor what is unlocked.
- [x] 6.4 Run `npm test` with Docker running, both type checks, `npm run verify-challenges` and `openspec validate staged-maze-solver --strict`. Verify all pass.

## Workflow follow-up

- The user checks the assistant in a "Staged build" round with their own key: asking for the stage's code gives a hint, and asking about the next stage reveals nothing.
- Open a pull request after the `django-event-booking` one is merged, then archive the finished changes in order and sync their specs.
- Next in milestone 8: the Spring Boot repo.
