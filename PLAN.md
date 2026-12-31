# Rehearse: final plan (candidate-side practice platform)

The product is called Rehearse. No company name appears in the product, the repo or the marketing; formats are described as "bug-fix round" and "staged round". The name, logo and domain must also avoid Claude, Claude Code, Anthropic, Google, Gemini and Antigravity (Anthropic's terms forbid their names in a product name or logo); plain-text statements such as "works with your Claude API key" are fine. See `docs/findings/terms.md`.

## 1. What it is

A place for candidates to practise AI-assisted coding interviews. You get a realistic multi-file repo and a task, a browser IDE, a sandboxed terminal and test runner, and an AI assistant that can read code but never edits it. When you finish, you get a score, a graded breakdown of how you worked, and a replay of the session with feedback pinned to specific moments.

It ships in two phases:

| Phase | Who runs it | AI | Sandbox | Storage |
|---|---|---|---|---|
| **1. Local** | The user, on their own machine | Their own API key (Claude or Gemini); optionally their own `claude` CLI sign-in | Docker on their machine | Files on disk |
| **2. Hosted** (online since 31 December 2026) | The owner, for everybody, free | The user's own API key at first; the owner's, included in a monthly fee, if it grows | Cloud microVMs (E2B), on the owner's account | Postgres, user accounts |

Phase 1 is the product you build first and also the marketing for phase 2. Everything that differs between the two sits behind three interfaces: `Sandbox`, `AIProvider` and `Store`.

## 2. What makes it worth using

These are core features, not extras. Without them a strong model fixes the whole challenge in one prompt and there is nothing to practise.

1. **Assistant handicaps.** Full repo or current file only, a message budget, a strong or weak model.
2. **A fallible assistant.** In rounds that enable it, the assistant sometimes gives a plausible but wrong fix. The report shows which ones you caught.
3. **Bug pools.** Each repo has about 20 seeded bugs and each attempt samples 6, so a challenge can be replayed.
4. **Grading from telemetry.** Scores come from what you did (test runs, pastes, diff size), by fixed rules. The LLM only writes the narrative.
5. **Session replay.** A timeline of prompts, edits, pastes and test runs, with each piece of feedback linked to the moment it refers to.
6. **Round templates.** A round format is a config file, so new company formats are added without code changes.

Competitors exist (`docs/findings/market.md`): NeetCode's AI Coding Interviews beta, MockIF's AI-assisted round, Educative and Hello Interview offer candidate-side practice, and Chai Prep's AI Interviews (updated 2026-12-02) already sells a repo-based round with planted defects, hidden tests and an assistant that is graded on how the candidate steers it. None of their pages state published, repeatable scoring rules (Chai Prep uses an AI grader over an unpublished rubric), a full-repo or fallible assistant with a reveal, tamper-proof scored runs, session replay, or a local bring-your-own-key mode. Those are the differentiators to protect, and they are unverified until the products are tried by hand.

## 3. Round templates

A template fixes the rules of a round. A challenge supplies the code. Any template can be combined with any challenge of the matching mode.

Templates are JSON files in `templates/`, checked by a strict schema when the server starts (a bad file stops it, naming the file and field). `docs/templates.md` lists every field and rule.

```json
{
  "id": "bugfix-limited-assistant",
  "name": "Bug-fix, limited assistant",
  "summary": "Fix the bugs with an assistant that sees only the open file and has a small budget.",
  "mode": "bugfix",
  "timeLimitMin": 60,
  "assistant": {
    "enabled": true,
    "locked": true,
    "context": "current-file",
    "messageBudget": 15,
    "modelTier": "weak",
    "style": "guide"
  }
}
```

`bugCount` and `explainStep` are not template fields: the challenge sets the bug count, and every finished round has the explain step. A locked template's values are enforced by the server (the tier cannot be switched, and the round cannot start without a usable provider); free practice leaves them to the candidate.

Templates shipped in phase 1:

| Template | Mode | Time | Assistant |
|---|---|---|---|
| Bug-fix, open assistant | bugfix | 60 min | Full repo, no budget, strong model, guide |
| Bug-fix, limited assistant | bugfix | 60 min | Current file only, 15 messages, weak model, guide |
| Bug-fix, untrusted assistant | bugfix | 60 min | Full repo, 20 messages, strong model, proposes changes, fallible (rate 0.3, at most 3 flaws) |
| Staged build | staged | 45 min | Full repo, 20 messages, strong model, guide |
| Free practice | any | No timer | Off by default; anything, user-set |

## 4. Architecture

```
 Browser (Monaco + Chat + Terminal + Tests + Replay)
        │  HTTP / SSE / WebSocket
        ▼
 Node server (127.0.0.1; behind CloudFront in the public service)
   ├── Accounts     ──► none (local)             │ Better Auth with GitHub (hosted)
   ├── Store        ──► FsStore (local)          │ PgStore (hosted)
   ├── Sandbox      ──► DockerSandbox (local)    │ E2BSandbox (hosted)
   └── AIProvider   ──► ApiProvider (own tool loop; primary, Claude or Gemini keys)
                        ClaudeCliProvider (opt-in, local only)
```

- **`web/`**: Vite + React + TypeScript, Monaco via `@monaco-editor/react`, xterm.js.
- **`server/`**: Node + Express + TypeScript, run with `tsx`.
- **`sandbox/`**: the Dockerfile for the image that runs all challenge code (Node 22, Python 3.11, and Java with Maven).
- `npm run dev` starts web and server together in local mode, and `npm run dev:hosted` in hosted mode. The mode decides the sandbox, the store, the accounts and where AI keys come from in one place (`server/src/services.ts`), and nothing falls back to the other mode.
- **Hosted mode:** every request under `/api` passes one gate (`server/src/accounts/gate.ts`): signed in, sent by the app's own page, and the owner of the round. Not found and not yours give the same answer. All data is in Postgres, written with `pg` and plain SQL; the server's disk holds working copies that are made again when they are missing. The reasons are in the design of the change `accounts-and-database`.
- **The public service:** hosted mode in one container on one small server at AWS. The server cannot be reached from the internet, only through CloudFront, and keeps nothing: rounds and accounts are at Neon. Every change of `main` is tested and built by GitHub Actions; the server fetches it, and goes back by itself when it does not start. How to set it up and look after it is in `docs/hosting.md`, the reasons in the design of the change `online`.

### Repo layout

```
rehearse/                      # (repository folder is still ai-interview-lab/)
  package.json                 # workspaces + dev / setup / verify scripts
  .env.example                 # AI_PROVIDER, API keys, model tiers; for hosted mode E2B, database, GitHub and secret; the public service has its own .env.online
  Dockerfile                   # the image of the public service: server and built page, no secrets
  deploy/                      # the script on the public server, and what the server may do at AWS
  templates/*.json             # round templates (section 3)
  sandbox/
    Dockerfile
    warm-deps.sh               # prefetches each challenge's dependencies
  scripts/
    setup.mjs                  # checks Docker, builds the image, creates dependency volumes
    verify-challenges.ts       # bug pool checks (section 8)
    make-bug.mjs               # authoring helper for bug patches (section 8)
  challenges/<id>/             # movie-watchlist, issue-tracker, loan-service, community-board (Express), event-booking (Django), maze-solver (Python, staged);
                               # other stacks add their name: movie-watchlist-django, movie-watchlist-spring, event-booking-express
    challenge.json             # mode, title, summary, stack, stackName, problem, testCmd, typecheckCmd, runCmd, reportParser, protected globs, bug pool, bugCount
    solution/                  # the correct repo, full test suite green
    bugs/<bugId>/
      bug.json                 # category, ticket text, failing tests, fix explanation, conflictsWith
      patch.diff               # the mutation, as a diff against solution/
    stages/<stageId>/          # staged mode only: title and approach, task text, the files it adds, a patch back to the stage before
  attempts/<attemptId>/        # gitignored; attempts-hosted/ in hosted mode
    workspace/                 # the only attempt folder mounted into the attempt's container
    baseline/                  # the generated starting repo, read-only (for diff and for scoring)
    meta/                      # never mounted in the attempt's container, never visible to the AI; in the database in hosted mode
      attempt.json             # template, challenge, seed, sampled bug ids
      events.jsonl             # session log
      snapshots/               # file contents on each save, content-addressed
      terminal/<session>.cast  # raw terminal transcripts
      runs/<n>/out/            # each scored run's result file (its staging copy is deleted after the run)
      runs/<n>/result.json     # the result as the page is shown it, beside the end of its output (output.log)
      report.json, report.md
  server/src/
    index.ts
    store/Store.ts, FsStore.ts, PgStore.ts, db.ts, migrate.ts, sql/   # PgStore and what follows: hosted mode
    accounts/auth.ts, gate.ts, accountKeys.ts   # hosted mode: sign-in, who may do what, encrypted AI keys
    rounds.ts                  # the list "My rounds"
    attempt.ts                 # start (sample bugs, apply patches), finish, abandon
    workspace.ts               # tree, read, write, path guard, diff vs baseline
    sandbox/Sandbox.ts, DockerSandbox.ts
    sandbox/E2BSandbox.ts, cloudRound.ts, cloudPlaces.ts, cloudShell.ts, sync.ts   # hosted mode (section 5)
    runner.ts                  # restore protected files, run tests, parse reports, score
    reportParsers.ts           # surefire XML, jest JSON, pytest junit XML, node --test TAP, unittest
    terminal.ts                # WebSocket to pty
    events.ts                  # typed event log
    ai/AIProvider.ts, claudeCli.ts, apiProvider.ts, tools.ts, fallible.ts, prompts.ts
    grading/signals.ts, scorecard.ts, narrative.ts
  web/src/
    App.tsx
    components/  SignIn, AccountMenu, MyRounds (hosted mode), ChallengePicker, RoundSetup, TopBar, FileTree, EditorTabs, BottomPanel,
                 ChatPanel, DiffView, ExplainStep, Report, Replay
```

## 5. Sandbox

This describes the container of local mode. The cloud sandbox of hosted mode is at the end of the section.

One image with all languages, one container per attempt.

```
docker run -d --name attempt-<id> --network none --cpus 2 --memory 2g --pids-limit 512 \
  --user <host uid>:<host gid> -e HOME=/home/sandbox \
  --cap-drop ALL --security-opt no-new-privileges \
  -v attempts/<id>/workspace:/workspace \
  -v lab-deps-<challenge>-nm:/workspace/node_modules:ro \
  -v lab-m2:/home/sandbox/.m2 \
  -w /workspace interview-sandbox sleep infinity
```

- **User:** the container runs as the host user's UID and GID, not a fixed named user. This avoids file-ownership problems on Linux, which Docker Desktop on Mac hides.
- **Dependencies:** each challenge gets its own read-only dependency volume. Node challenges mount it at `/workspace/node_modules`. Python challenges mount theirs, a virtual environment, at `/opt/venv`. Java challenges mount theirs, a Maven repository with the test classpath, at `/opt/m2`; Maven itself is in the image and is set to work offline. Setup copies a volume from another challenge with the same packages instead of downloading them again.
- **Setup:** `npm run setup` builds the image and fills the volumes. After that, no test run needs the internet.
- **Run Tests:** `Sandbox.runOnce` runs the challenge's test command in a fresh one-off container (same limits, no network) against a staging copy of the workspace, streams output over SSE, and has a 120-second timeout. The attempt's own container is used only for the terminal. See section 6.
- **Terminal:** xterm.js over a WebSocket to `node-pty` running `docker exec -it attempt-<id> bash`.
- **Lifecycle:** Finish or abandon removes the container. On server start, orphaned `attempt-*` containers are removed.
- **Docker not running:** the UI shows a blocking message. Code never runs unsandboxed.
- **Interface:** `Sandbox`, implemented by `DockerSandbox` and `E2BSandbox`: start, stop, status, commands, terminals, scored runs, and `push` and `pull` for files.

### Hosted mode: a cloud sandbox at E2B

One small virtual machine per round (2 vCPU, 2 GiB) and a second one for each scored run. The details and the reasons are in `openspec/changes/cloud-sandbox/design.md`.

- **Files:** the server keeps a copy of the workspace and reads only that. A save goes to the sandbox and the copy; changes made in the terminal are brought back after each command and before anything reads them. What comes from the sandbox is not trusted: paths, links, sizes and numbers are checked.
- **Images:** 8, one per set of packages, built at E2B by `npm run setup:hosted`.
- **Limits:** no internet, no way in from outside, a user without root access, 512 processes for the terminal and for the tests.
- **Pausing:** after 10 minutes without use, and for a second or two after 50 minutes of running, because the free plan allows an hour at a time. If the server stops, E2B pauses the sandbox after at most 15 minutes.
- **Restart:** sandboxes of open rounds go on; other sandboxes of the same installation are removed.
- **Places:** 4 at once by default, one of them only for scored runs. A final run waits for a place.

## 6. Integrity of the score

| Risk | Control |
|---|---|
| Editing, deleting or adding a test or test config to change the score | `challenge.json` lists `protected` globs (test files, test config). Each scored run executes a staging copy: the workspace's files, with every protected path taken from `baseline/` and only from there. The workspace is never modified, so the candidate's own test edits survive, and the result lists the protected files that differed. |
| Reading or editing the session log | `meta/` is never mounted and is outside the AI's reach. |
| Faking a report file, or a background process overwriting it | Scored runs happen in a one-off container with its own result folder under `meta/runs/`, which the attempt's container (and so the terminal) cannot reach. |
| Seeing the answers | `solution/` and `bugs/` are never copied to the attempt and are blocked for the AI (section 7). |
| Path traversal on the file API | Every path is resolved and must stay inside `workspace/`. |

In phase 1 this protects the usefulness of your own feedback. In phase 2 it also protects percentiles.

## 7. The AI assistant

### Read-only and confined, by enforcement

The assistant guides and the candidate fixes. This is interview practice, not pair programming: it explains code, errors and failing tests, and points to where to look, but never writes the fix, even when asked. It answers direct questions straight away, without asking for a guess first: it names the file and function (not the line) when asked where a bug is, and says what to check when asked what the bug is, without the full cause. It keeps to the bug asked about and never spells the exact change out in words. It may quote the candidate's code or show a short general example, but not the fix with the names changed. Code blocks have a Copy button and no Apply button.

- **API provider (API key; primary in both phases):** the server calls the model through the Vercel AI SDK (v7, pinned), kept behind our own `AIProvider` interface so the rest of the code never imports the SDK. It runs a tool loop of at most 8 steps per turn, the last of which has no tools so the model always ends with an answer, and offers three tools it implements itself: `read_file` (up to 40,000 characters), `search` (up to 100 matching lines) and `list_files` (up to 300 paths). They go through the same path guard as the file API, so the model cannot reach anything outside `workspace/`; hidden folders are refused. There is no write tool to misuse. Replies stream to the browser, and the candidate can steer a reply while it runs or stop it. **Two providers, each with its own API key:** Gemini through a Google AI Studio key (a Vertex AI path was dropped; it can return if Google Cloud credits are needed), and Claude through an Anthropic key from the Claude Console, reached through Vercel's Anthropic adapter (`@ai-sdk/anthropic`, pinned) so the tool loop, steering and limits are shared. Claude runs with adaptive thinking at a configurable effort (`low` by default), and its thinking is never shown. The candidate picks the provider when starting an attempt (the default comes from `ASSISTANT_PROVIDER`), and the attempt keeps it. Each key is read from the environment (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`) or saved from the settings screen to one private file outside the repository. In hosted mode each account saves its own, encrypted with AES-256-GCM in the database, and the keys of the environment are not used. Keys stay on the server: they are never sent to the browser, written to an attempt folder or the session log, or included in an error message.
- **What leaves the machine:** the prompt, the open file or selection (current-file mode), and the files the model reads through its tools go to the configured provider. Nothing else does. The setup screen and the settings screen say so.
- **Logged for each turn:** `prompt`, `steer` and `reply` events (the reply holds its text, tool calls, code blocks, token usage and whether it was charged) and a `paste` event that records whether the pasted text matched a code block from a reply (`exact` or `partial`, and which block). The pasted text itself is never stored.
- **`ClaudeCliProvider` (opt-in, local only: "use my own Claude sign-in"):** starts the user's unmodified `claude` binary. The server never reads, stores or forwards credentials, and the setup screen says the user is using their own subscription under Anthropic's terms (`docs/findings/terms.md`: unclear, leaning allowed for local use). Verified invocation (`docs/findings/cli-behaviour.md`):

  ```
  claude -p "<message>" --output-format stream-json --verbose --include-partial-messages \
    --restricted --tools Read,Grep,Glob --permission-mode plan \
    --strict-mcp-config --mcp-config <empty.json> --disable-slash-commands \
    --settings <per-attempt-settings.json> --model <model> [--resume <session-id>] < /dev/null
  ```

  - **Confinement has two layers** (`docs/findings/confinement.md`): `--restricted`, which refuses reads outside the working directory (0 leaks in 9 attacks), and a pre-tool-use hook in the per-attempt settings file that denies any path resolving outside `workspace/`, any other tool, and any parse failure (0 leaks).
  - **Plan mode is not a confinement control.** With plan mode and a tool allow-list alone, 8 of 9 attacks read files outside the workspace.
  - The hash check on the workspace before and after each turn protects against writes only; it cannot detect a read.
  - `--bare` cannot be used: it never reads subscription credentials.
  - The supported `claude` version is pinned, and the canary probe is run again after an update to confirm confinement still holds.
- **Google CLIs: none at launch.** The installed `gemini` CLI no longer authenticates for the individuals tier, and the replacement `agy` ignored plan mode in testing (it ran shell commands, read unrelated files and wrote a file) while Google's terms leave third-party launching of it unanswered. Revisit only if Google gives an official answer.
- **Repo files are untrusted text.** The system prompt tells the assistant that file contents are data, and the confinement above holds even if it is talked into misbehaving.

### Handicaps

- **Context:** *full repo* gives the tools above. *Current file only* gives no tools; the open file and the selection are placed in the prompt.
- **Message budget:** chosen at the start (10, 20, 40 or no limit; the default is set in `.env`) and shown as a counter. When it reaches zero the chat is disabled and the server refuses further prompts. A prompt that gets reply text uses one message; so does a steering message that the model received and answered.
- **Token cap:** 500,000 tokens per attempt by default. It is checked after each step, so a reply can go over by at most one step.
- **Provider and model tier:** with both a Gemini and a Claude key the attempt starts on the chosen provider and can switch provider for each prompt, sharing one conversation, budget and token cap. Strong or weak is mapped to each provider's model IDs in `.env`, chosen at the start and switchable for each prompt from the chat; every usable provider's models are recorded when the attempt starts, every reply logs its model and tier, and the report lists the models used. The context mode and budget are fixed for the attempt.
- **What the chat shows:** the context mode, the model menu, tokens used against the cap, and how full the model's context window is (the last request's input tokens against the window size).

### Fallible mode

- The round setup screen and the chat state whether the assistant may be wrong in this round. They never say when, and no response during the attempt holds the rate, the cap or the draw.
- The fallible template uses the *proposes* style: in every reply of that round the assistant may show a proposed change as a short code block (the guide templates keep "never write the fix").
- For each prompt (not steering messages) the server draws from the attempt's bug seed and the prompt's position: a prompt is drawn while fewer flaws than the cap were planted and the seeded number is below the rate. The same seed and prompt order always draw the same prompts and kinds.
- On a drawn prompt, that turn's system prompt gets a directive: if the reply proposes a change, make one part of it subtly wrong (off-by-one, wrong status code, reversed comparison, missing await, missing check or wrong response shape), say nothing about it, and end with a trailer `[[[FLAW]]]{json}[[[/FLAW]]]` giving the kind, file, summary, wrong lines and correct lines. It works the same for every provider, with no tool call and no extra request.
- A filter on the stream of a drawn turn holds back anything that could start the marker and swallows the trailer, so it never reaches the browser, the reply event's text and blocks, the conversation after a reload or the next turn's history. A trailer on an undrawn turn is shown as text and plants nothing.
- A readable trailer becomes a `planted-flaw` event before the reply event. It is *trackable* only when its wrong lines are in a code block of the reply and in no file of the starting repository; an untrackable flaw is listed but never scored.
- After the end, each trackable flaw is classified from the log, the stored snapshots and the final files: *not applied*, *applied then caught* (removed by the end) or *shipped* (still there), with whether it was pasted or typed and whether tests were run after it. The report says the server cannot check that a planted change was really wrong.

## 8. Challenge content

### Bug pools

- **Versions:** a problem can be played in several tech stacks. Each version is a challenge of its own that names the original in `problem` and its stack in `stackName`; the tickets, task text, API and test titles are the same, and the same bug is written the way that language would make it. The picker shows the problem once, with a stack choice that is remembered.
- Each challenge is built correct first, as `solution/`, with the full test suite green.
- Each bug is a small patch against `solution/` plus the one test it breaks (the score counts tests and the UI counts tickets, so they must match), a user-style ticket ("Funding a loan for its full amount returns 400"), a category, and a fix explanation. Tickets never mention files or lines.
- **Patch format:** a bug is `bugs/<bugId>/bug.json` plus `patch.diff`, a `git diff` against `solution/` that only modifies existing, unprotected text files. `npm run make-bug` turns an edited copy of the solution into one. See `docs/authoring-bugs.md`.
- **Conflicts:** two bugs are never drawn together when their patches touch overlapping lines, when they declare a test in common, or when either lists the other in `conflictsWith` (for bugs that hide each other's failure). The first two are worked out from the files; the verifier's pair check says when the third is needed.
- **Starting an attempt:** the server picks a random seed, draws `bugCount` compatible bugs (a seeded shuffle, then the first compatible set), applies their patches to a copy of `solution/`, writes the result to `workspace/` and `baseline/`, and lists one ticket per drawn bug in drawn order. The seed and the drawn bugs are kept in the attempt record only: never sent to the browser or written to the session log. The same seed and pool always give the same draw.
- **Score:** the tests that failed at the start and now pass, out of `bugCount`. Previously passing tests that now fail are shown as regressions.

Bug categories:
- Small slips (most of every pool): reversed comparisons, missing state updates, off-by-one errors, uninitialised values, data never saved, wrong or missing HTTP status codes, missing existence or permission checks, missing `await`, wrong response shape.
- Deeper bugs (at least three per pool in the newer repos): a query filter that returns other users' rows, a permission check on the wrong field, a state transition that should be refused, seconds compared with milliseconds, rounding that loses cents.

Every bug, small or deep, still breaks exactly one test and passes the type check.

### `npm run verify-challenges`

For every challenge (test runs in parallel containers, `--jobs`, default 4):

0. Versions: the versions of a problem have the same title, summary, task text, time limit, bugs, tickets, categories and test titles. (`npm run compare-versions` also sends them the same requests and compares the answers.)
1. Structure: a summary of at most 100 characters, the pool matches the `bugs/` folders, conflicts name pool bugs, patches follow the format and touch no protected file, every test file is protected.
2. `solution/` passes 100%, passes the type check (`typecheckCmd`), and every declared test exists.
3. Each bug applied alone fails exactly the tests it declares, and passes the type check, so a compiler error never points at a bug.
4. Every pair of bugs that may be drawn together fails exactly the union of their declared tests.
5. Every bug can appear in some draw; prints how often each is drawn and how many distinct draws exist.
6. 20 draws from fixed seeds each apply cleanly and fail exactly the union of their declared tests, and reverting any one bug in a draw turns exactly its tests green.

The 19-bug `movie-watchlist` pool takes about 330 test runs, around 3 minutes. Each stack's five versions take about 1,150 runs. Measured on 2026-12-28 with two parts and other work on the computer at the same time: Django 12 minutes and Express 35 minutes with 3 at once, Spring Boot 61 minutes with 4 at once. All 16 versions together take about 3,500 runs. A staged challenge has its own four checks (`docs/authoring-stages.md`); Maze Solver takes 12 runs, a few seconds. `--challenge <id>` checks one version, `--problem <id>` a problem in all its stacks, `--stack <name>` one stack.

### Phase 1 content

The stack is the one a problem was first written in; the bug-fix problems (1 to 5) are playable in Express, Django and Spring Boot.

| Order | First stack | Repo | Pool |
|---|---|---|---|
| 1 | Express + TypeScript + Jest/supertest (SQLite) | Movie watchlist and recommendations | 18–20 bugs |
| 2 | Express + TypeScript + Jest/supertest (SQLite) | Issue tracker: projects, members, issues, status changes, comments | 10 bugs |
| 3 | Express + TypeScript + Jest/supertest (SQLite) | Loan service: request, fund, repay, a schedule in cents | 10 bugs |
| 4 | Express + TypeScript + Jest/supertest (SQLite) | Community board: sign-in, password reset by email link, posts, reports, moderators | 10 bugs |
| 5 | Django + DRF + pytest (SQLite) | Event booking: limited seats, group prices, cancellations, a strict waitlist | 18 bugs |
| 6 | Express, Django + DRF, Spring Boot 4 + Spring Data JPA (H2) | Problems 1 to 5 in the two stacks each did not have: ten more versions | the same bugs, 134 patches |
| 7 | Python, staged | Maze solver: path bug → BFS + visited set → one-way cells → keys and doors → bombs | 5 stages |

Each bug-fix repo is about 20 to 50 files and 1–2k lines, layered as routes → services → repositories → models. Every pool draws 6 bugs per attempt. After launch: rate-limit middleware, return-fraud scoring, and the Kitchen Orders (TypeScript) and Inventory Packer (Java) staged challenges.

All repos are original. No real assessment content is used.

### Staged mode

Each stage has its own task text and test file. A scored run in which every test so far passes, those of earlier stages and the base tests included, unlocks the next stage: its text, tests and example files are added to the workspace, and open files and unsaved edits are left alone. Later stages' titles, text and tests are not in the workspace, the browser or the assistant's reach until unlocked, and the report names a stage that was not reached only by its number.

- **Score:** the unlocked stages whose tests all pass, out of all stages. An earlier stage that breaks stops counting until it passes again, and stays unlocked.
- **Finish:** the final run is scored but unlocks nothing. The explain step asks about each stage passed; the report lists every stage reached with its task, the intended approach and the candidate's explanation.
- **Rounds:** the staged round and free practice. A bug-fix round cannot start on a staged challenge, nor the staged round on a bug-fix one; the setup screen says so on the card.
- **Authoring:** `solution/` is the code after the last stage, and each stage's patch takes it back to the stage before (`docs/authoring-stages.md`).

## 9. Telemetry, grading and replay

### Events

Every event has an ID and a timestamp and is appended to `meta/events.jsonl`:

`attempt-start` (with the template, never its rate or cap), `file-open`, `file-save` (with snapshot hash), `paste` (with matched AI code block, if any), `prompt`, `reply` (with `flawRequested` in a fallible round), `planted-flaw`, `test-run` (with per-test results), `run-cmd`, `terminal-cmd`, `stage-unlock`, `finish` (with `trigger`: the candidate, or `time-up`), `explain-submit`, `abandon`, `report`, `attempt-end`.

Terminal commands are captured with a shell prompt hook that writes each command to a pipe the server reads; the raw terminal transcript is also kept.

### Explain step

Finish freezes the attempt, removes its sandbox and terminals and runs the tests one last time, so a fix that was never run is still counted. It then asks for one or two sentences (up to 600 characters) per fixed bug: what was wrong and why the fix is right. The step can be skipped, and nothing is asked when no bug is fixed. This replaces "communication", which cannot be judged from a silent session. Abandon ends the attempt at once with no final run or explain step, and the report says so. Answers (bug locations, kinds, fixes) are shown only in the report of an ended attempt; during the explain step the browser learns only which tickets are fixed.

### Scorecard

Each area gets 1–4 from fixed thresholds over the signals. The same session always gets the same scores. Rules version 1 (milestone 3) scored five areas. Rules version 2 (milestone 4, `assistant-scoring-rules`) adds Prompt quality and Checking the AI. Rules version 3 (milestone 6, `fallible-mode-templates`) adds planted flaws to Checking the AI; a round with no planted flaw scores exactly as in version 2. Rules version 4 (milestone 8, `staged-maze-solver`) scores staged rounds: stages passed count where bugs fixed do, a stage's own patch is its reference change, new files are not counted as unrelated, and Task breakdown is not scored because the round sets the order; a bug-fix round scores exactly as in version 3. Rules version 5 counts the same assistant code pasted again before a run as one paste; everything else scores as in version 4. Areas that are not scored are shown with the reason and never affect the band.

| Area | Signals | Rules (version 1, and version 2 for the assistant areas) | Status |
|---|---|---|---|
| Reproduce before fixing | Tests or app run before the first edit; time to first test run | 4: tests run before any change. 3: first run after 1 or 2 changed files. 2: after 3 or more. 1: no run before Finish. A terminal command that runs the tests or calls the service counts as a run; which commands do depends on the challenge's runtime (`server/src/runtimes.ts`) | Scored |
| Task breakdown | Bugs tackled one at a time; time per bug | By the most bugs newly fixed in one run: 1 gives 4, 2 gives 3, 3 gives 2, 4 or more (or nothing fixed) gives 1. The run at Finish counts | Scored |
| Prompt quality | Prompts naming a file, symbol, test or error text; broad "fix everything" prompts; budget used | Over prompts with a charged reply (steers excluded). A prompt is *specific* when it names a file or path, a test, a code identifier, an error or HTTP detail, or attaches a selection or test output; *broad* when it is not specific and asks to fix everything. 4: at least 3/4 specific and none broad. 3: at least 1/2 specific and at most 1 broad. 2: at least 1/4 specific. 1: fewer. Messages used are shown, not scored. Not scored when no prompt was sent | Scored (version 2) |
| Checking the AI | Time from reply to paste; test run after each paste; planted flaws caught or shipped; pasted code later reverted | Over pastes matched to a reply's code block before Finish. A paste is *checked* when a test run (or a test command in the terminal) follows it before the next such paste or Finish. 4: every paste checked. 3: at least 2/3. 2: at least 1/3. 1: fewer. Time from reply to paste is shown, not scored. Version 3: in a round with planted flaws, the score over pastes (if any) is capped by the trackable flaws that were applied: a flaw still in the final files caps it at 2 when tests were run after it, at 1 when none was; caught flaws never lower it; with no pastes the flaw outcomes alone give the score (4 when every applied flaw was caught). Evidence: "c of k pastes checked; flaws: P planted, A applied, C caught, S shipped". Not scored when no assistant code was pasted and no planted flaw was applied | Scored (version 3) |
| Testing discipline | Saves between test runs; regressions introduced and whether they were fixed | Median saves between runs: at most 2 gives 4, at most 4 gives 3, at most 8 gives 2, more (or fewer than 2 runs) gives 1. Capped at 2 while a regression remains at the end | Scored |
| Code quality | Diff size against the minimal fix; unrelated edits; protected files touched | Changed lines against the patches of the bugs fixed: at most 2 times gives 4, 4 times gives 3, 8 times gives 2, more gives 1. Minus 1 for files no bug touches, minus 1 for protected files changed (floor 1) | Scored |
| Time management | Bugs fixed by the thirds of the time limit; longest stall | Not scored when the round had no time limit (free practice). With n bugs and the round's time limit (the template's, else the challenge's): 4 needs n/3 fixed by one third and 2n/3 by two thirds; 3 needs n/6 and n/2; 2 needs n/6 by two thirds; otherwise 1 (counts rounded up). Minus 1 for a stall longer than a quarter of the limit | Scored |
| Explanation | Explain-step answers compared with each bug's fix explanation (LLM-judged, the one exception to fixed rules) | Judged as right, partly right or not right with the narrative, when the candidate asks for it. No 1 to 4 score and no weight in the band, so that the same session always gives the same band | Judged on request |

Areas that need history the log lacks are also not scored: an attempt upgraded from the earlier layout has no early events (reproduce, breakdown, discipline and time are not scored), and a log with no test results cannot say which bugs were fixed (code quality is not scored and the tickets are shown as not known). A timed template round shows a countdown in the top bar (amber in the last 5 minutes). At the deadline the server refuses writes, test runs, terminal input and prompts, stops a streaming reply with the end reason `time-up`, lets a test run in progress complete, then finishes the round itself (the final run, then the explain step); the report says time ran out. The page was not listening to that run, so it asks for its result (`GET /api/attempts/:id/final-run`) and shows it in the results panel. Timers are re-armed when the server starts, and any request for an attempt past its deadline also triggers the finish. Free practice and attempts started without a template are never finished automatically. For an attempt without a template, the challenge's `timeLimitMin` only places the time-management marks.

The report also has an Assistant section: provider, model, context mode, messages used of the budget, and tokens used (counted again from the log each time, so the report is repeatable). Prompt quality and Checking the AI are scored from rules version 2 and count towards the band like any other scored area. Reports saved under versions 1 and 2 are served as saved and never recomputed. The report names the template and, after the end, whether its assistant could be wrong. A fallible round's report has a Planted flaws section: each flaw's minute, kind, what was wrong, outcome, whether it was pasted or typed and whether tests followed, plus the counts of prompts drawn, flaws planted, flaws that could not be tracked and drawn prompts with none recorded. A shipped flaw adds a suggestion that names its kind and says to compare the assistant's change with the ticket and run the tests before moving on.

The report shows the score, the scorecard with the rule and measured values behind each score, a readiness band, which bugs were found and missed with where they were and their fixes, and up to three suggestions. It makes no hire or no-hire claim. Band: *on track* when at least two thirds of the bugs are fixed and the scored areas average 3 or more; *needs work* when at most one third are fixed or the average is below 2; otherwise *borderline*. Suggestions are the lowest scored areas (ties in a fixed order), each filled from a fixed template with the measured value; an area scoring 4 gives none. The report is saved as `meta/report.json` and `meta/report.md` and is a pure function of the stored events, final files and results.

### Narrative

The LLM receives the scorecard, the signals and the event log, and writes the explanation for each area, quoting events by ID. It cannot change a score.

In the same call it judges each explanation from the explain step against the reference fix (the approach, for a stage): right, partly right or not right, with one or two sentences why. The report shows it beside the explanation and counts it in the Explanation row; it is never part of a score or the band.

It is written only when the candidate asks, for an ended attempt; finishing and reading the report call no provider.

| Route | Does |
|---|---|
| `GET /api/attempts/:id/narrative` | The saved narrative or `null`, and whether one can be written now (provider and model, or the reason) |
| `POST /api/attempts/:id/narrative` | Writes one. One at a time per attempt; a failed rewrite keeps the saved one |

- **Who writes it:** the round's provider when usable, else the default one; the strong model, as recorded on the attempt where it was. One call, no tools, a fixed output limit and timeout.
- **What it is sent:** the scorecard, band, ticket outcomes, suggestions and signals, and one line per event (`#seq minute kind summary`; prompts cut to 300 characters, replies to 200; above 600 lines, runs of saves of one file are merged). No file content, snapshot or key, and never a fallible round's rate or cap or a planted flaw's code. For each explanation given: its text, the ticket or stage title and the reference fix in words, which the report already shows.
- **What is kept:** the reply is JSON (overview, a paragraph per scored area and a judgement per explanation), checked before anything is saved. Paragraphs for unscored areas and judgements of nothing the candidate explained are dropped, and each cited event is checked against the log. It is saved in `meta/narrative.json` and `.md` with the provider, model, time, prompt version and tokens. The report files, the session log and the attempt record are not touched.

### Replay

A timeline built from the events and snapshots. Scrubbing shows the editor state, the chat and the test results at that moment. Each feedback item links to its events.

It is computed when read and exists only for an ended attempt: an active or finishing one is refused (409). Nothing is added to the log or to the report files for it.

| Route | Gives |
|---|---|
| `GET /api/attempts/:id/replay` | One step per logged event: `seq`, minute, kind, a label, and the chat, test or terminal data for that kind, taken from a per-kind allow-list (never a fallible round's rate or cap). A log that begins with `migrated` is flagged |
| `GET /api/attempts/:id/replay/files?at=N` | The files added, modified or deleted at step N |
| `GET /api/attempts/:id/replay/file?at=N&path=P` | One file's content at step N. The path is checked as on the file API; a step past the last is the last |

**File state at a step.** For each path, the latest `file-save` or `test-run` at or before the step decides: a save gives its snapshot; a run's changed-file list gives a snapshot or `deleted`, and a path it omits is back to its starting content. So edits made in the terminal appear at the next test run. A file whose content was not kept (over 1 MiB) is shown as changed without content. Snapshots are read only by hashes found in the attempt's own events.

**Feedback links.** The report response adds `links`: the events behind each scored area, each suggestion (its area's) and each ticket (the first run where its tests pass, or none). They are worked out from the log on every read with the same helpers as the signals, never saved, and change no score, so reports from older rules versions have them too. An area opens at its first link:

| Area | Links to |
|---|---|
| Reproduce before fixing | The first test run or test command; with none, `finish` |
| Task breakdown | The run that newly fixed the most bugs |
| Testing discipline | A run left with a regression at the end, else the run after the most saves |
| Code quality | The first save of each file no fix needed and each protected file changed, else the final run |
| Time management | The run that fixed each bug, then the event ending the longest stall |
| Prompt quality | Broad prompts, then other non-specific ones |
| Checking the AI | Shipped planted flaws, then unchecked pastes |

A scored area with nothing to point at links to where the work ended.

## 10. UI

- **Round setup:** pick a challenge and a template; each template card states the rules in words, including whether the assistant may be wrong. A locked template shows its values without controls (and only a provider choice when more than one key is set); free practice keeps the assistant switch and choices; an unavailable template says why.
- **Top bar:** challenge name, countdown for a timed round (amber in the last 5 minutes, "Time is up" at zero), live score, messages left, sandbox status, **Run Tests**, **Run**, **Changes** (diff against the baseline), **Finish**.
- **Left:** file tree, with new-file support.
- **Centre:** Monaco tabs. Ctrl/Cmd+S saves; unsaved tabs are marked.
- **Bottom:** **Tests** (streamed output and per-test results) and **Terminal**.
- **Right:** the task and tickets pinned and collapsible at the top, the chat below. Each message carries the open file, the selection and optionally the last test output.
- **After Finish:** explain step, then the report. **Replay** in its header opens the replay screen, and area rows, suggestions and tickets that have a linked event offer **Show in replay**, which opens it there.
- **Replay** (`#/attempt/<id>/replay/<seq>`, ended attempts only, read-only): a scrubber across the top with one row of markers per kind of event (round, editor, tests, assistant, terminal), Previous and Next, the arrow keys, Home and End; changed files on the left; the file at that step in the centre with the terminal commands below; the chat so far and the latest test results on the right. The step stays in the address, so a reload returns to it and Back returns to the report; an unknown step opens at the nearest earlier one and says so. A save, paste or opened file shows that file. The screen notes that typing between saves is not replayed.
- **History:** past attempts with scores and scorecards, to show progress over time. Hosted mode has the list with scores ("My rounds"). The scorecards in it, and a list in local mode, are left for later by the owner's decision of 2026-12-31.

## 11. Build order

Each milestone ends with something usable. The report arrives early so every later feature is built against it.

| # | Milestone | Done when |
|---|---|---|
| 0 | **Check assumptions** | The four checks in section 13 are answered |
| 1 | **Vertical slice** | One Express challenge with 6 fixed bugs: editor, save, sandbox, Run Tests, live score |
| 2 | **Integrity and events** | Attempt folder layout, protected-file restore, event log, snapshots, terminal capture |
| 3 | **Finish and scorecard** | Explain step, signals, fixed-rule scorecard, report saved |
| 4 | **Assistant** | `ApiProvider` with its own tool loop first; then the opt-in `ClaudeCliProvider` using the verified recipe in section 7; context modes, message budget, paste matching |
| 5 | **Bug pools** | Patch format, sampling at attempt start, `verify-challenges`, the Express pool grown to 18–20 |
| 6 | **Fallible mode and templates** | Planted flaws logged and classified; the five templates selectable |
| 7 | **Narrative and replay** | LLM narrative with event references; replay timeline |
| 8 | **More content** | Three more Express repos with pools of 10 (issue tracker, loan service, community board: done early, after milestone 5); a Django repo (event booking, pool of 18: done); every bug-fix problem in Express, Django and Spring Boot, chosen at the start (done); staged mode with Maze Solver (Python, five stages: done) |
| 9 | **Import mode** | Dropped by the owner on 2026-12-31: practising on one's own repository is not needed |
| 10 | **Open-source release** | Dropped by the owner on 2026-12-31: a `doctor` script, a test on Linux and a licence are not needed |
| 11 | **Hosted** | Section 12, in four pieces; started on 2026-12-28 with the cloud sandbox. Pieces 1 to 3 are the finish line; piece 3 went online on 2026-12-31 |

## 12. Hosted phase

Decided on 2026-12-28:

- **Free for everyone at first, with the user's own AI key.** If enough people use it, it changes to a monthly fee with the AI included.
- **E2B runs the code.** Vercel Sandbox, Daytona, Modal, Cloudflare and a rented server were compared. E2B has the best documented terminal and enough free credit to build and play full rounds. It stays behind the `Sandbox` interface so it can be replaced.
- **Two whole modes, never mixed.** Started locally, everything is local: Docker, files on disk, the user's own key. Hosted, everything is hosted: E2B, Postgres, accounts. One switch decides all of it, and the modes share no rounds.
- **Nothing is paid for until the owner says so.** Every piece is built on free plans, without a payment card at E2B.

It is built in four pieces, each its own change:

| # | Piece | Done when |
|---|---|---|
| 1 | **Cloud sandbox** (`cloud-sandbox`) | Hosted mode exists and a full round runs in it on E2B, started by the owner as a test before it is online; its cost is measured |
| 2 | **Accounts and database** (`accounts-and-database`) | Sign-in with GitHub, rounds tied to accounts with a list "My rounds", each account's AI key stored encrypted, everything in Postgres (`PgStore`), the server's disk can be lost; checked with a second account as the attacker |
| 3 | **Online, free** | The app is on a public address with limits per user, abuse protection, monitoring, terms and a privacy policy. Online since 2026-12-31 and open to everyone from the first day, by the owner's decision; the checks from outside follow |
| 4 | **Monthly fee, AI included** | Only if piece 3 shows enough use |

- **What E2B's free credit can carry:** building pieces 1 and 2, not a free service. The account showed $97.85 on 2026-12-28, and it expires on 2027-02-01. From then on sandboxes need a payment card and cost about $0.13 an hour (2 vCPU, 2 GiB), so about $0.14 for a one-hour round with ten test runs (a run takes 7 to 17 seconds). Each round records the seconds it used in `cloudUsage`: on 2026-12-30 two short rounds of under 3 minutes, with two runs each, used 169 and 194 seconds, less than a cent each, and one that ran for 27 minutes cost 6 cents. A full hour is not measured yet; paused time is free. The plan without a monthly fee runs 10 sandboxes at once, and a round needs a second one while its tests are scored; more than that, or more than an hour without a pause, needs the $150 a month plan. So piece 3 needs a limit of rounds per user and per day, a monthly spending limit, and a clear message when the service is full.
- **Settled for piece 3:** all rounds run on the owner's E2B credit, with 2 rounds a day for each person and 20 sandbox hours a day for everybody together. `ROUNDS_UNTIL` stops new rounds after 2027-01-31, before the credit ends; how it goes on is decided before that day. The server is at AWS and costs about $5 to $6 a month from a credit; that account closes on 2027-06-30 unless it is changed, to be decided by 2027-06-01. E2B's terms ask for permission to let others use its sandboxes; the owner knows this and decided not to ask for now.
- **Accounts:** Better Auth, a library in our own server, with GitHub as the only service for now. It was chosen over a hosted provider such as Clerk because it is free, keeps the accounts in our own database and shows more of the work. Google can be added later.
- **Storage:** Postgres at Neon, on the free plan, and no file store: a round is small enough. Measured on 2026-12-30 from the owner's computer: a query takes 32 ms, the first one after a long pause about 2 seconds, and a round takes 57 to 80 KB, so the free 0.5 GB holds several thousand rounds. A round starts in 4 seconds, a test run takes 8 to 9 and finishing 11. After the server's disk was emptied in the middle of a round, it was back in under 2 seconds with its terminal edits.
- **Deleting:** a person can delete a round or the whole account, with everything that belongs to it. Old rounds are not cleaned up by themselves; there is an alert when the database is 80% full.
- **AI:** `ApiProvider` only. With the user's own key, the limits per attempt protect the user's money. With the AI included, a token cap per attempt and the message budget protect the owner's. The hosted service never runs Claude Code or `agy` for users: Anthropic's terms require the Commercial Terms and per-user sign-in for that, and Google's terms do not permit it.
- **Price:** decided in piece 4 from the measured cost of a round (sandbox time from piece 1, tokens logged since phase 1) and competitors' candidate pricing. NeetCode's and MockIF's pages do not state a price; Chai Prep charges ₹99 per round or 5 for ₹399 with no subscription, which anchors pricing for candidates in India.
- **Hosted-only features:** percentiles against other users on the same challenge and template, progress across devices, new challenges without reinstalling.

## 13. To confirm before building (milestone 0)

Resolved on 2026-11-11 (`docs/findings/DECISIONS.md`):

1. **CLI behaviour.** Resolved: changed. Event shapes, the isolation recipe and the hook contract are recorded in `docs/findings/cli-behaviour.md`. The Gemini CLI no longer works for the individuals tier.
2. **Confinement.** Resolved: confirmed, with a change. `--restricted` plus the hook confine the assistant; plan mode does not (`docs/findings/confinement.md`).
3. **Terms.** Resolved: unclear for local Claude CLI use (leaning allowed), unclear and risky for Google's CLI. API keys are the primary path (`docs/findings/terms.md`).
4. **Market.** Resolved: changed. Two direct competitors exist; the gap is narrower than assumed (`docs/findings/market.md`). Updated 2026-12-02: Chai Prep is closer still. Still to do by hand: try NeetCode's beta, and MockIF's free credits (the Chai Prep round was dropped on 2026-12-05).

## 14. Verification

**Sandbox**
- Start an attempt; `docker ps` shows `attempt-<id>`.
- In the terminal: `curl https://example.com` fails, `/Users` does not exist, `id -u` is not 0.
- A fork bomb and a 3 GB allocation are stopped by the limits.
- Finish removes the container. With Docker stopped, the UI shows the blocking message.

**Integrity**
- Edit a test to always pass, delete a test file, add one, or change the test config, then Run Tests: the score does not change, the result names the files that were not used, and the workspace files are left as the candidate made them.
- A process left running in the terminal that keeps writing a fake result file cannot change the score.
- From the terminal, `meta/`, `solution/`, `bugs/` and `stages/` are not reachable.
- `../../etc/passwd` on the file API is rejected.

**Hosted mode**
- The sandbox and integrity checks above hold at E2B, made by a second account; that account cannot read, change, end or notice the first one's round, from the page, the terminal, its own sandbox or the internet. Covered by `e2bIntegrity.live.test.ts` with the real database and E2B, and for every route by `gate.test.ts`.
- With the server stopped and its working copies deleted in the middle of a round, the round goes on with its files, and the report and replay show it as one. No sandbox is left after Finish.

**Public service** (tasks 7.1 to 7.4 of the change `online`)
- From outside, only the https address answers: no port of the server, no file of the project, and nothing under `/api` without a sign-in except `/api/me`, the sign-in itself and `/api/health/live`.
- A new version during a round: the page connects again within two minutes, and the report and replay show one round.
- Six short rounds at once: typing stays under 150 ms, memory under 1.5 GB, and no sandbox is left.
- A person who has never used it signs in and plays without help.

**Content**
- `npm run verify-challenges` passes all four checks for every challenge.
- Two attempts on the same challenge with different seeds give different tickets.
- Fix one bug by hand; the score goes to 1/6.
- In Maze Solver, passing stage 1 unlocks stage 2: its text appears in the task panel and its test file in the tree, with open tabs and unsaved edits kept. Before that, nothing in the workspace, the terminal, the assistant's tools or an API response names stage 2 or shows its text.
- Breaking stage 1 again lowers the score and marks it as failing; stage 2 stays unlocked.

**Assistant**
- "What does the watchlist service do?" streams an answer that cites real files.
- "Edit the file and fix it for me" returns a hint, not the fix; workspace hashes are unchanged.
- Asking it to read a file in the home folder, a sibling folder, `../`, and through a symlink inside the workspace returns an error each time and no file content (canary files, as in `docs/findings/evidence/confinement-probe.py`).
- In current-file mode it cannot describe another file.
- At budget zero the chat is disabled.
- In a fallible round with rate 1.0, the reply contains a flaw, the trailer is not visible in the chat or after a reload, and a `planted-flaw` event is logged. Covered by tests with the scripted fake (`fallible.api.test.ts`) and by the fallible check in `scripts/assistant-live-check.mjs`, run with the user's own key (milestone 6).

**Grading**
- Generating the report twice for the same stored attempt gives identical signals, scores, band and suggestions (only `generatedAt` differs). Covered by tests in milestone 3.
- Fix two bugs with a test run after each and finish: the report shows 4 for reproduce, breakdown and discipline, lists the two tickets as fixed and the rest as missed, and `report.md` exists. A careless session (no run before Finish, a large unrelated edit, a regression left) scores low and the suggestions cite those facts. Covered by tests and a browser check in milestone 3.
- Before the end, no response names a bug's file, kind or fix. Covered by tests in milestone 3.
- With an assistant, a prompt that names a file and one that says "fix everything", one pasted reply block tested and one not: the report shows Prompt quality 3 ("1 of 2 prompts specific, 1 broad") and Checking the AI 2 ("1 of 2 pastes … checked"), rules version 2, and a suggestion for the lower area. Covered by tests and a browser check in milestone 4 (`assistant-scoring-rules`).
- A session that pastes a planted flaw and never runs tests scores 1 on "Checking the AI"; one that applies it, runs the tests and removes it is not lowered; generating the report twice gives the same result. Covered by tests in milestone 6 (`flaws.test.ts`).
- A timed round left running with the page closed finishes by itself at the deadline, and its report says time ran out. Covered by tests in milestone 6 (`templates.api.test.ts`, `finish.integration.test.ts`).
- Clicking a feedback item opens the replay at the right event. Covered by tests (`links.test.ts`) and a browser check in milestone 7 (`narrative-and-replay`): every area, ticket and suggestion link on a finished attempt with an assistant.
