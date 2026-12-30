# Proposal

## Why

Every challenge is Express and TypeScript, so a candidate interviewing for a Python role has nothing to practise. This is the first part of milestone 8, "More content" (`PLAN.md` sections 8 and 11), and it gives the sandbox the Python support that the staged Maze Solver will also need.

## What Changes

- A new bug-fix challenge, **event booking**, in Django and Django REST Framework with SQLite: events with a seat capacity, bookings, cancellations and a waitlist. A pool of at least ten bugs; each attempt draws six.
- Challenges declare a runtime (Node or Python). The runtime decides how dependencies are installed at setup, which tool folders are hidden, and which terminal commands count as running the code.
- The sandbox image gains Python. **BREAKING** for existing installs: `npm run setup` must be run once before the next attempt.
- The test runner reads a second report format (JUnit XML), and the challenge verifier uses the same report readers as the server.

Out of scope: the Spring Boot repo, staged mode and the Maze Solver, import mode, the hosted phase, code completion or type checking for Python in the editor, and any change to how scores are calculated for existing challenges.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `challenge-catalog`: adds the event booking challenge and what its protected files must cover.
- `test-runner`: a Python project that cannot be loaded is reported as errored, and compiled or cached files in the workspace never take part in a scored run.
- `sandbox`: Python and the challenge's Python packages are available offline.
- `scorecard`: which terminal commands count as running the code depends on the challenge's runtime.

## Impact

- `sandbox/Dockerfile`, `scripts/setup.mjs`, `scripts/lib.mjs`, `scripts/verify-challenges.ts`, `scripts/make-bug.mjs`.
- `server/src/`: challenge loading, report parsers, hidden folders, run-command detection, image version.
- A new folder `challenges/event-booking/`.
- New dependencies: an XML parser on the server; Django, Django REST Framework, pytest and pytest-django inside the challenge only.
- `npm run verify-challenges` takes about three minutes longer (about 200 more test runs).
