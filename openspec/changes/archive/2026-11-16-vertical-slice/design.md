# Design

## Context

The repo holds `PLAN.md`, the milestone 0 findings and OpenSpec files; there is no product code and no git repository. See proposal.md for motivation and scope. Constraints that shape this design:

- Docker on this Mac is provided by OrbStack and was not running when this was written. The design depends only on the `docker` CLI, not on Docker Desktop.
- The sandbox has no network, so every dependency must be present before an attempt starts.
- Later milestones add an event log, protected-file restore, a terminal, bug sampling and an assistant. This slice should not need to be torn up when they arrive.

## Goals / Non-Goals

**Goals:**
- One command (`npm run dev`) gives a working edit, run tests, score loop on one challenge.
- The on-disk layouts for challenges and attempts are the final ones from `PLAN.md` section 4, with only the folders this slice needs.
- The `Sandbox` and `Store` seams exist from the first commit, each with one implementation.

**Non-Goals:**
- No `AIProvider`, terminal, event log or report code, not even stubs.
- No multi-language image; no second challenge.
- No protection against a candidate editing tests (milestone 2).

## Decisions

### Layout

```
package.json            workspaces: web, server; scripts: dev, setup, test, verify-challenges
sandbox/Dockerfile
scripts/setup.mjs, verify-challenges.mjs
challenges/movie-watchlist/
  challenge.json        id, title, stack, mode, testCmd, reportParser, bugs (ids to apply)
  README.md             task intro shown to the candidate (tickets are appended from bugs)
  solution/             the correct repo
  bugs/<bugId>/bug.json, patch.diff
attempts/<attemptId>/   gitignored
  workspace/            mounted at /workspace
  out/                  mounted at /out (test result files)
  attempt.json          challenge id, applied bug ids, target tests, status, last score
server/src/
  index.ts, config.ts
  store/Store.ts, FsStore.ts
  sandbox/Sandbox.ts, DockerSandbox.ts
  challenges.ts         load, list, build starting repo
  attempts.ts           start, status, end
  workspace.ts          tree, read, write, path guard
  runner.ts, reportParsers.ts, score.ts
web/src/
  App.tsx, api.ts
  components/ChallengePicker, TopBar, FileTree, EditorTabs, TestsPanel, TaskPanel, BlockingNotice
```

`attempt.json` sits beside `workspace/`, not inside it, so it is never mounted. Milestone 2 moves it into `meta/` together with the event log.

### Bugs are patches from the start (pulled forward from milestone 5)

Each bug is a unified diff against `solution/`, applied with `git apply` when an attempt starts. `PLAN.md` puts the patch format in milestone 5, but the alternative here, a hand-maintained `starter/` folder, would be thrown away then, and it cannot support the "each bug alone breaks exactly its tests" check. Sampling stays in milestone 5: `challenge.json` lists the six bug IDs to apply. Patches must not overlap; verification applies all six together to prove it.

Alternative considered: store each bug as a pair of file copies. Rejected: larger, and conflicts between bugs in one file are invisible.

### Sandbox

- **Image:** `node:22-bookworm-slim` plus `git` and build tools needed for native modules. Java and Python are added with their challenges in milestone 8, so this build stays small and fast. Alternative considered: build the full three-language image now, as `PLAN.md` section 5 describes. Rejected for this slice: it adds minutes and gigabytes with nothing to run on it.
- **Run command:** as in `PLAN.md` section 5: `--network none --cpus 2 --memory 2g --pids-limit 512 --cap-drop ALL --security-opt no-new-privileges --user <host uid>:<host gid>`, with `HOME` on a tmpfs so an arbitrary UID can write there. Mounts: `workspace` at `/workspace`, `out` at `/out`, and the dependency volume read-only at `/workspace/node_modules`.
- **Dependencies:** `setup` runs `npm ci` for the challenge inside a temporary container that has network access, writing into the named volume `lab-deps-movie-watchlist`. Installing inside the container makes native modules match the container's platform. The volume is keyed by a hash of the challenge's lockfile, so a changed lockfile makes setup refill it and the server report "setup needed".
- **Interface:** `Sandbox` has `available()`, `start(attempt)`, `exec(attemptId, cmd, {timeoutMs, onOutput})`, `stop(attemptId)`, `status(attemptId)` and `cleanupOrphans()`. `shell()` for the terminal is added in milestone 2. `DockerSandbox` shells out to the `docker` CLI with argument arrays, never a shell string built from input.
- **Timeout:** on timeout the server kills the processes inside the container (`docker exec ... pkill`) and, if that fails, restarts the container; the bind mount means no work is lost.
- **Recovery:** before each `exec`, and on a status request, the server checks the attempt's container and starts a new one if it is missing and the attempt has not ended. Because all state is in the bind-mounted workspace, a replacement container is equivalent. This also makes orphan cleanup at server start safe for attempts that are still active.
- **Naming:** containers are `attempt-<id>` with a label `ai-interview-lab=1`; orphan cleanup removes by label, so it cannot touch unrelated containers.

### Challenge: movie watchlist

Express and TypeScript, layered as routes, services, repositories and models, using `better-sqlite3` with an in-memory database created per test, and Jest with `ts-jest` and supertest. About 20 files.

Endpoints: create and fetch a list; add, remove and mark-watched items on a list; list movies with a genre filter and pagination; recommendations for a list (same genres, not already on the list, highest rated first).

The six bugs, one target test each:

| ID | Ticket (symptom) | Kind |
|---|---|---|
| missing-list-500 | Adding a movie to a list that does not exist crashes instead of saying it was not found | missing existence check |
| duplicate-item | The same movie can be added to a list twice | missing duplicate check |
| remove-noop | A removed movie still shows on the list | change never saved |
| recs-include-listed | Recommendations include movies already on the list | reversed comparison |
| create-status | Creating a list succeeds but reports the wrong status | wrong status code (200 for 201) |
| page-off-by-one | Page 2 of the movie catalogue repeats the last movie of page 1 | off-by-one |

At least ten further tests pass from the start. `better-sqlite3` is synchronous, so the "missing await" bug from `PLAN.md` is not used here; it suits a later challenge with an async driver.

Test command: `node_modules/.bin/jest --json --outputFile=/out/jest.json`, with Jest's cache directory under `/tmp` because `node_modules` is read-only.

### Attempts and files

- Attempt IDs are random, URL-safe strings generated by the server; they are also the container name suffix, so they are restricted to `[a-z0-9]`.
- Starting an attempt: copy `solution/` to `workspace/`, apply the listed patches, compute target tests as the union of the bugs' declared tests, write `attempt.json`, start the sandbox.
- **Path guard:** resolve the requested path against the workspace root, then compare real paths (following symbolic links, and for a new file, the real path of its nearest existing parent). Reject anything not under the root. The same function serves every file route. This mirrors the confinement hook proven in milestone 0.
- The tree hides `node_modules`, `.git` and `.lab`.
- `Store` covers attempt metadata only (`create`, `get`, `update`, `list`); file contents go through `workspace.ts`, which milestone 2's snapshotting will wrap.
- The server refuses to start an attempt when `Sandbox.available()` is false or setup is incomplete, and says which.

### HTTP API

| Route | Purpose |
|---|---|
| `GET /api/health` | engine available, setup complete |
| `GET /api/challenges` | listing without answers |
| `POST /api/attempts` | start; returns id, task, tickets |
| `GET /api/attempts/:id` | status, last score |
| `DELETE /api/attempts/:id` | end |
| `GET /api/attempts/:id/tree` | file tree |
| `GET` / `PUT /api/attempts/:id/file?path=` | read / write or create |
| `POST /api/attempts/:id/test-runs` | run tests; response is a server-sent event stream: `output`, then `result` or `error` |

The server binds to `127.0.0.1`. Vite proxies `/api` to it in development. Responses to the browser are built from an explicit allow-list of fields, so bug definitions cannot leak by accident.

### Scoring

`score.ts` is a pure function of (target tests, parsed results): passed targets over total targets, plus regressions (non-target tests that fail). A run with no parseable result file is `errored` and leaves `lastScore` untouched. The server deletes `/out/*` before each run.

### Web

Plain React state in `App.tsx`; no router or state library. The attempt ID is kept in the URL hash so a reload resumes. Monaco is loaded through `@monaco-editor/react` with one model per open file, which is what keeps unsaved edits when switching tabs. The Tests panel reads the event stream with `fetch` and a stream reader, since `EventSource` cannot send a POST.

### Testing

- **Server unit tests (Vitest):** path guard, Jest report parser, score.
- **Sandbox integration tests:** run against a real container and are skipped with a visible notice when the engine is unavailable. They cover the `PLAN.md` section 14 sandbox checks using `docker exec` from the host, since there is no terminal yet.
- **API tests:** start an attempt, save a file, run tests, end the attempt.
- **Web:** checked by hand in the browser against the practice-ide spec; no automated UI tests in this slice.

## Risks / Trade-offs

- [The score can be gamed by editing tests until milestone 2] → Stated in the proposal; nothing in this slice depends on the score being trustworthy.
- [`better-sqlite3` has no prebuilt binary for the container platform] → The image includes build tools and installation happens inside the container; if it still fails, fall back to Node's built-in `node:sqlite`.
- [Jest with `ts-jest` is slow on a bind mount] → Measure during the challenge task; if a run exceeds about 20 seconds, switch the challenge to `@swc/jest`.
- [A volume mounted at `/workspace/node_modules` leaves an empty `node_modules` folder in the host workspace] → Hidden from the tree; harmless.
- [Monaco's bundle and workers complicate the Vite build] → Use the loader's default CDN-free setup documented by `@monaco-editor/react`, and verify offline loading in the browser task.
- [Pulling the patch format forward widens this change] → It replaces work that would otherwise be redone, and sampling stays out.

## Migration Plan

Nothing to migrate. Rollback is deleting the new folders; attempts live only in the gitignored `attempts/`.

## Open Questions

- Whether `git apply` or `patch` gives clearer errors for a patch that no longer applies. Either satisfies the specs; decide while writing `challenges.ts`.
