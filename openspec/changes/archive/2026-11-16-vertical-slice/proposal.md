# Proposal

## Why

Milestone 0 confirmed the plan can proceed, but there is still no running product. The riskiest untested parts are the sandbox (one container per attempt, no network, offline dependencies) and the loop a candidate lives in: edit a file, run the tests, watch the score move. Building one challenge end to end proves that loop before any time is spent on a second challenge, the assistant, or grading.

## What Changes

- Scaffold the monorepo: `web/` (Vite, React, TypeScript, Monaco), `server/` (Express, TypeScript, bound to 127.0.0.1), `sandbox/` (image definition), started together by one dev command.
- Add the sandbox: an image with Node 22, a one-time setup command that builds it and prefetches the challenge's dependencies, and one isolated container per attempt (no network, CPU, memory and process limits, non-root, only the attempt's workspace mounted).
- Add the first challenge, an Express and TypeScript movie watchlist service: a correct `solution/` with a green test suite, and six bugs stored as patches with their tickets and the tests they break.
- Add attempts: starting one creates a workspace with the six bugs applied and starts its container; ending one removes the container and keeps the files.
- Add the file API with a path guard: tree, read, write, create.
- Add the test runner: runs the challenge's test command in the container, streams the output, parses the results and computes the score (target tests now passing, out of six) plus regressions.
- Add the browser IDE: challenge picker, top bar (challenge name, live score, sandbox status, Run Tests, End attempt), file tree, Monaco tabs with save, a Tests panel, and the task with its tickets.
- Add `verify-challenges`, which checks that the solution passes and that each bug breaks exactly the tests it declares.
- Initialise the git repository with a `.gitignore` covering `attempts/` and dependency folders.

Out of scope (later milestones in `PLAN.md` section 11):

- The interactive terminal, the session event log, snapshots, and restoring protected test files (milestone 2). Until then a candidate can edit a test to change the score.
- Finish, the explain step, the scorecard and the report (milestone 3).
- The AI assistant in any form (milestone 4).
- Sampling from a larger bug pool (milestone 5): this change always applies the same six bugs.
- Round templates, the countdown timer and fallible mode (milestone 6).
- Java and Python in the sandbox image, and the Django, Spring Boot and staged challenges (milestone 8).
- Import mode, the hosted phase, accounts.

Implements `PLAN.md` section 11 milestone 1, using sections 4 (architecture), 5 (sandbox), 8 (challenge content), 10 (UI) and the matching checks in section 14.

## Capabilities

### New Capabilities

- `sandbox`: isolated per-attempt execution environment, its limits, lifecycle and availability reporting.
- `challenge-catalog`: how a challenge is defined (solution, bugs as patches, tickets, target tests) and how its integrity is verified.
- `attempt-workspace`: starting and ending attempts, and reading and writing files in an attempt's workspace safely.
- `test-runner`: running a challenge's tests in the sandbox, streaming output, parsing results and scoring.
- `practice-ide`: the browser interface for picking a challenge, editing files, running tests and seeing the score.

### Modified Capabilities

None. No specs exist yet.

## Impact

- New top-level folders: `web/`, `server/`, `sandbox/`, `scripts/`, `challenges/movie-watchlist/`, and a gitignored `attempts/`.
- New root `package.json` with npm workspaces and `dev`, `setup`, `test` and `verify-challenges` scripts.
- New dependencies: React, Vite, `@monaco-editor/react`, Express, `tsx`, Vitest, `concurrently`; inside the challenge: Express, `better-sqlite3`, Jest, `ts-jest`, supertest.
- Requires a running Docker engine on the developer's machine (on this Mac it is provided by OrbStack, which was not running when this proposal was written). Setup downloads the base image and npm packages once, roughly 1 GB.
- Creates a local git repository; nothing is pushed.
