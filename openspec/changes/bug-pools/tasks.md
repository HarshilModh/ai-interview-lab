# Tasks

## 1. Pool rules

- [x] 1.1 Run `npm install` in the worktree so it stops resolving packages from the main checkout, and confirm `npm test -w server` and `npm run typecheck -w server` pass before any change.
- [x] 1.2 Add `server/src/pool.ts` with `hunkRanges`, `conflicts` (overlapping or touching hunk ranges in the same file, a shared declared test, or `conflictsWith` on either side), the `mulberry32` generator, a Fisher–Yates shuffle, `draw` (shuffle then backtracking, drawn order kept), `canBeDrawn` and `countDraws`; verify with unit tests in `server/test/pool.test.ts` for each conflict rule, symmetry of declared conflicts, the same seed giving the same draw, different seeds giving different draws, no draw ever containing a conflicting pair over 1,000 seeds, a dead-end order that greedy would fail on, and an error when no valid draw exists.
- [x] 1.3 Extend `Challenge` and `loadChallenge` with `bugCount` (default: the whole pool) and `conflictsWith` on `Bug`, add `poolSize` to `toPublic`, and set `"bugCount": 6` in `challenges/movie-watchlist/challenge.json`; verify with `challenges.test.ts` (public fields now include `poolSize`, the six current bugs load, a challenge without `bugCount` draws its whole pool).

## 2. Patch format and authoring

- [x] 2.1 Add a patch-format check to `pool.ts` (modifications only: no new, deleted or renamed files, no mode changes, no binary hunks, `a/` and `b/` prefixes); verify with unit tests on small hand-written diffs for each rejected case and on the six existing patches, which pass.
- [x] 2.2 Write `scripts/make-bug.mjs` with `start` (copy `solution/` without `node_modules` to `.bug-drafts/<challenge>/<bugId>/` as a one-commit git repository) and `save` (write `bugs/<bugId>/patch.diff` from `git diff`, refuse added, deleted or protected files, write a `bug.json` skeleton if none), add `make-bug` to the root `package.json` and `.bug-drafts/` to `.gitignore`; verify by regenerating `page-off-by-one` through the script and checking the patch applies to the solution and reproduces the draft.
- [x] 2.3 Write `docs/authoring-bugs.md` (folder layout, every `bug.json` field, the patch rules, how conflicts are decided, the authoring commands, ticket-writing rules, and how to read the verifier's output); verify the documented commands run as written.

## 3. Drawing bugs when an attempt starts

- [x] 3.1 In `startAttempt`, draw `bugCount` bugs with a seed from `crypto.randomInt(0, 2 ** 32)`, store `seed` on `AttemptRecord` and keep both the seed and the bug ids out of the session log; add `Deps.bugDraw` (a fixed seed, or an explicit list checked against the pool and conflicts); verify with API tests that an attempt gets six non-conflicting bugs from the pool, that its record holds the seed and its start event holds neither seed nor bug ids, that drawing again with that seed gives the same bugs, that two fixed seeds with different draws give different ticket lists, and that an explicit conflicting list is refused.
- [x] 3.2 Pin the original six bugs through `Deps.bugDraw` in the integration tests that depend on specific bugs (`integrity`, `terminal`, `api`, `finish`, `challenges`); verify the full server suite passes.
- [x] 3.3 Check that no response during an attempt carries the seed or a bug ID; verify by extending the existing hidden-words test in `api.integration.test.ts` and `integrity.integration.test.ts` with the seed and every pool bug ID.
- [x] 3.4 Confirm an attempt record without `seed` (made before pools) still opens, scores, finishes and reports; verify with an API test over a stored record shaped like today's.
- [x] 3.5 Show "6 bugs, drawn from N" in `ChallengePicker` and add `poolSize` to `web/src/api.ts`; verify with `npm test -w web` and a browser check of the picker.

## 4. The pool verifier

- [x] 4.1 Port `scripts/verify-challenges.mjs` to `scripts/verify-challenges.ts` run by `tsx`, importing `server/src/pool.ts`, with a concurrent run queue (`--jobs`, default 4), `--challenge <id>` and `--seed N`; keep the structure, solution, declared-test, single-bug, protected-file and protected-patch checks; verify it passes on today's six bugs.
- [x] 4.2 Add the structure checks (pool list matches the `bugs/` folders, every `conflictsWith` names a pool bug, every patch follows the format, `bugCount` no larger than the pool); verify each failure message by temporarily breaking a copy of the challenge in a temp folder (an unlisted folder, an unknown conflict name, an added file in a patch).
- [x] 4.3 Add the pair stage (every non-conflicting pair fails exactly the union, failures name both bugs and the differing tests and suggest `conflictsWith`), the reachability stage (every bug can be drawn; print per-bug frequency over 1,000 seeds and the number of distinct draws), and the draw stage (20 draws from the base seed, each failing exactly the union, and each with one bug left out failing exactly the union minus that bug's tests); verify a deliberately interfering pair in a temp copy is reported, and that two runs check the same draws.
- [x] 4.4 Point `npm run verify-challenges` at the new script, remove the `.mjs` version and the "all bugs together" check, and record the run time with 4 jobs; verify the command passes on the six-bug pool.

## 5. Growing the movie-watchlist pool

- [x] 5.1 Make the small solution reshapes the new bugs need (for example, separate statements for filtering, sorting and limiting in `RecommendationService.recommend`) and regenerate any of the six existing patches whose context moved; verify the solution still passes all 34 tests and `npm run verify-challenges` passes.
- [x] 5.2 Author the first batch of about 7 bugs from the design's candidate table with `make-bug` (lists, list items and IDs: name not trimmed, items out of order, non-numeric id accepted, movie blocked across lists, removing a missing movie succeeds, watched not saved, watched not validated), each with a ticket that names no file, a category, a fix explanation and its full test names; verify each with `npm run verify-challenges -- --challenge movie-watchlist` and declare the conflicts the pair stage reports where the bugs truly hide each other.
- [x] 5.3 Author the second batch of about 6 bugs (movies and recommendations: total is page length, genre ignored in total, page 0 accepted, worst-rated first, one extra recommendation, empty list crashes recommendations; or replacements from the table) the same way, bringing the pool to 18–20; verify the verifier passes with every bug reachable and print the number of distinct draws.
- [x] 5.4 Read every ticket against the rule that it describes only what a user sees and names no file, function or line, and check categories are among `PLAN.md` section 8's kinds; verify by listing all tickets in the review summary.

## 6. Integration and documentation

- [x] 6.1 Update `PLAN.md` section 8 (bug pools: automatic conflicts and `conflictsWith`; verifier checks: pairs, reachability, draws and reverts) and `README.md` if it mentions six fixed bugs; verify by reading the changed sections.
- [x] 6.2 Run the `PLAN.md` section 14 content checks that apply: `npm run verify-challenges` passes all checks; two attempts started from the browser give different tickets; fixing one ticket's bug by hand in the browser moves the score to 1/6; verify with the dev server and a screenshot of each.
- [x] 6.3 Run `npm test`, `npm run typecheck -w server` and `openspec validate bug-pools --strict`; verify all pass.

## Workflow follow-up

- Stop for the user's review after each task group.
- Commit only when the user asks, on `feat/bug-pools`, never including `.env` or anything under `.bug-drafts/`.
- Archive the change with `/opsx:archive` after review.
