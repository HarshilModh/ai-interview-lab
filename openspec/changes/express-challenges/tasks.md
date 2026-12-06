# Tasks

## 1. Catalog support: archive, summary, type check

- [x] 1.1 Archive `bug-pools` with `openspec archive bug-pools` so its requirements land in `openspec/specs/`; verify `openspec validate --all --strict` passes (apart from the length warning on the inherited "Challenge verification" requirement, left as is) and `openspec/specs/challenge-catalog/spec.md` now has the pool wording.
- [x] 1.2 Read the optional `summary` (at most 100 characters) and `typecheckCmd` in `server/src/challenges.ts`, add `summary` to `PublicChallenge`, and give the movie watchlist a summary and `"typecheckCmd": "node_modules/.bin/tsc --noEmit -p ."`; verify with `challenges.test.ts` (public keys include `summary`; `typecheckCmd` stays server-side) and `npm run typecheck -w server`.
- [x] 1.3 Make `challenges.test.ts` check the content rules for every challenge from `listChallenges()`: tickets name no file, one test per bug, protected globs cover tests, the Jest config and the package files, a 60-minute limit, a summary present; verify the suite passes with only the movie watchlist installed.
- [x] 1.4 Add the verifier's structure check for `summary`, and a type-check stage (solution, then each bug alone, through the run queue) when `typecheckCmd` is set; let `--challenge` verify a challenge whose pool is still empty; verify `npm run verify-challenges -- --challenge movie-watchlist` passes with the new stage, and that a deliberately broken type in a scratch copy of a patch is reported by bug name.
- [x] 1.5 Show the summary under the title in `ChallengePicker` and add `summary` to `web/src/api.ts`; verify with `npm test -w web`.
- [x] 1.6 Document `summary`, `typecheckCmd`, the `X-User-Id` convention, the injected clock and the outbox pattern in `docs/authoring-bugs.md`; verify by reading the section against design decisions 2, 3, 5 and 7.

## 2. Issue tracker

- [x] 2.1 Write `challenges/issue-tracker/solution` (copy the toolchain files, then routes → services → repositories → models, seed users and projects, `X-User-Id` handling, README with layout and API) and its tests (about 30–40, in several files, every planned bug's behaviour covered by exactly one test); verify the tests pass in the sandbox and with `npm run verify-challenges -- --challenge issue-tracker` on the empty pool, including the type check.
- [x] 2.2 Author the first five planned bugs with `npm run make-bug`, each with a symptom-only ticket and category; verify with `npm run verify-challenges -- --challenge issue-tracker`.
- [x] 2.3 Author the remaining five (replacing any that cannot meet the rules with another of the same kind, keeping at least three deeper bugs), and set `bugCount: 6` and a summary; verify the full check for `issue-tracker` passes and every bug is in at least about 15% of draws.

## 3. Loan service

- [x] 3.1 Write `challenges/loan-service/solution` (amounts in integer cents, the schedule rule from design decision 4 stated in the README, loan states, borrowers through `X-User-Id`) and its tests (about 30–40, including a schedule whose installments sum exactly to what is owed); verify the tests pass and the empty-pool check passes, including the type check.
- [x] 3.2 Author the first five planned bugs; verify with `npm run verify-challenges -- --challenge loan-service`.
- [x] 3.3 Author the remaining five, and set `bugCount: 6` and a summary; verify the full check for `loan-service` passes with every bug in at least about 15% of draws.

## 4. Community board

- [x] 4.1 Write `challenges/community-board/solution` (password hashing with `node:crypto` scrypt, reset tokens through the outbox table, expiry from the injected clock, posts, reports from distinct users, moderators) and its tests (about 30–40; the expiry tests move the fake clock instead of waiting); verify the tests pass, finish in under 10 seconds, and pass the empty-pool check, including the type check.
- [x] 4.2 Author the first five planned bugs; verify with `npm run verify-challenges -- --challenge community-board`.
- [x] 4.3 Author the remaining five, and set `bugCount: 6` and a summary; verify the full check for `community-board` passes with every bug in at least about 15% of draws.

## 5. Docs and end-to-end checks

- [x] 5.1 Update PLAN.md:
  - section 8, Phase 1 content: the three Express repos, with Django and Spring Boot kept, domains to be chosen;
  - section 8, verify-challenges list: the type check;
  - section 11, milestone 8 row;
  - the repo layout.

  Also update the README, PRODUCT.md and the landing page status line in `site/index.html`. Verify by reading the changed sections.
- [x] 5.2 Run `npm run setup` (three new dependency volumes), then the PLAN.md section 14 content checks:
  - `npm run verify-challenges` passes for all four challenges;
  - for each new challenge, two attempts started from the browser give different tickets;
  - fixing one ticket's bug by hand moves the score to 1/6.

  Verify with the dev server, and take a screenshot of the picker showing four cards with summaries at desktop and narrow widths.
- [x] 5.3 Run `npm test`, `npm run typecheck -w server` and `openspec validate express-challenges --strict`; verify all pass.

## Workflow follow-up

- Archive `express-challenges` after review and merge.
- Choose domains for the Django and Spring Boot repos when milestone 8 resumes.
