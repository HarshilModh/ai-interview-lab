# Rehearse

Rehearse is a local practice environment for AI-assisted coding interviews. You get a realistic multi-file repository with seeded bugs, a browser editor, and a sandboxed test runner that scores how many bugs you have fixed.

This is an early version: one challenge, a terminal, and a recorded session log, but no AI assistant yet. See `PLAN.md` for where it is going.

## Prerequisites

- Node 22 or newer
- A running Docker engine (Docker Desktop, OrbStack, or similar) with the `docker` command on your path
- On Linux, a C++ compiler, `make` and Python, because the terminal uses the native module `node-pty` (macOS and Windows use its prebuilt binaries)

## Setup

```bash
npm install
```

```bash
npm run setup
```

`npm run setup` runs once. It builds the `interview-sandbox` image (about 600 MB, from `node:22-bookworm-slim`) and installs each challenge's npm packages into a Docker volume (`lab-deps-<challenge>`). This is the only step that uses the network; attempts run with networking disabled. Run it again after a challenge's dependencies change or after updating this project; the app tells you when the sandbox image is out of date. It does nothing when everything is current.

## Run

```bash
npm run dev
```

Then open http://127.0.0.1:5173/app for the app; http://127.0.0.1:5173 is the landing page (the static files in `site/`). Both start dark; the button in the top bar switches to light. The API server listens on 127.0.0.1:4310 only (override with `API_PORT`).

## How scoring stays honest

- Run Tests does not run in your terminal's sandbox. It copies your workspace, replaces the tests and test configuration with the originals, and runs that copy in a fresh sandbox.
- So editing, deleting or adding test files never changes the score, and your own edits to tests are left alone. Use the terminal to run your edited tests.
- The session log (`meta/events.jsonl`) records saves, pastes, test runs and terminal commands. Nothing in the app reads it yet.

## Checks

```bash
npm test
```

```bash
npm run verify-challenges
```

`npm test` runs the server's unit and integration tests; tests that need Docker are skipped with a notice when the engine is not running. `npm run verify-challenges` proves that each challenge's solution passes its tests and that each seeded bug breaks exactly the tests it declares.

## Layout

| Path | What it is |
|---|---|
| `web/` | Browser interface (Vite, React, Monaco) |
| `server/` | API server (Express) |
| `sandbox/` | Image that runs challenge code |
| `challenges/<id>/` | A challenge: `solution/`, `bugs/`, task text |
| `attempts/<id>/` | One practice attempt (not committed): `workspace/` is what you edit, `baseline/` is the untouched starting copy, `meta/` holds the session log, snapshots and run results |
| `docs/findings/` | Results of the assumption checks behind the design |
| `openspec/` | Specs and change history |
