# Proposal: Three more Express challenges

## Why

There is one challenge (the movie watchlist), so a candidate who has done a few rounds has seen its whole codebase, even though the bugs now change between attempts. Real bug-fix rounds put you in an unfamiliar service each time, with bugs ranging from a one-line slip to a wrong query or a missing permission check. More repos on the stack that already works (Express + TypeScript + Jest on SQLite) give that variety now, without waiting for Python or Java support in the sandbox.

This brings forward part of milestone 8 ("More content", PLAN.md section 11) and changes the content plan in PLAN.md section 8 ("Phase 1 content"). The issue tracker and the loan service move from Django and Spring Boot to Express. Django and Spring Boot stay in milestone 8, with their domains to be chosen when they are built.

## What Changes

- **Three new, original bug-fix challenges** on Express + TypeScript + Jest/supertest + SQLite, built like the movie watchlist (routes → services → repositories → models, a README, a protected test suite):
  - `issue-tracker`: projects, members, issues with status and assignee, and comments. Several actions depend on who is asking.
  - `loan-service`: create, view, fund and repay loans, with amounts in integer cents, a repayment schedule and loan states.
  - `community-board`: password reset (single-use, expiring tokens; no hint whether an email has an account) and moderation (reports, hiding posts after enough distinct reports, moderator-only actions).
- **Pools of 10 bugs per new challenge, 6 drawn per attempt.** About two thirds are small slips (status code, off-by-one, missing trim or check, reversed order). About one third are deeper bugs of the kind real rounds use: a query that returns the wrong rows, a missing permission check, a wrong state transition, a time or rounding error. Every bug breaks exactly one test, and every challenge passes `npm run verify-challenges`.
- **Testable time.** Challenges whose behaviour depends on time (token expiry, due dates) read it from an injectable clock, so tests set the time instead of waiting or using fake timers.
- **Verifier typechecks each bug.** A challenge may declare a typecheck command. When it does, the verifier fails any bug or solution that leaves a type error, because a compiler error would point straight at the bug.
- **Picker shows what each challenge is about.** A challenge may declare a one-line summary, which the picker shows under the title. Four cards with the same stack chips need it to be told apart.
- **Docs:** PLAN.md sections 8 and 11 (content table and milestone 8), README and PRODUCT.md status lines, and the landing page status line.

## Capabilities

### New Capabilities

None. The new repos are content that the existing `challenge-catalog` capability describes.

### Modified Capabilities

- `challenge-catalog`: the listing includes a summary and covers several challenges; the verifier gains the typecheck check; scenarios that named only the movie watchlist now hold for every challenge; a new requirement describes the Express content set (three domains, pool size, mix of small and deeper bugs, original content, testable time).
- `practice-ide`: the picker shows each challenge's summary, and the start scenario holds for any listed challenge.

## Out of scope

- Python, Java or any new stack in the sandbox, and the Django and Spring Boot repos (still milestone 8).
- Staged mode and the maze solver (still milestone 8).
- Round templates and fallible mode (milestone 6).
- Growing the new pools beyond 10 bugs. The movie watchlist stays at 19.
- Filtering, searching or sorting challenges in the picker.
- Scoring per ticket instead of per test. The one-test-per-bug rule stays.
- Sharing one dependency volume between challenges. Each challenge keeps its own `lab-deps-<id>` volume, as today.
- Any real or leaked assessment content, or company names. Every repo, ticket and test is written for this project.

## Impact

- **New content:** `challenges/issue-tracker/`, `challenges/loan-service/`, `challenges/community-board/` (each has `challenge.json`, `solution/` and `bugs/<id>/{bug.json,patch.diff}`).
- **Server:** `server/src/challenges.ts` reads the optional `summary` and `typecheckCmd`; `PublicChallenge.summary`.
- **Verifier:** `scripts/verify-challenges.ts` adds a typecheck stage. The run takes longer, about 1–2 minutes per new challenge.
- **Web:** `web/src/api.ts` and `web/src/components/ChallengePicker.tsx` (summary line).
- **Tests:** `server/test/challenges.test.ts` loops over every challenge for the content rules (tickets name no file, one test per bug, protected files, time limit). Integration tests stay on the movie watchlist.
- **Setup:** `npm run setup` builds three more dependency volumes. Until it is rerun, the health check reports the new challenges' dependencies missing and the app is not ready.
- **Docs:** PLAN.md, README.md, PRODUCT.md, `site/index.html`, and `docs/authoring-bugs.md` (clock pattern, typecheck command).
- **OpenSpec housekeeping:** `bug-pools` is complete but not archived, so the main specs do not yet contain its requirements. It is archived first, and this change's deltas are written against the specs as they stand after that.
