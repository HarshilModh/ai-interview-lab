# Authoring bugs for a challenge's pool

A bug-fix challenge is a correct repository (`solution/`) plus a **pool** of seeded bugs. Each attempt draws `bugCount` bugs from the pool (6 for `movie-watchlist`), so the same challenge can be played several times with different tickets. This page describes the format of a bug, how bugs are kept from clashing, and how to add one.

## Layout

```
challenges/<challenge>/
  challenge.json          "bugs": the pool (every bug id), "bugCount": bugs per attempt,
                          "summary": one line for the picker, "typecheckCmd": optional type check
  solution/               the correct repository; its whole test suite passes
  bugs/<bugId>/
    bug.json              ticket, category, fix, tests, conflictsWith (optional)
    patch.diff            the bug, as a git diff against solution/
```

Every folder under `bugs/` must be listed in `challenge.json`'s `bugs`, and every listed id must have a folder. Without `bugCount`, an attempt gets the whole pool.

## `bug.json`

```json
{
  "ticket": "When browsing the movie catalogue, page 2 starts by repeating the last movie of page 1.",
  "category": "off-by-one",
  "fix": "toOffset must skip (page - 1) * pageSize rows.",
  "tests": ["movies the second page continues where the first page ended"],
  "conflictsWith": []
}
```

| Field | Shown to the candidate | Rules |
|---|---|---|
| `ticket` | Yes, during the attempt | What a user would notice. Never names a file, function, line, or the kind of mistake. One cause per ticket. |
| `category` | In the report, after the end | The kind of bug, from `PLAN.md` section 8: reversed comparison, missing state update, off-by-one, uninitialised value, data never saved, wrong or missing status code, missing existence or permission check, missing `await`, wrong response shape (or a close variant). |
| `fix` | In the report, after the end | What was wrong and the minimal fix, in one or two sentences. |
| `tests` | Never | The full Jest name (`describe` text, a space, then the `it` text) of the one test the bug makes fail, and nothing else. Exactly one: the score counts tests, while the score bar and the report count tickets, so they agree only if each bug breaks one test. If your bug breaks two, narrow it. |
| `conflictsWith` | Never | Optional. Other pool bugs this one must never be drawn with. One side declaring it is enough. |

## `patch.diff`

A `git diff` against `solution/` with `a/` and `b/` prefixes that **only modifies existing text files**:

- no added, deleted or renamed files, no mode changes, no binary changes;
- no protected file (the challenge's `protected` globs: tests and test configuration), because every scored run takes those from the baseline and would undo the bug;
- it must apply cleanly to the solution on its own.

Keep the change shallow and small: a flipped comparison, a dropped check, a wrong argument order. The report measures a candidate's diff against the size of the patches they fixed.

## When two bugs may not be drawn together

Two bugs conflict, and are never given to the same attempt, when:

1. **Their patches overlap.** Both change the same file and their hunks (context lines included) overlap or touch. They might not apply together.
2. **They declare a test in common.** Fixing one would not turn its test green, so the score could not tell them apart.
3. **Either lists the other in `conflictsWith`.** Use this when the bugs hide each other: for example, one removes a duplicate check and another breaks the query that check uses, so with both applied one of the tests passes by accident.

Rules 1 and 2 are worked out from the files; only rule 3 is written by hand. `npm run verify-challenges` tests every pair that may be drawn together and tells you when to add a `conflictsWith`.

## Adding a bug

```bash
npm run make-bug -- start movie-watchlist recs-worst-first
```

This copies `solution/` to `.bug-drafts/movie-watchlist/recs-worst-first/` (ignored by git) as a small git repository. If the bug already exists, its current patch is applied so you can change it. Edit the draft in any editor; `git diff` inside it shows the bug so far.

```bash
npm run make-bug -- save movie-watchlist recs-worst-first
```

This writes `bugs/recs-worst-first/patch.diff`, creates a `bug.json` skeleton if there is none, and adds the id to the pool in `challenge.json`. It refuses added, deleted or protected files. Fill in `bug.json`, then check the pool:

```bash
npm run verify-challenges -- --challenge movie-watchlist
```

When you are done with a draft, remove it with `npm run make-bug -- drop movie-watchlist recs-worst-first`.

If you change a solution file that existing bugs patch, restart each affected bug with `start` (it tells you when the old patch no longer applies), redo the change and `save` again.

## What the verifier checks

`npm run verify-challenges` runs every test inside the sandbox image with no network, as a real attempt does, and fails with a message naming the bug, the tests and, for draws, the seed:

1. **Structure:** the challenge has a `summary` of at most 100 characters; the pool matches the `bugs/` folders; every `conflictsWith` names a pool bug; every bug declares exactly one test; every patch follows the format and touches no protected file; every test file is protected; `bugCount` is no larger than the pool.
2. **Solution:** passes every test and, when `typecheckCmd` is set, the type check; every declared test exists.
3. **Each bug alone** fails exactly its declared tests and, when `typecheckCmd` is set, passes the type check. The editor shows no type errors, but a candidate can run `npx tsc` in the terminal, and a compiler error would point straight at the bug. Make a bug with code that still type-checks: change a value, a comparison or a query, not a type.
4. **Every pair** that may be drawn together fails exactly the union of the two bugs' tests.
5. **Reachability:** every bug appears in at least one valid draw. It also prints how often each bug is drawn over 1,000 seeds and how many distinct draws the pool allows, so you can see when conflicts are crowding a bug out.
6. **Draws:** 20 draws from fixed seeds each fail exactly the union of their bugs' tests, and leaving any one bug out of a draw makes exactly that bug's tests pass.

Options: `--challenge <id>` checks one challenge (while you write a new challenge its pool may be empty: the verifier then checks the solution only), `--jobs <n>` sets how many test runs go at once (default 4), and `--seed <n>` checks the draws for seeds n to n+19 instead of 1 to 20.

## Writing a new challenge

Start from an existing challenge's toolchain files (`package.json` with only the name changed, `package-lock.json`, `tsconfig.json`, `jest.config.js`) and the same layers: routes → services → repositories → models. Set `"typecheckCmd": "node_modules/.bin/tsc --noEmit -p ."` and a `summary`, add `challenges/<id>/README.md` (the task text shown above the tickets; copy an existing one), then write the solution and its tests before any bug, and check them with `npm run verify-challenges -- --challenge <id>` (run `npm run setup` first so the challenge has its dependency volume).

Patterns the existing challenges use, so behaviour that depends on who is asking or on the time stays easy to test:

- **Who is asking.** Requests name the acting user in an `X-User-Id` header; a missing or unknown user gets 401. The README says it stands in for real authentication. This is what makes permission bugs possible without sessions or tokens.
- **Time.** The app factory takes a clock (`{ now(): number }`, epoch milliseconds). The test helpers pass a fake clock and move it with `advance(ms)`. Never read `Date.now()` directly in code that tests depend on, and never use real waiting or Jest fake timers (they can stall supertest).
- **Messages the service sends.** A service that "emails" a user (a password reset link, say) writes the message to an `outbox` table. Tests read it through the database handle the helpers hold. Do not add an API route that a real service would not have just so tests can read it.
- **Money.** Store amounts as integer cents and state the rounding rule in the README, so a rounding bug can be checked against it.

Aim for about a third of the pool to be deeper bugs (a query that returns the wrong rows, a missing permission check, a wrong state transition, a time or rounding error), and the rest small slips. A deeper bug still breaks exactly one test: keep the faulty logic behind one route, or narrow the bug until it does.
