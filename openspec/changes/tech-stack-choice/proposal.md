# Proposal

## Why

Each problem exists in one tech stack, so a candidate who interviews in Java has nothing to practise, and one who works in Python has a single problem. The problem should stay the same and the candidate should choose the stack. This completes milestone 8, "More content" (`PLAN.md` sections 8 and 11).

## What Changes

- Every bug-fix problem can be played in **Express, Django or Spring Boot**, chosen on its card before starting. The task, the tickets, the rules and the API are the same in each; only the code differs.
- Ten new versions:

  | Problem | Bugs in the pool | Has | Gets |
  |---|---|---|---|
  | Movie Watchlist | 19 | Express | Django, Spring Boot |
  | Issue Tracker | 10 | Express | Django, Spring Boot |
  | Loan Service | 10 | Express | Django, Spring Boot |
  | Community Board | 10 | Express | Django, Spring Boot |
  | Event Booking | 18 | Django | Express, Spring Boot |

- A problem offers the stacks that are finished, so each new version can be played as soon as it is merged.
- The verifier checks that the versions of a problem really are the same problem.
- Java support: a JDK and Maven in the sandbox image, a reader for Java test reports, and offline packages. **BREAKING** for existing installs: `npm run setup` must be run again when Java arrives, and again for each new version's packages.
- The report names the stack.
- In rounds with planted flaws, the kinds of flaw asked for fit the stack. Today a missing `await` can be asked for in a Django round, where it makes no sense.
- Spring Boot is version 4.1. `PLAN.md` said 3 with a Maven wrapper, but free support for 3 ended in June 2026, and the wrapper downloads Maven, which the sandbox's missing network prevents.

Out of scope: a new problem for Spring Boot (the versions above replace the "domain to be chosen" row in `PLAN.md`), a stack choice for Maze Solver, switching stack during an attempt, other stacks, Gradle, Java code completion in the editor, import mode, the hosted phase, and any change to how attempts are scored.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `challenge-catalog`: versions of a problem, what they must share, the full set of versions, and the protected files of a Java version.
- `practice-ide`: choosing the stack before starting.
- `sandbox`: Java tools and packages are available offline.
- `test-runner`: a Java project that does not compile or cannot start is reported as errored; build output is not used.
- `scorecard`: which terminal commands count as running the code in a Java attempt; the report names the stack.
- `assistant`: planted flaws fit the stack.

## Impact

- Ten new folders in `challenges/`: roughly 11,000 lines of service code and tests, and 134 bug patches.
- `sandbox/`: the image (634 MB to about 953 MB in a trial) and a script that runs Java tests.
- `scripts/`: setup, the verifier and shared helpers. `server/src/`: challenge definition, runtimes, report readers, hidden folders, planted flaw kinds, the report. `web/src/`: the challenge picker.
- Disk space for packages: about 100 MB for each Spring Boot version.
- `npm run verify-challenges` grows from about 1,170 to 3,500 test runs, from about 15 minutes to an estimated hour. New options check one problem or one stack.
- No new dependency in the server or the web app.
- `README.md`, `PLAN.md`, `PRODUCT.md`, `docs/authoring-bugs.md` and the landing page.
