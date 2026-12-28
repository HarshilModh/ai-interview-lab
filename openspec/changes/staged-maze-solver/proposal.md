# Proposal

## Why

Every round today is a bug-fix round. Many AI-assisted interviews instead ask the candidate to build a feature in stages, where the next stage appears only when the current one passes, and the shipped "Staged build" template cannot be started because no staged challenge exists. This is the next piece of milestone 8, "More content" (`PLAN.md` sections 3, 8 and 11).

## What Changes

- **Staged rounds.** A challenge can be made of ordered stages, each with its own task text and tests. An attempt starts with stage 1. When a test run passes everything unlocked so far, the next stage's text and tests appear in the workspace. Later stages stay hidden until then.
- **Maze Solver**, a new Python challenge in five stages: fix a wrong path, find the shortest path, one-way cells, keys and doors, bombs. The stages are the same in every attempt.
- **Scoring by stage.** The score is stages passed out of five. The existing report areas apply, except "Task breakdown", which is not scored because the round itself sets the order. Bug-fix rounds are scored as before.
- The report, explain step, replay, narrative and rubric speak of stages in a staged round. A stage the candidate never reached stays unrevealed in the report, so it can still be practised.
- In a staged round the guiding assistant is told the candidate is building a feature. It still gives hints and never writes the code.
- The "Staged build" template (45 minutes, 20 messages) becomes available. It needs an assistant key; free practice runs the Maze Solver without one.
- `npm run verify-challenges` checks staged challenges.

**Setup:** run `npm run setup` once, to install the new challenge's packages. The sandbox image does not change.

Out of scope: the Spring Boot repo; the Kitchen Orders and Inventory Packer staged challenges; stages that differ between attempts; time limits per stage; going back to an earlier stage's code; grading the written explanations; import mode; the hosted phase.

## Capabilities

### New Capabilities

- `staged-rounds`: how a round built from stages starts, unlocks, hides what is still locked, asks for explanations and is replayed.

### Modified Capabilities

- `challenge-catalog`: the listing covers staged challenges; adds the Maze Solver and the checks a staged challenge must pass.
- `attempt-workspace`: the baseline gains a stage's files when that stage unlocks.
- `test-runner`: the score of a staged round, and a limit per test so one endless search does not hide the other results.
- `scorecard`: how each area, the band and the report's list work in a staged round.
- `session-log`: a new event when a stage unlocks.
- `practice-ide`: the task panel, score and picker show stages.
- `assistant`: its instructions in a staged round, and locked stages are out of its reach.

## Impact

- `server/src/`: challenge loading, attempts, runner, score, finish, grading (rules version 4), replay, narrative input, assistant prompt.
- `web/src/`: picker, task panel, top bar, rubric, explain step, report, replay. Some of these files hold uncommitted styling work that must be kept.
- `scripts/verify-challenges.ts`, a new folder `challenges/maze-solver/`, and `PLAN.md`, `PRODUCT.md`, `README.md`, `docs/`, `site/index.html`.
- New dependencies: pytest and a pytest time-limit plugin, inside the challenge only.
- Builds on `django-event-booking` (Python support), which is not merged yet.
