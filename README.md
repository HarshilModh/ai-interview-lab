# Rehearse

Rehearse is a local practice environment for AI-assisted coding interviews. You get a realistic multi-file repository with seeded bugs, a browser editor, and a sandboxed test runner that scores how many bugs you have fixed.

This is an early version: four bug-fix challenges on Express + TypeScript services (a movie watchlist, an issue tracker, a loan service and a community board, each drawing six bugs from its pool), a terminal, a recorded session log and an optional read-only AI assistant that you power with your own Google AI Studio key. See `PLAN.md` for where it is going.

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

## The AI assistant (optional)

The assistant answers questions about the repository and guides you with explanations and hints. It does not write the fixes: finding and writing them is the practice. It can read, search and list files in your attempt's workspace and cannot change anything. It is off until you give it a key.

1. Get a key from Google AI Studio: https://aistudio.google.com/apikey
2. Give the app the key in one of two ways:
   - In the app: open the assistant card on the challenge picker (or the settings icon in an attempt) and choose "Assistant settings", then paste the key and Save. It is stored in `~/.config/rehearse/credentials.json`, outside the repository, readable only by you. Remove it from the same screen.
   - In `.env`: copy `.env.example` to `.env` and set `GEMINI_API_KEY=`. A key set this way takes precedence and cannot be changed from the screen. Restart `npm run dev` after editing `.env`.
3. Switch "AI assistant" on when you start an attempt and choose what it can see (full repository or current file only), the model (strong or weak) and the message budget (10, 20, 40 or no limit).

During the attempt the chat shows what it can see, a model menu (you can switch model for the next prompt; the report lists which model gave each reply), the tokens used against the attempt's cap, and how full the model's context window was on the last reply.

`.env.example` also lists the optional settings: the two model names, the default tier and message budget (20), the token cap per attempt (500,000) and the model's context window size.

What leaves your machine: with the assistant on, your prompts, the open file or selection and the files the assistant reads are sent to Google through your key. The key stays on the server; it is not sent to the browser or written to the attempt folder, the session log or error messages. With the assistant off, nothing is sent anywhere.

## How scoring stays honest

- Run Tests does not run in your terminal's sandbox. It copies your workspace, replaces the tests and test configuration with the originals, and runs that copy in a fresh sandbox.
- So editing, deleting or adding test files never changes the score, and your own edits to tests are left alone. Use the terminal to run your edited tests.
- The session log (`meta/events.jsonl`) records saves, pastes, test runs and terminal commands, and with the assistant on, your prompts, its replies and whether a paste matched a code block from a reply (the pasted text is not stored). The report reads it.

## Checks

```bash
npm test
```

```bash
npm run verify-challenges
```

`npm test` runs the server's and the web app's tests; tests that need Docker are skipped with a notice when the engine is not running. The assistant is tested with a scripted fake model, so no key is needed. `npm run verify-challenges` proves that each challenge's solution passes its tests, that each bug in its pool breaks exactly the tests it declares without breaking the type check, and that bugs drawn together never interfere (it takes several minutes; `-- --challenge <id>` checks one challenge). `docs/authoring-bugs.md` explains how to add a bug.

With `npm run dev` running and a key set, `node scripts/assistant-live-check.mjs` checks the assistant against the real model: answers cite real files, it hints instead of fixing, it cannot read outside the workspace, current-file mode makes no tool calls, a used-up budget refuses prompts, and steering works. It spends about 15 prompts on your key.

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
