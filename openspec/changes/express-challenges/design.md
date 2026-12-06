# Design

## Context

Facts from the current code that shape this design:

- The platform is already generic over challenges:
  - `scripts/lib.mjs` `listChallenges()`, `npm run setup` (one `lab-deps-<id>` volume per challenge), the health check (`server/src/health.ts`), the verifier and the attempt code all loop over `challenges/*/challenge.json`;
  - no server or web source names the movie watchlist.
- Server tests name `movie-watchlist`: `challenges.test.ts`, `report.test.ts`, `pool.test.ts`, the integration tests and `health.test.ts`.
- `challenges/movie-watchlist/solution` is 23 files, about 620 lines of `src`, 34 tests in 4 files. It is an Express app built by an app factory, with `better-sqlite3` (synchronous), supertest in tests, `jest.config.js`, `tsconfig.json` (with `isolatedModules`), and a README describing the layout and API.
- Bugs follow the format from `bug-pools`: `bug.json` plus `patch.diff`, exactly one test per bug, and conflicts are automatic or declared. `npm run make-bug -- start|save|drop` drafts them.
- Monaco runs with `noSemanticValidation: true`, so the editor shows no type errors. A candidate who runs `npx tsc` in the terminal would see them, though. All 19 current bugs were checked once by hand with `tsc --noEmit`, and the verifier does not check this.
- The picker lists challenges as cards. Each card shows a title, stack chips, "Bug-fix round · 6 bugs, drawn from N" and a score bar. With four cards on the same stack, only the titles would differ.
- `openspec/changes/bug-pools` is complete but not archived, so the `challenge-catalog` main spec still has the six-fixed-bugs wording. This change's deltas are written against the post-archive text.

See `proposal.md` for motivation and scope, and the delta specs for required behaviour.

## Goals / Non-Goals

**Goals:**
- Three repos that feel like different services, not reskins: different data models, different kinds of rules (permissions, money and state, time and tokens).
- Deeper bugs that still meet every pool rule: one test each, a symptom-only ticket, a clean revert.
- The same authoring path as the movie watchlist pool, so the docs and tools from `bug-pools` apply unchanged.

**Non-Goals:**
- Shared code between challenges. Each repo stands alone, as a candidate would receive it.
- Making the movie watchlist's 19 bugs follow the new mix of small and deeper bugs.

## Decisions

### 1. Same scaffold, own dependencies

Each new solution copies the movie watchlist's toolchain files and changes only the package name:
- `package.json` (same dependency versions);
- `tsconfig.json`, `jest.config.js`;
- the `tests/helpers.ts` pattern.

Each challenge keeps its own lockfile and `lab-deps-<id>` volume, because setup, the health check and the runner all assume one volume per challenge.

Alternative considered: one shared volume. Rejected for now: it changes setup and the health check for a saving of about 30 s per challenge at setup.

### 2. Who is asking: an `X-User-Id` header

Permission bugs need a notion of "the current user". Each repo seeds users, and requests name the acting user in an `X-User-Id` header. A missing or unknown user gets 401. The header is documented in each README as a stand-in for real authentication.

Alternatives considered:
- Sessions or JWTs. Rejected: they add code and failure modes unrelated to the bugs.
- No users at all. Rejected: then permission bugs are impossible.

The community board logs in with a password (it needs one to reset), and its posts and moderation still use `X-User-Id`, to keep tests short.

### 3. Time comes from an injected clock

The app factory is `createApp(db, clock = systemClock)`, where `clock.now()` returns epoch milliseconds (`Date.now` by default). The test helpers create a fake clock with `advance(ms)` (and `set(ms)` where a test needs it) and pass it in.

Alternative considered: Jest fake timers. Rejected: faking timers can stall supertest's HTTP server, and an explicit clock is what a well-built service would have anyway.

### 4. Money in integer cents, one rounding rule

The loan service stores every amount as an integer number of cents. The repayment schedule uses the standard fixed-installment formula:
- each installment is rounded to the nearest cent;
- interest for a period is rounded half-up;
- the last installment absorbs whatever remains, so the schedule always sums to principal plus interest exactly.

The README states the rule, so a rounding bug can be checked against it.

### 5. Reset tokens reach tests through an outbox table

`POST /password-resets` writes a row to an `outbox` table: the "email", with the token in its body. It always answers 202, whether or not the email has an account.

The tests read the outbox through the database handle the helpers already hold. That handle is protected test code, so candidates cannot learn the token from an API route that a real service would not have.

### 6. Planned bug pools

These are the pools as authored. Small slips are marked S; the deeper categories required by the spec are marked D. Six planned entries were replaced or reworded during authoring so each would meet the pool rules; the changes are listed after each table.

**issue-tracker**: projects with members (owner or member), issues (title, status `open` → `in_progress` → `closed`, reopen to `open`, assignee, priority), comments.

| Bug | Kind | Symptom |
|---|---|---|
| title-blank-accepted | S | An issue titled with only spaces is created |
| comments-newest-first | S | Comments read newest first instead of in the order written |
| page-size-ignored | S | Asking for 5 issues per page returns the default page size |
| status-change-stale | S | Changing an issue's status responds with the old status |
| unknown-status-conflict | S | A misspelled status is reported as a conflict (409) instead of an invalid value (400) |
| comment-count-stale | S | An issue's comment count does not go up after a comment |
| assignee-filter-cross-project | D: wrong rows | Filtering a project's issues by assignee also shows that person's issues from other projects |
| non-member-can-comment | D: permission | Someone outside the project can comment on its issues |
| closed-to-in-progress | D: state transition | A closed issue can go straight to in progress without being reopened |
| issue-author-deletes-comments | D: permission | Whoever filed an issue can delete other people's comments on it (only a comment's author or the project owner may); the check reads the wrong field |

Replaced during authoring: `unknown-status-500` by `unknown-status-conflict`, and `anyone-deletes-comment` by `issue-author-deletes-comments`, a narrower version of the same permission bug.

**loan-service**: borrowers, loans (`requested` → `funded` → `repaid`), schedule, payments.

| Bug | Kind | Symptom |
|---|---|---|
| zero-amount-accepted | S | A loan for 0 can be requested |
| term-limit-off-by-one | S | A loan over 60 months, the longest term on offer, is refused as too long |
| loans-oldest-first | S | A borrower's loans list oldest first instead of newest first |
| rate-shown-ten-times | S | A loan at 7.5% a year shows its rate as 75% |
| repay-stale-balance | S | After a payment, the response shows the balance from before it |
| negative-payment-accepted | S | A negative payment is accepted and increases what is owed |
| funded-twice | D: state transition | A loan can be funded a second time |
| repay-before-funding | D: state transition | Payments are accepted on a loan that was never funded |
| schedule-cents-lost | D: rounding | The schedule's principal adds up to a few cents more or less than the amount borrowed (the last installment no longer settles the remainder) |
| status-filter-leaks | D: wrong rows | Filtering my loans by status also shows other borrowers' loans with that status (an `OR` without parentheses) |

Replaced: `schedule-extra-installment` (broke two tests), `unknown-loan-500` (removing the check left a type error) and `final-cent-owed` (became `schedule-cents-lost`, the same rounding rule checked on the schedule).

**community-board**: users with passwords, password resets, posts, reports, moderators.

| Bug | Kind | Symptom |
|---|---|---|
| reset-reveals-unknown-email | S | Asking to reset an unknown email says there is no such account |
| reset-password-length-unchecked | S | A new password shorter than 8 characters is accepted (the length check reads the token, not the password) |
| posts-oldest-first | S | The board shows the oldest posts first |
| report-own-post | S | A user can report their own post |
| repeat-reports-counted | S | Reporting the same post twice counts twice, so it hides too early |
| reset-link-reusable | D: state transition | A reset link still works after it was used |
| reset-never-expires | D: time | A reset link still works the next day (seconds compared with milliseconds) |
| old-link-still-valid | D: state/time | Requesting a new reset link leaves the earlier one working |
| hidden-posts-listed | D: wrong rows | Hidden posts still appear on the board for ordinary members |
| member-can-unhide | D: permission | Any member can unhide a hidden post |

Authoring notes: asking for a new link deletes the old unused ones instead of marking them used, so `reset-link-reusable` cannot also revive an old link. Both board queries share one sort order, so `posts-oldest-first` and `hidden-posts-listed` do not hide each other.

Pool size 10 with 6 drawn gives at most 210 distinct draws before conflicts. A pool of 8 would give only 28, which is why the pools are 10 and not 8. As verified, the issue tracker has 85 distinct draws, the loan service 44 and the community board 85, with every bug in at least 44% of draws.

### 7. Optional `summary` and `typecheckCmd` in `challenge.json`

- **`summary`**: one line of at most 100 characters. `toPublic` returns it, and the picker shows it under the title. All four challenges get one; the verifier's structure stage fails when it is missing or too long.
- **`typecheckCmd`**: e.g. `node_modules/.bin/tsc --noEmit -p .`. When set, the verifier runs it in the sandbox on the solution and on each bug applied alone, as a new stage after "each bug alone". All four challenges set it. Results go through the same run queue, so `--jobs` applies.

Alternative considered: type checking inside the test run (ts-jest diagnostics). Rejected: a type error would then fail every test file, and the scored run would change behaviour.

### 8. Server tests: content rules for every challenge, behaviour on one

`challenges.test.ts` loops over `listChallenges()` for the static rules:
- tickets name no file;
- one test per bug;
- protected globs cover `tests/**`, the Jest config and the package files;
- a 60-minute time limit;
- `summary` present.

The integration tests stay on the movie watchlist; behaviour is the same for every challenge, and the verifier checks each challenge's content in the sandbox.

### 9. Authoring order

For each repo:
1. write the solution and its tests;
2. run the verifier on the solution alone (it stops early with no bugs: allow an empty pool while authoring, behind `--challenge`);
3. write bugs with `make-bug` two or three at a time, running the verifier after each batch.

Writing the tests before the bugs keeps "one test per bug" honest: tests describe behaviour and are not written to fit a bug.

## Risks / Trade-offs

- **Four cards on the same stack look repetitive.** → The summary line separates them. A browser check at desktop and narrow widths is part of the tasks, and the layout is adjusted if the list gets too long.
- **Deeper bugs can break more than one test** (a wrong-rows query is used by several routes). → Keep such logic behind one route, or narrow the bug. If neither works, replace it with another bug of the same kind; the verifier's singles stage catches this.
- **Two reset-token bugs may share lines.** They conflict automatically, which only reduces variety. → The verifier prints draw frequencies; replace one if any bug falls below about 15% of draws.
- **The verifier gets slower:** about 30 more singles, 3×(up to 45) pairs, 60 draw runs and the typecheck runs. → Estimated 6–8 minutes in total with 4 jobs. `--challenge` checks one repo while authoring.
- **The new challenges are not ready until `npm run setup` is rerun.** → The README and the setup output say so, and the health check names the missing volumes.
- **The content could feel like a known assessment.** → All three domains come from PLAN.md's own list. Code, data, tickets and tests are written from scratch, and no company names are used.

## Migration Plan

- Archive `bug-pools` (its specs sync into `openspec/specs/`) before applying this change.
- After merging, users run `npm run setup` once to build the three new volumes. Existing attempts are untouched.
- Rollback: delete the three challenge folders. Nothing else depends on them.
