# Authoring bugs for a challenge's pool

A bug-fix challenge is a correct repository (`solution/`) plus a **pool** of seeded bugs. Each attempt draws `bugCount` bugs from the pool (6 for `movie-watchlist`), so the same challenge can be played several times with different tickets. This page describes the format of a bug, how bugs are kept from clashing, and how to add one. A challenge built in stages has no bugs: see [authoring-stages.md](authoring-stages.md).

## Layout

```
challenges/<challenge>/
  challenge.json          "bugs": the pool (every bug id), "bugCount": bugs per attempt,
                          "summary": one line for the picker, "typecheckCmd": optional type check,
                          "runtime": "node" (the default), "python" or "java",
                          "stackName": the tech stack in one name ("Express"),
                          "problem": the problem this is a version of (leave out for a new problem)
  solution/               the correct repository; its whole test suite passes
  requests.json           only for a problem with several versions, beside the first one: the
                          requests compare-versions sends (see "Versions in other stacks")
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

When a problem has versions in several stacks, the verifier first checks that they are the same problem (see [Versions in other stacks](#versions-in-other-stacks)).

Options: `--problem <id>` checks the versions of one problem, `--stack <name>` one tech stack, `--challenge <id>` checks one challenge (while you write a new challenge its pool may be empty: the verifier then checks the solution only), `--jobs <n>` sets how many test runs go at once (default 4), and `--seed <n>` checks the draws for seeds n to n+19 instead of 1 to 20.

## Writing a new challenge

Start from an existing challenge's toolchain files (`package.json` with only the name changed, `package-lock.json`, `tsconfig.json`, `jest.config.js`) and the same layers: routes → services → repositories → models. Set `"typecheckCmd": "node_modules/.bin/tsc --noEmit -p ."` and a `summary`, add `challenges/<id>/README.md` (the task text shown above the tickets; copy an existing one), then write the solution and its tests before any bug, and check them with `npm run verify-challenges -- --challenge <id>` (run `npm run setup` first so the challenge has its dependency volume). While the pool is empty the app does not offer the challenge, and that command checks the solution only.

### Versions in other stacks

A problem can be played in several tech stacks. Each version is a challenge of its own, named after the first one (`movie-watchlist-django`), with `"problem"` set to the first one's ID and its own `"stackName"`. The app shows the problem once and lets the candidate choose the stack.

The versions must be the same problem. The verifier compares them before it runs any test, and fails with a message naming the versions when they differ in:

- the title, the summary, the task text (`README.md` beside `challenge.json`), `timeLimitMin` or `bugCount`;
- the bugs in the pool, by ID (a version whose pool is still empty is being written and is not compared);
- a bug's ticket or category;
- the title of the test a bug breaks. Titles are compared by their letters and digits, without a leading `test`, so `it("rejects a score above 10")`, `test_rejects_a_score_above_10` and `rejectsAScoreAbove10` are the same.

The fix text, the patch, the test's full name and `conflictsWith` belong to the version. Port the behaviour first (statuses, field names, error bodies, sample data, rounding), then every test, then the bugs: the same mistake where the language allows it, otherwise the nearest natural one with the same symptom.

The verifier cannot see whether the services answer alike. For that, list requests in the first version's `requests.json` and run:

```bash
npm run compare-versions -- movie-watchlist
```

It starts each version in the sandbox with its sample data, sends every one the same requests in the same order, and fails with each answer whose status or body differs. `--stack Django` compares one version; `--bug <id>` applies a bug, to see which answers it changes. The list covers every route and its errors:

```json
{
  "loose": ["createdAt"],
  "requests": [
    {"send": "POST /lists", "headers": {"X-User-Id": "1"}, "body": {"name": "Weekend"}, "save": {"list": "id"}},
    {"send": "GET /lists/{list}", "headers": {"X-User-Id": "1"}}
  ]
}
```

`save` keeps a field of the answer for later requests, `{+72h}` is the time 72 hours from now, `raw` sends a body as it is written (for invalid JSON), and the fields in `loose` only need the same kind of value. Rounding needs more than a few requests: compare the calculation itself over a few thousand inputs. JavaScript and Java round half up; in Python, `round` goes to the even neighbour and `floor(x + 0.5)` is wrong just below a half.

### Runtime

`runtime` says which language the challenge is written in, and so how `npm run setup` installs its packages and where attempts find them. Leave it out for Node. It also decides which terminal commands count as running the code when an attempt is scored: `npm test` or `node` for Node, `pytest` or `python manage.py serve` for Python, `mvn test` or `mvn spring-boot:run` for Java, `curl` for all (`runLike` in `server/src/runtimes.ts`).

| `runtime` | Dependency files in `solution/` | Installed with | Mounted read-only at |
| --- | --- | --- | --- |
| `node` | `package.json`, `package-lock.json` | `npm ci` | `/workspace/node_modules` |
| `python` | `requirements.txt` | `pip install --require-hashes` into a virtual environment | `/opt/venv` |
| `java` | `pom.xml` | Maven, into a repository with the test classpath | `/opt/m2` |

A Python challenge's `requirements.txt` pins every package, including the ones its packages need, each with its hash, so setup installs the same files every time. One way to write it, from a list of the top-level packages in `requirements.in`, is `pip-compile --generate-hashes` from `pip-tools`. The terminal has `/opt/venv/bin` on its `PATH`, so `python` and `pytest` are the challenge's own. The scored test command runs in a login shell, which resets `PATH`, so write it with full paths (`/opt/venv/bin/python`, `/opt/venv/bin/pytest`). The sandbox never writes `.pyc` files. `__pycache__` and `.pytest_cache` folders are hidden like `node_modules`: they are never listed, never shown to the assistant and never copied into a scored run, a starting repository or a `make-bug` draft.

A Java challenge's `pom.xml` takes its library versions from the Spring Boot parent it names. In the terminal `mvn` works offline with the installed packages; its build goes to `target/`, which is hidden like `node_modules`, so no source folder or Java package may be called `target`.

Setup copies the volume of another challenge whose dependency files are identical, so keep the `pom.xml` (or `requirements.txt`) of new versions the same as the existing ones where you can.

When the dependency files change, run `npm run setup` again; it rebuilds only that challenge's volume.

### Test report

`testCmd` writes a report to `/out/<reportFile>`, and `reportParser` says how to read it. The app and the verifier use the same readers (`server/src/reportParsers.ts`), so a test has the same name in both.

| `reportParser` | Written by | A test's full name, as `bug.json` declares it |
| --- | --- | --- |
| `jest-json` | `jest --json --outputFile=/out/jest.json` | the `describe` titles and the test title: `lists creating a list responds with 201 Created` |
| `junit-xml` | `pytest -o junit_family=xunit1 --junitxml=/out/junit.xml` | the dotted module (and class), then the function: `tests.test_lists.TestCreate test_returns_201` |
| `junit-java` | `lab-java-test`, as `/out/TEST-junit-jupiter.xml` | the class (`Outer$Nested` for a nested one), then the method: `dev.practice.watchlist.ListsTest creatingAListRespondsWith201Created` |

For a Django challenge, start from `challenges/event-booking`. Its test command runs `manage.py check` before pytest: Django otherwise loads the views on the first request, so a syntax error would look like many failing tests instead of an errored run. Protect every configuration file pytest reads, including those the solution does not have (`**/conftest.py`, `pytest.toml`, `pyproject.toml`, `setup.cfg`, `tox.ini`), or a candidate could add one that skips tests.

pytest needs `-o junit_family=xunit1`: without it the report does not say which file a test is in, and the verifier cannot check that every test file is protected. A test whose fixture fails, before or after it, counts as failed. A test file that cannot be imported makes the whole run errored, so it changes no score. The verifier treats a skipped test as failing.

For a Spring Boot challenge, start from `challenges/movie-watchlist-spring`. Its test command is `lab-java-test`, a script in the sandbox image that compiles the project and runs JUnit directly: it is faster than Maven and runs no build plugins. `lab-java-test --compile-only` is its `typecheckCmd`. Code that does not compile, or an application that cannot start, makes the run errored and shows the reason. Protect `src/test/**`, `pom.xml`, the application settings and the files JUnit reads its settings from (copy the list from that challenge). Test titles are method names, so group them with `@Nested` classes, and use a loop instead of a parameterized test: each test must be one name in the report.

Patterns the existing challenges use, so behaviour that depends on who is asking or on the time stays easy to test:

- **Who is asking.** Requests name the acting user in an `X-User-Id` header; a missing or unknown user gets 401. The README says it stands in for real authentication. This is what makes permission bugs possible without sessions or tokens.
- **Time.** The app factory takes a clock (`{ now(): number }`, epoch milliseconds). The test helpers pass a fake clock and move it with `advance(ms)`. In Spring the clock is a `java.time.Clock` bean that the tests replace. Never read `Date.now()` directly in code that tests depend on, and never use real waiting or Jest fake timers (they can stall supertest).
- **Messages the service sends.** A service that "emails" a user (a password reset link, say) writes the message to an `outbox` table. Tests read it through the database handle the helpers hold. Do not add an API route that a real service would not have just so tests can read it.
- **Money.** Store amounts as integer cents and state the rounding rule in the README, so a rounding bug can be checked against it.

Aim for about a third of the pool to be deeper bugs (a query that returns the wrong rows, a missing permission check, a wrong state transition, a time or rounding error), and the rest small slips. A deeper bug still breaks exactly one test: keep the faulty logic behind one route, or narrow the bug until it does.
