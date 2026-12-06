# Proposal

## Why

Every attempt on `movie-watchlist` gets the same six bugs, so once a candidate has done the round they know the answers and the challenge is used up. Bug pools make a challenge replayable: each challenge holds about 20 bugs and each attempt draws 6 of them. This is the core feature 3 in `PLAN.md` section 2 and comes before fallible mode and templates (milestone 6), which assume a challenge can be played more than once.

## What Changes

- **A written patch format for bugs.** What is already on disk becomes a documented contract: each bug is a folder `bugs/<bugId>/` with `bug.json` (ticket, category, fix explanation, the tests it breaks, and optionally the other bugs it must never be drawn with) and `patch.diff` (a `git diff` against `solution/` that only modifies existing, unprotected text files). A small authoring script turns an edited copy of the solution into a `patch.diff`, so new bugs (and later the injector in milestone 9) produce the same format.
- **A pool and a draw size.** A challenge's `bugs` list becomes its pool, and a new `bugCount` (6 for `movie-watchlist`) says how many bugs an attempt gets. The challenge list shows both ("6 bugs, drawn from 20").
- **Sampling at attempt start, with a recorded seed.** When an attempt starts, the server picks a random seed, draws `bugCount` bugs that do not conflict, applies their patches to a copy of the solution and lists one ticket per drawn bug, in the drawn order. The seed and the drawn bugs are stored with the attempt (never sent to the browser); the same seed and the same pool always give the same draw. There is no seed or "replay these bugs" control in the interface.
- **Conflicts worked out automatically, plus a short declared list.** Two bugs conflict when their patches change the same or nearby lines of a file (they would not apply together), when they declare a shared test (fixing one would not turn its test green), or when either lists the other in `conflictsWith` (for bugs that hide each other's failure). Conflicting bugs are never drawn together.
- **`npm run verify-challenges` checks the whole pool.** In addition to today's checks (solution green, declared tests exist, each bug alone fails exactly its tests, test files protected, no bug touches a protected file), it checks every pair of non-conflicting bugs (about 190 pairs for 20 bugs) fails exactly the union of their tests, draws 20 samples from a fixed seed and checks each fails exactly the union and that reverting any one bug turns exactly its tests green, checks every pool bug can appear in some full draw, and checks the folder and the pool list agree. Runs are spread over several containers so the whole check takes a few minutes. The old "all bugs together" check goes, because a pool's bugs are no longer meant to be applied all at once.
- **`movie-watchlist` grows from 6 to 18–20 bugs** on its existing API and test suite: 12–14 new bugs, each breaking one or two of the 34 existing tests, across routes, services, repositories and utilities, in the shallow categories `PLAN.md` section 8 lists. The solution may be reshaped slightly (for example, splitting a chained expression over named steps) so bugs do not all sit on adjacent lines; the six existing patches are regenerated if their context moves. Tests may be added only where a bug needs a test of its own.
- **Server tests choose their bugs.** Tests that start an attempt and revert a particular bug can ask for a fixed set of bugs, so they stay deterministic.

Out of scope:

- Round templates and choosing the number of bugs at setup (milestone 6). `bugCount` lives in `challenge.json` until templates can override it.
- Preferring bugs not seen in earlier attempts, replaying an attempt's draw, or entering a seed in the interface.
- A fixed list of bug categories enforced by the verifier; categories stay free text as today.
- New endpoints or features in `movie-watchlist`; the Django and Spring Boot pools (milestone 8); the AI injector and imported repos (milestone 9).
- Any change to scoring rules or the report. They already work from the attempt's own bug list, so a drawn set is scored the same way the fixed six were.

Implements `PLAN.md` section 11 milestone 5, using section 8 ("Bug pools", "`npm run verify-challenges`", and the `movie-watchlist` row of "Phase 1 content"), the `bugs/<bugId>/` layout and `attempt.json` contents in section 4, and the "Content" checks in section 14 that apply to bug-fix challenges.

## Capabilities

### New Capabilities

None. Pools are part of what a challenge is, so they extend `challenge-catalog`.

### Modified Capabilities

- `challenge-catalog`: a challenge has a pool of bugs and a draw size; each bug follows the patch format and may declare conflicts; the starting repository is the solution with a drawn, conflict-free set of bugs applied; the listing shows the draw size and pool size; verification covers every bug, every pair and random draws; `movie-watchlist` has a pool of 18–20.
- `attempt-workspace`: starting an attempt draws its bugs from a random seed and records the seed and the drawn bugs with the attempt, without exposing them to the browser.

## Impact

- Server: `challenges.ts` (pool and `bugCount`), a new `pool.ts` (conflicts, seeded random numbers, the draw, the patch format), `attempts.ts` (draw at start, test override), `store/Store.ts` (`seed` on the attempt record in `meta/`, absent on older attempts). The session log stays free of the seed and bug ids.
- Web: `ChallengePicker` shows "6 bugs, drawn from 20"; `api.ts` gains `poolSize`.
- Scripts: `verify-challenges.mjs` rewritten around a pool with parallel runs; new `scripts/make-bug.mjs` for authoring; the sampling and conflict rules are shared with the server so both agree.
- Content: `challenges/movie-watchlist/` gets 12–14 new bug folders, `bugCount: 6`, small solution reshuffles and regenerated patches; a new `docs/authoring-bugs.md` documents the patch format.
- Tests: `challenges.test.ts` and the integration tests that rely on specific bugs pin their draw; new unit tests for sampling and conflicts.
- `PLAN.md` section 8 is updated to describe automatic conflicts and the pair check.
- Attempts started before this change keep their recorded bugs and keep working; they simply have no seed.
