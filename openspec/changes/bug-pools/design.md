# Design

## Context

Facts from the current code that shape this design:

- A bug is already a folder `challenges/<id>/bugs/<bugId>/` with `bug.json` (`ticket`, `category`, `fix`, `tests`) and `patch.diff` (a `git diff` against `solution/`). `challenge.json` lists six bug IDs in `bugs`, and `startAttempt` (`server/src/attempts.ts`) gives every attempt all of them.
- Everything after the start already works from the attempt's own list: `AttemptRecord.bugIds`, `targetTests` and `bugTests` drive the score, the tickets (`T1`…`Tn` in `bugIds` order), the fixed-bug detection (`grading/outcome.ts`), the facts and code-quality signal (`grading/facts.ts` parses each drawn bug's patch) and the report. So sampling only has to change what goes into `bugIds` at the start.
- `buildStartingRepo` (`server/src/challenges.ts`) copies `solution/` and runs `git apply` per bug, with `GIT_CEILING_DIRECTORIES` so the surrounding checkout is not used. `rebuildBaseline` rebuilds an old attempt's baseline from its recorded `bugIds`.
- `scripts/verify-challenges.mjs` is plain Node. It copies the solution to a temp folder, applies patches and runs the challenge's `testCmd` in the sandbox image with no network, reading Jest's JSON report. One run takes about 1.1 s on this machine (the current 8 runs take 8.9 s). Its checks 5 and 6 (protected test files, no bug touching a protected file) stay as they are.
- `movie-watchlist/solution` has 34 tests in 4 files across routes, services, repositories and utilities. All bug-fix code is synchronous (`better-sqlite3`), so PLAN's "missing `await`" category does not fit this repo.
- Server tests pin behaviour to particular bugs: `integrity.integration.test.ts` reverts `remove-noop`, `challenges.test.ts` and `terminal.integration.test.ts` look for `(pageSize - 1)` in the starting repo, `api.integration.test.ts` expects `bugCount: 6`.
- `tsx` is already a server dev dependency and is hoisted to the root `node_modules/.bin` by npm workspaces.

See `proposal.md` for motivation and scope, and the delta specs for required behaviour.

## Goals / Non-Goals

**Goals:**
- One implementation of the pool rules (conflicts and the draw), used by both the server and the verifier, so they can never disagree about which bugs may be drawn together.
- A draw that is a pure function of (pool, conflicts, draw size, seed).
- A verifier that catches interfering bugs by testing, not by hoping an author noticed.
- Old attempts keep working unchanged.

**Non-Goals:**
- A uniform distribution over all valid draws. The draw only needs to be varied and reproducible.
- Caching verifier results between runs.
- Changing how a drawn attempt is scored or reported.

## Decisions

### 1. `challenge.json`: `bugs` is the pool, `bugCount` is the draw size

```json
{ "bugs": ["missing-list-500", "duplicate-item", "…19 ids"], "bugCount": 6 }
```

`bugs` keeps its name and now means the pool, so older records and code that read it keep working. A missing `bugCount` means "the whole pool", which is today's behaviour. `toPublic` returns `bugCount` (the draw size) and a new `poolSize`.

Alternative considered: renaming `bugs` to `pool`. Rejected: it changes every reader for no behavioural gain.

### 2. Patch format, written down and enforced

`bug.json` gains one optional field, `conflictsWith: string[]`. `patch.diff` must be a `git diff` with `a/` and `b/` prefixes, relative to `solution/`, that only modifies existing text files: no new, deleted or renamed files, no mode changes, no binary hunks, and no protected file (today's check 6). The verifier rejects anything else. The format is documented in `docs/authoring-bugs.md`.

Why modifications only: the grader's code-quality rule counts changed lines in a patch and the files it touches; added or deleted files would also show in the candidate's file tree as clues. Nothing in the planned pools needs them.

### 3. Authoring script: `scripts/make-bug.mjs`

```
npm run make-bug -- start movie-watchlist recs-worst-first   # copies solution/ to .bug-drafts/movie-watchlist/recs-worst-first/ as a git repo
# edit the draft in any editor
npm run make-bug -- save  movie-watchlist recs-worst-first   # writes bugs/<id>/patch.diff (+ a bug.json skeleton if missing)
```

`start` copies the solution without `node_modules` into a draft folder that is a fresh git repository with one commit; `save` runs `git diff` there, refuses added, deleted or protected files, and writes the patch. `.bug-drafts/` is added to `.gitignore`. The script is plain Node like the other setup scripts.

Alternative considered: `git diff --no-index solution/ edited/`. Rejected: it produces paths with the folder names in them that then need rewriting, and a draft repository lets the author run `git diff` themselves while editing.

### 4. Pool rules live in `server/src/pool.ts`, and the verifier runs under `tsx`

`pool.ts` is pure (only `node:fs` and `node:path`) and exports:

- `hunkRanges(patch)` → per file, the old-side line ranges of each hunk, context lines included (`@@ -a,b … @@` gives `[a, a+b-1]`).
- `conflicts(challenge)` → a symmetric set of conflicting pairs, from three rules: (1) same file and two hunk ranges overlap or touch; (2) a declared test in common; (3) either bug lists the other in `conflictsWith`.
- `draw(pool, conflicts, count, seed)` → bug IDs in drawn order, or an error if no valid draw exists.
- `canBeDrawn(bugId, …)` and `countDraws(…)` for the verifier.

Why ranges with context: two patches apply together exactly when neither changes a line inside the other's hunk, context included, because `git apply` matches context. Using the full hunk range is a slightly conservative version of that and needs no trial application.

The verifier becomes `scripts/verify-challenges.ts`, run as `tsx scripts/verify-challenges.ts`, and imports `server/src/pool.ts` and `server/src/challenges.ts`. `scripts/lib.mjs` stays for `setup` and `doctor`.

Alternatives considered: a plain `.mjs` pool module imported by the TypeScript server (needs `allowJs` and loses types in the server), or duplicating the rules in both places (they would drift).

### 5. The draw: seeded shuffle, then backtracking

- Random numbers: `mulberry32`, a 32-bit seeded generator, a few lines long and good enough for picking bugs. The seed is an unsigned 32-bit integer from `crypto.randomInt(0, 2 ** 32)`.
- Order: shuffle the pool with Fisher–Yates using the generator.
- Choice: walk the shuffled list depth-first, taking a bug when it conflicts with none taken so far, and backtracking when the walk runs out before reaching `count`. The first complete set found is the draw, in the order taken, which is also the ticket order.

Why backtracking rather than greedy: a greedy pass can dead-end on an unlucky order even though a valid set exists; backtracking finds one whenever one exists, and with about 20 bugs it finishes in microseconds.

Bias: bugs with many conflicts appear less often than bugs with few. The verifier prints how often each bug appears across 1,000 seeds so an author can see it, and fails only if a bug can never be drawn.

Alternative considered: enumerate every valid set and pick one uniformly. Fine at 20 bugs (C(20,6) = 38,760 sets) but grows fast with bigger pools, and uniformity is a non-goal. `countDraws` uses enumeration only to print the number of distinct draws.

### 6. Starting an attempt

`startAttempt` calls `draw` with a fresh seed, then builds the starting repository from the drawn IDs exactly as today. `AttemptRecord` gains `seed?: number` (absent on older attempts); the record lives in `meta/attempt.json`, which neither the browser nor the sandbox can read. The `attempt-start` event does **not** gain the seed or bug IDs: the session log is kept free of answers (an existing test enforces it) because replays and the narrative writer read it, and the seed plus the pool would reveal the bugs. `AttemptView` is built field by field and gains nothing.

For tests, `Deps` gains `bugDraw?: { seed?: number; bugIds?: string[] }`: a fixed seed, or an explicit list that is checked against the pool and the conflicts before use. Integration tests that revert a specific bug pass the original six IDs, so they stay as they are apart from that one line.

### 7. Verifier stages and parallel runs

For each challenge, in order, stopping after the first stage that fails but reporting every failure within that stage:

1. Structure: pool list matches the `bugs/` folders; every `conflictsWith` names a pool bug; every patch follows the format and touches no protected file; every test file is protected; `bugCount` ≤ pool size.
2. Solution passes; every declared test exists.
3. Each bug alone fails exactly its declared tests.
4. Every non-conflicting pair fails exactly the union of the two bugs' tests. A failure names both bugs and the tests that differ and suggests adding `conflictsWith`.
5. Reachability: every bug appears in some valid draw (pure, no Docker); prints per-bug frequency over 1,000 seeds and the number of distinct draws.
6. 20 draws with seeds 1–20 (or `--seed N` for draws N…N+19): each fails exactly the union; then each draw with one bug left out fails exactly the union minus that bug's tests (`bugCount` extra runs per draw).

Test runs go through a small pool of concurrent `docker run` processes (`--jobs`, default 4). Estimated runs for 19 bugs: 1 + 19 + about 160 pairs + 20 × 7 = about 320, so roughly 1.5–2 minutes at 4 jobs. `--challenge <id>` limits the run to one challenge.

Why pairs on top of PLAN's 20 random draws: two bugs that hide each other's failure (for example, one breaks a check and another removes the check) are only caught by draws that happen to contain both. Testing every pair catches them all, and pair-level independence makes larger draws behave in practice. The draws still catch the rare three-way effect.

### 8. Growing the movie-watchlist pool

Each new bug breaks one or two of the 34 existing tests, is shallow, and has a ticket that names no file. Candidates found while reading the code (the final 12–14 are chosen while authoring, keeping a spread of files and categories):

| Bug | Where | Breaks |
|---|---|---|
| name not trimmed | `ListService.createList` | creating a list returns its id and name |
| items out of order | `ItemRepository.findByList` order | fetching a list returns its items in the order they were added |
| non-numeric id accepted | `parseId` boundary | a non-numeric list id is rejected; adding without a movieId is rejected |
| movie blocked across lists | `ItemRepository.exists` ignores the list | the same movie can be on two different lists |
| removing a missing movie succeeds | `ListService.removeItem` check | removing a movie that is not on the list returns 404 |
| watched not saved | `ListService.markWatched` | marking a movie as watched is saved |
| watched not validated | `ListService.markWatched` | watched must be a boolean |
| total is page length | `MovieService.browse` | reports the total number of movies |
| genre ignored in total | `MovieRepository.count` | filters by genre |
| page 0 accepted | `toPositiveInt` boundary | page must be a positive integer |
| worst-rated first | recommendation sort | orders recommendations by rating, best first |
| one extra recommendation | recommendation limit | returns at most the requested number |
| empty list crashes recommendations | `findByGenres` guard | an empty list has no recommendations |
| unknown movie crashes | `ListService.addItem` movie check | adding a movie that does not exist returns 404 |
| missing movie looks blank | `MovieService.getMovie` | a movie that does not exist returns 404 |
| limit 0 accepted | recommendations route | limit must be a positive integer |

Some pairs will conflict and that is expected: "watched not saved" and "watched not validated" share lines; "movie blocked across lists" hides "duplicate item" (declared); "total is page length" hides "genre ignored in total" (declared). The verifier's pair stage decides the final declared list.

Small reshapes of the solution are allowed where they keep bugs from sharing a hunk without making the code odd (for example, naming the filtered, sorted and limited steps in `RecommendationService.recommend` on separate statements). Any reshaped file gets its existing patches regenerated with the authoring script.

### 9. Interface

`ChallengePicker` shows "Bug-fix round · 6 bugs, drawn from 19". The score bar stays at six segments. Nothing else in the interface changes; the tickets panel already lists whatever tickets the attempt has.

## Risks / Trade-offs

- [Pairs grow quadratically: a 30-bug pool is about 435 pairs] → `--jobs` scales with cores; caching by patch hash can come later if it becomes slow.
- [The automatic line rule is conservative and may forbid pairs that would apply fine] → It only reduces variety, never correctness; the verifier prints the number of distinct draws so an author can see when it gets low.
- [Changing the solution after release changes `rebuildBaseline` for attempts from before baselines existed] → Those attempts are from before milestone 2 and already show a migration notice; a rebuild that no longer applies already fails with a clear "start a new attempt" message.
- [Changing a bug's patch changes the code-quality facts of old reports when they are regenerated] → Reports are saved when the attempt ends; regeneration is rare and only shifts the "minimal fix" size by a line or two.
- [The worktree must have its own `node_modules`; it currently resolves packages from the main checkout's] → Run `npm install` in the worktree before the first test run.
- [Draw bias against bugs with many conflicts] → Shown by the verifier's frequency table; the author can thin out conflicts.

## Migration Plan

No data migration. Attempts without `seed` keep their `bugIds` and are rebuilt, scored and reported exactly as before. Rollback is reverting the change; attempts made with a draw keep working on the old code because their `bugIds` are all in the pool, which is a superset of the old six.
