# Rehearse

Rehearse is a practice environment for AI-assisted coding interviews. It runs on your own computer, without an account and without limits, or as a public service that you open in the browser. You get a realistic multi-file repository with seeded bugs to fix or a feature to build in stages, a browser editor, and a sandboxed test runner that scores how many bugs you have fixed or stages you have passed.

What is in it:

- **Five bug-fix challenges**, each drawing six bugs from its pool: a movie watchlist, an issue tracker, a loan service, a community board and event booking. You play each one in the tech stack you choose: Express (TypeScript), Django or Spring Boot. It is the same service with the same tickets, API and tests in all three.
- **One staged challenge** in Python: a maze solver, built in five stages.
- **A terminal, a recorded session log and an optional read-only AI assistant** that you power with your own Gemini or Claude API key.
- **A report and a replay** of how you worked.

`PLAN.md` holds the design and the decisions behind it.

## Prerequisites

- Node 22 or newer
- A running Docker engine (Docker Desktop, OrbStack, or similar) with the `docker` command on your path (not for hosted mode, see below)
- On Linux, a C++ compiler, `make` and Python, because the terminal uses the native module `node-pty` (macOS and Windows use its prebuilt binaries)

## Setup

```bash
npm install
```

```bash
npm run setup
```

`npm run setup` runs once. It builds the `interview-sandbox` image (about 950 MB, from `node:22-bookworm-slim`, with Node, Python and Java) and installs the packages of each version of a challenge into a Docker volume (`lab-deps-<challenge>`): npm packages for Express, a Python virtual environment for Django, and a Maven repository (about 110 MB) for Spring Boot. Versions with the same packages copy them from each other, so each set is downloaded once. This is the only step that uses the network; attempts run with networking disabled. Run it again after a challenge's dependencies change or after updating this project; the app tells you when the sandbox image is out of date. It does nothing when everything is current.

## Run

```bash
npm run dev
```

Then open http://127.0.0.1:5173/app for the app; http://127.0.0.1:5173 is the landing page (the static files in `site/`). Both start dark; the button in the top bar switches to light. The API server listens on 127.0.0.1:4310 only (override with `API_PORT`).

## Local and hosted mode

There are two modes, and they never mix. They share no rounds, and one is never used in place of the other.

| | Local | Hosted |
|---|---|---|
| Start with | `npm run dev` | `npm run dev:hosted` |
| Code runs in | Docker on this computer | a cloud sandbox at [E2B](https://e2b.dev) |
| Needs | Docker | accounts at E2B, a Postgres service and GitHub, no Docker |
| Sign-in | none | with GitHub |
| Rounds are kept in | `attempts/` | the database (`attempts-hosted/` holds working copies) |
| AI keys | in `.env` or a file in your home folder | each account saves its own, encrypted in the database; the keys in `.env` are not used |

The public service is hosted mode on a server, online since 31 December 2026: free, with sign-ups open to everybody and the limits below. You can also run hosted mode yourself, as described here. The server then listens on this computer only, unless `PUBLIC_SERVICE` is on.

### Set up hosted mode

You need three accounts of your own. All three have a free plan that is enough to try it, without a payment card. Copy `.env.example` to `.env` and put the values under "Hosted mode":

1. **E2B** runs the code. Make a key at https://e2b.dev/dashboard: `E2B_API_KEY`.
2. **A Postgres database** keeps accounts and rounds, for example at https://neon.tech. Copy its address with connection pooling switched off: `DATABASE_URL`.
3. **GitHub** signs people in. Register an OAuth app at https://github.com/settings/developers with the homepage `http://localhost:5173` and the callback `http://localhost:5173/api/auth/callback/github`: `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
4. **A secret of your own** protects sign-ins and saved AI keys: `REHEARSE_SECRET`. This makes one:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

5. **Sign-ups** are closed at first, so that nobody makes an account by surprise. Set `SIGN_UPS=open` to make your own; you can close them again afterwards, and people who have an account can still sign in.

Keep the secret. When it changes, everybody has to sign in and save their AI keys again; no round is lost.

Then build the sandbox images and prepare the database. Do this once, and again after a challenge's packages or this project change. It changes nothing that is up to date:

```bash
npm run setup:hosted
```

```bash
npm run dev:hosted
```

Open http://localhost:5173/app and sign in with GitHub. If a setting is missing, the server stops and names it.

### Run it as a container

The container holds the server and the built page. It holds no secrets, no rounds and no Docker, and does not run as root. It is meant for a server on the internet, behind something that adds https:

```bash
docker build --platform linux/arm64 -t rehearse .
```

- [docs/hosting.md](docs/hosting.md) describes how the public service is put online at AWS, step by step, and how each change of `main` gets there by itself.
- Give it the settings of "Hosted mode" when it starts, with `PUBLIC_SERVICE=on` and the `https` address as `PUBLIC_URL`. It listens on port 4310.
- `/api/health/live` says whether it runs, without using the database.
- Give it 60 seconds to stop (`docker stop -t 60`). It finishes or interrupts what runs and stores everything. Open rounds go on with the next start, and the page connects again by itself.

### Accounts and rounds

- **My rounds**, under your name at the top right, lists your rounds. An open one can be continued on any computer that uses the same database, and an ended one shows its report.
- Another account cannot open your rounds, and is not told that they exist.
- Signing out does not end a round, so a timer goes on.
- For the assistant, save your own AI key in the assistant settings.
- **Delete a round** with the bin beside it in My rounds, once it has ended. It still counts as one of its day.
- **Delete your account** in the menu under your name. Everything of yours is removed at once, also an open round and its sandbox. Only the code that counts your rounds stays, for at most two days.
- Neon keeps a history of up to 6 hours, so the last copy of deleted data is gone after that.
- `/terms` and `/privacy` hold the terms of use and the privacy policy. [docs/stored-data.md](docs/stored-data.md) is the list the policy is written from.

### Limits

Hosted mode has limits, so that one person cannot use up what everybody shares. `.env.example` lists the settings.

| Limit | At first | When it is reached |
|---|---|---|
| Rounds per person and day | 2 | the start screen says when the next one can start |
| Open rounds per person | 1 | the start screen offers to continue or end it |
| Sandbox time per round | 3 hours | terminal and test runs stop; the round can be edited, finished and scored |
| Sandbox time of everybody per day | 20 hours | no new rounds until the next day; rounds in progress go on |
| Stored data per round | 20 MB | later versions of files are missing from the replay |
| Last day for new rounds (`ROUNDS_UNTIL`) | none | the start screen says it two weeks before; after it no round can start, and rounds in progress go on |
| Requests per minute | 600 per person, 60 per address without a sign-in | the answer says how long to wait |

A day is a day in UTC. A round that could not start does not count. Local mode has none of these limits.

**What is stored where:**

| Where | What |
|---|---|
| Database | your name, email address and GitHub ID; your rounds with their files, saved versions, session log, chat, results and reports; your AI key, encrypted; for two days, how many rounds you started, under a code |
| E2B | the files of an open round, until it ends |
| `attempts-hosted/` | working copies, which are made again when they are missing |
| Browser | a sign-in cookie for 7 days, which pages cannot read, and your choices such as the theme |

GitHub is asked only for your email address and your public profile. Its access key, your picture, your IP address and your browser are not stored. A round takes about 60 to 80 KB.

**What is sent to E2B:** the files of your round (the repository with its bugs, its tests and your changes), what you type in the terminal and what it prints, the lists of packages for the images, and labels with random IDs. **What is not:** your AI key, your chat with the assistant, the session log, the solutions and the descriptions of the bugs. The sandbox has no internet access and cannot be reached from outside.

**What it costs:** E2B gives a new account $100 of credit once, without a payment card. A sandbox costs about $0.13 for an hour of running, so a one-hour round with its test runs costs about $0.14. To save credit, a round that is not used for 10 minutes is paused, which costs nothing. Opening a file or pressing a key in the terminal continues it, with the programs that were running. In a long round the sandbox is refreshed after about 50 minutes, because the free plan allows no more than an hour at a time; this takes a second or two, and the terminal says so. E2B deletes a round that was paused for 7 days; it then goes on from the last saved versions of the files.

**When the credit ends**, E2B starts no more sandboxes for an account without a payment card, and bills nothing. Everybody plays on your E2B account, so this ends all rounds, also open ones; accounts, reports and replays stay. Set `ROUNDS_UNTIL` to a day before that, so that nobody is cut off in the middle of a round. Your choices are then:

- **Do nothing.** No new rounds start. This costs nothing at E2B.
- **Go on.** Add a payment card at E2B, set a monthly spending limit there, and remove `ROUNDS_UNTIL` or move it. With 20 shared hours a day (`LIMIT_SERVICE_HOURS_PER_DAY`), a month costs about $80 at most; fewer hours cost less.

At most 4 sandboxes run at once, and one place is kept for test runs. So three rounds can be in use at the same time. `CLOUD_MAX_SANDBOXES` changes the number.

## Round templates

The setup screen offers five round formats, each a JSON file in `templates/` (see `docs/templates.md`):

- **Bug-fix, open assistant**, **limited assistant** and **untrusted assistant**: 60 minutes, with the assistant's settings fixed by the round. These need a provider key. In the untrusted round the assistant may propose code, and some of its answers are subtly wrong on purpose; the report shows which ones and what you did with them.
- **Staged build**: 45 minutes on a staged challenge (Maze Solver), with the assistant's settings fixed by the round, so it needs a provider key too. A test run that passes everything so far unlocks the next stage: its task text appears in the task panel and its tests in the file tree.
- **Free practice**: no timer, on any challenge; the assistant is optional and every setting is yours.

A timed round shows a countdown in the top bar. When it reaches zero the server stops the round and finishes it (a final test run, then the explain step), even with the page closed.

## The AI assistant (optional)

The assistant answers questions about the repository and guides you with explanations and hints. It does not write the fixes or a stage's code: that is the practice. It can read, search and list files in your attempt's workspace and cannot change anything. It is off until you give it a key.

1. Get a key from at least one provider:
   - Gemini: Google AI Studio, https://aistudio.google.com/apikey
   - Claude: the Claude Console, https://platform.claude.com. There is no free tier: every request is billed to your Anthropic account.
2. Give the app the key in one of two ways:
   - In the app: open the assistant card on the challenge picker (or the settings icon in an attempt) and choose "Assistant settings", then paste the key in that provider's section and Save. Keys are stored in `~/.config/rehearse/credentials.json`, outside the repository, readable only by you. Remove one from the same screen; the other provider's key is not touched. In hosted mode the same screen saves the key encrypted in your account.
   - In `.env`: copy `.env.example` to `.env` and set `GEMINI_API_KEY=` or `ANTHROPIC_API_KEY=`. A key set this way takes precedence for its provider and cannot be changed from the screen. This is for local mode only. Restart `npm run dev` after editing `.env`.
3. Pick a round. In free practice, switch "AI assistant" on and choose the starting provider (when both have a key; the default is `ASSISTANT_PROVIDER`), what it can see (full repository or current file only), the model (strong or weak) and the message budget (10, 20, 40 or no limit); the other rounds fix these for you. With both keys saved you can switch provider, and model, for each prompt from the chat; the conversation carries over.

During the attempt the chat shows what it can see, a model menu (you can switch model for the next prompt; the report lists which model gave each reply), the tokens used against the attempt's cap, and how full the model's context window was on the last reply.

`.env.example` also lists the optional settings:

| Variable | What it sets | Default |
|---|---|---|
| `GEMINI_API_KEY` | Gemini key (Google AI Studio) | none |
| `ANTHROPIC_API_KEY` | Claude key (Claude Console); every request is billed to your Anthropic account | none |
| `ASSISTANT_PROVIDER` | Provider for a new attempt when both have a key: `gemini` or `claude` | `gemini` |
| `GEMINI_MODEL_STRONG`, `GEMINI_MODEL_WEAK` | Gemini's model for each tier | `gemini-4-hydrogen`, `gemini-3.5-flash-lite` |
| `CLAUDE_MODEL_STRONG`, `CLAUDE_MODEL_WEAK` | Claude's model for each tier | `claude-sonnet-5-5`, `claude-haiku-5-5` |
| `GEMINI_CONTEXT_WINDOW`, `CLAUDE_CONTEXT_WINDOW` | Each model's context window in tokens, for the chat's context meter | 1,048,576 and 1,000,000 |
| `CLAUDE_EFFORT` | How much Claude thinks: `low`, `medium` or `high` | `low` |
| `ASSISTANT_TIER` | Tier selected for a new attempt: `strong` or `weak` | `strong` |
| `ASSISTANT_MESSAGE_BUDGET` | Messages per attempt | 20 |
| `ASSISTANT_TOKEN_CAP` | Tokens per attempt (approximate: checked after each step of a reply) | 500,000 |
| `REHEARSE_CREDENTIALS_FILE` | Where keys saved from the settings screen are kept | `~/.config/rehearse/credentials.json` |

Before Claude was added, the Gemini model settings were called `ASSISTANT_MODEL_STRONG`, `ASSISTANT_MODEL_WEAK` and `ASSISTANT_CONTEXT_WINDOW`. Those names still work for Gemini, and the server prints a warning naming the new one.

What leaves your machine: with the assistant on, your prompts, the open file or selection and the files the assistant reads are sent to the provider you chose (Google or Anthropic) through your key. The key stays on the server; it is not sent to the browser or written to the attempt folder, the session log or error messages. Hosted mode also sends the files of a round to E2B and keeps rounds in the database, as described above. Asking for a written narrative of a report also sends its scores, your explanations with the reference fixes, and a summary of that session's log, including your prompts and terminal commands, but no files. In local mode, with the assistant off and no narrative asked for, nothing is sent anywhere.

## How scoring stays honest

- Run Tests does not run in your terminal's sandbox. It copies your workspace, replaces the tests and test configuration with the originals, and runs that copy in a fresh sandbox.
- So editing, deleting or adding test files never changes the score, and your own edits to tests are left alone. Use the terminal to run your edited tests.
- The session log (`meta/events.jsonl`) records saves, pastes, test runs and terminal commands, and with the assistant on, your prompts, its replies and whether a paste matched a code block from a reply (the pasted text is not stored). The report reads it.

## Replay

Once an attempt has ended, the server can rebuild it step by step from its session log: a timeline (`GET /api/attempts/:id/replay`), the files changed at a step (`/replay/files?at=N`) and one file's content then (`/replay/file?at=N&path=P`). A file's content at a step comes from the latest save or test run before it, so edits made in the terminal appear at the next test run. The report response (`/report`) also carries `links` from each scored area, suggestion and ticket to the events behind them; they are not stored in the saved report. See `PLAN.md` section 9.

In the app, open a finished attempt's report and choose **Replay**, or **Show in replay** beside a piece of feedback. Step with the arrow keys (Home and End jump to the ends); the step stays in the address, so a reload or a shared link on the same machine opens it again.

## Narrative

On a finished report, **Write the narrative** asks a model to describe the session: an overview and a paragraph per scored area, with citations that open the replay at that moment. It also judges each explanation you gave (right, partly right or not right, and why) against the reference fix. It needs a saved API key, costs one call each time, and does not change any score. It is saved as `meta/narrative.md` in the attempt's folder, or in the database in hosted mode.

## Checks

```bash
npm test
```

```bash
npm run verify-challenges
```

`npm test` runs the server's and the web app's tests; tests that need Docker are skipped with a notice when the engine is not running. The assistant is tested with a scripted fake model, so no key is needed. `npm run verify-challenges` proves that each challenge's solution passes its tests, that each bug in its pool breaks exactly the tests it declares without breaking the type check, and that bugs drawn together never interfere; for a staged challenge, that each stage's reference code passes every stage up to it and fails the next (it can take more than an hour for every version; `-- --problem <id>` checks one problem in all its stacks, `-- --challenge <id>` one version). `npm run compare-versions -- <problem>` sends the same requests to a problem's versions and compares the answers. `docs/authoring-bugs.md` explains how to add a bug, and `docs/authoring-stages.md` how to write a staged challenge.

The type checks and `npm test` also run at GitHub for every change of `main`, before it goes online (`.github/workflows/check.yml`).

Accounts and the database are tested inside the test process, with a stand-in for GitHub. The tests that use the real E2B and the real database are skipped unless you ask for them, because they use some of your credit (a few cents). They need `E2B_API_KEY` and `DATABASE_URL` in `.env`, and Docker for comparing the scores of both modes. In the database they use a schema of their own and remove it afterwards. In a macOS or Linux shell, in `server/`:

```bash
NEON_LIVE_TEST=1 E2B_LIVE_TEST=1 npx vitest run live
```

Among them are the attacks of `PLAN.md` section 14 in hosted mode, made by a second account (`e2bIntegrity.live.test.ts`).

With `npm run dev` running and a key set, `node scripts/assistant-live-check.mjs` checks the assistant against the real model: answers cite real files, it hints instead of fixing, it cannot read outside the workspace, current-file mode makes no tool calls, a used-up budget refuses prompts, and steering works. It spends about 15 prompts on your key.

## Layout

| Path | What it is |
|---|---|
| `web/` | Browser interface (Vite, React, Monaco) |
| `server/` | API server (Express) |
| `sandbox/` | Image that runs challenge code |
| `challenges/<id>/` | A challenge in one tech stack: `solution/`, `bugs/` or `stages/`, task text. `movie-watchlist-django` is the Django version of `movie-watchlist` |
| `attempts/<id>/`, `attempts-hosted/<id>/` | One practice attempt of local or hosted mode (not committed): `workspace/` is what you edit, `baseline/` is the untouched starting copy, `meta/` holds the session log, snapshots, run results and what the terminals printed. In hosted mode these are in the database instead |
| `docs/findings/` | Results of the assumption checks behind the design |
| `openspec/` | Specs and change history |
