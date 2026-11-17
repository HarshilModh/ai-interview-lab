# Tasks

## 1. Repository scaffold

- [x] 1.1 Initialise git with a `.gitignore` covering `attempts/`, `node_modules/`, build output and `.env`; verify `git status` lists no ignored paths.
- [x] 1.2 Create the root `package.json` with npm workspaces `web` and `server` and scripts `dev`, `setup`, `test`, `verify-challenges`; verify `npm install` succeeds.
- [x] 1.3 Scaffold `server/` (Express, TypeScript, `tsx`, Vitest) with `GET /api/health` returning a placeholder, bound to `127.0.0.1`; verify with `curl` and that the port is not listening on other interfaces (`lsof -i`).
- [x] 1.4 Scaffold `web/` (Vite, React, TypeScript) with a page that calls `/api/health` through the dev proxy; verify the page shows the response in the browser.
- [x] 1.5 Wire `npm run dev` to start both with `concurrently`; verify one command brings up both and Ctrl+C stops both.

## 2. Sandbox image and setup

- [x] 2.1 Write `sandbox/Dockerfile` (Node 22, git, build tools) and verify it builds and `node -v` prints v22 inside it.
- [x] 2.2 Write `scripts/setup.mjs`: check the engine is running, build the image, and fill the challenge's dependency volume keyed by lockfile hash; verify a second run is a no-op and that it exits with a clear message when the engine is stopped.
- [x] 2.3 Document setup in `README.md` (prerequisites, `npm run setup`, what it downloads); verify the documented commands run as written.

## 3. Sandbox interface and Docker implementation

- [x] 3.1 Define `Sandbox` (`available`, `start`, `exec`, `stop`, `status`, `cleanupOrphans`) and implement `DockerSandbox.available` and `start` with the limits and mounts in design.md; verify `docker ps` shows `attempt-<id>` with the project label.
- [x] 3.2 Implement `exec` with streamed output, exit code and timeout handling; verify with an integration test that output arrives incrementally and that a `sleep` longer than the timeout is stopped and the container still accepts the next command.
- [x] 3.3 Implement `stop` and `cleanupOrphans` (by label) and call cleanup on server start; verify with an integration test that an orphan is removed and an unrelated container is untouched.
- [x] 3.6 Implement sandbox recovery (start a replacement container when an active attempt's is missing, before `exec` and on status); verify with an integration test that removes the container by hand and then runs a command successfully.
- [x] 3.4 Add integration tests for the isolation checks from `PLAN.md` section 14: an outbound `curl` fails, loopback works, `/Users` does not exist, `id -u` is not 0, a 3 GB allocation is killed, a fork bomb is capped, and a file written to `/workspace` appears on the host; verify all pass with the engine running and are reported as skipped when it is not.
- [x] 3.5 Make `GET /api/health` report engine availability and setup completeness (image and dependency volume present and current); verify by stopping the engine and by removing the volume.

## 4. Movie watchlist challenge

- [x] 4.1 Write `challenges/movie-watchlist/solution/` (routes, services, repositories, models, in-memory SQLite, seed data) per design.md; verify the app starts in the sandbox and each endpoint answers a `curl`.
- [x] 4.2 Write the Jest and supertest suite (one target test per planned bug plus at least ten others); verify the whole suite passes in the sandbox with no network, and record the run time.
- [x] 4.3 Write `challenge.json`, the candidate `README.md`, and the six bugs as `bug.json` plus `patch.diff`; verify each patch applies cleanly to `solution/` and that no ticket names a file, function or line.
- [x] 4.4 Write `scripts/verify-challenges.mjs` with the four checks in the challenge-catalog spec, running tests in the sandbox; verify it passes, and that it fails with a named bug when one patch is deliberately broken.

## 5. Attempts and the file API

- [x] 5.1 Implement `Store` and `FsStore` for attempt metadata; verify with unit tests for create, get, update and list.
- [x] 5.2 Implement `challenges.ts` (load, list without answers, build the starting repo by applying patches); verify with a test that the built workspace differs from `solution/` in exactly the patched lines and contains no bug or solution files.
- [x] 5.3 Implement starting, status and ending of attempts with their routes, refusing to start when the sandbox is unavailable or setup is incomplete; verify with an API test and that ending removes the container but keeps the files.
- [x] 5.4 Implement the path guard and unit-test it: inside paths, `..`, absolute paths, a symbolic link to an outside file, a path through a linked folder, and a new file in a new folder; verify all cases pass.
- [x] 5.5 Implement the tree, read and write routes on top of the guard, hiding `node_modules`, `.git` and `.lab`, and refusing writes to ended attempts; verify with API tests including `../../etc/passwd`.
- [x] 5.6 Add a test that no response from the challenge or attempt routes contains a bug's patch, fix explanation or test names; verify it passes.

## 6. Test runner and score

- [x] 6.1 Implement the Jest JSON report parser and unit-test it against fixture reports (all pass, some fail, empty file); verify the tests pass.
- [x] 6.2 Implement `score.ts` and unit-test it: new attempt 0 of 6, one fixed, a regression, all fixed; verify the tests pass.
- [x] 6.3 Implement `POST /api/attempts/:id/test-runs` as an event stream: clear `/out`, run the test command, stream output, parse, score, store the last score; verify with an API test that a new attempt scores 0 of 6 with exactly six failures.
- [x] 6.4 Handle unscorable runs, the time limit and one run at a time; verify with API tests for a syntax error (errored, score unchanged), an infinite loop (timed out, next run works) and a concurrent request (refused).
- [x] 6.5 Verify by API test that applying one bug's reverse patch to the workspace and running tests gives 1 of 6, for each of the six bugs.

## 7. Browser IDE

- [x] 7.1 Build `ChallengePicker` and `BlockingNotice` from `/api/health` and `/api/challenges`; verify in the browser that the picker lists the challenge and that stopping the engine shows the blocking message with nothing runnable.
- [x] 7.2 Build the editor layout with `TopBar`, `FileTree` and `TaskPanel`, keeping the attempt ID in the URL hash; verify that starting an attempt shows the tree and tickets and that a reload returns to the same attempt.
- [x] 7.3 Build `EditorTabs` with Monaco: one model per file, unsaved markers, Ctrl/Cmd+S, save errors, new file; verify each scenario of the practice-ide "File tree and editor tabs" and "Saving" requirements in the browser.
- [x] 7.4 Build `TestsPanel` and the Run Tests control: save all, stream output, show per-test results and failure messages, disable while running; verify in the browser that a new attempt shows six failures.
- [x] 7.5 Show the live score and regressions in `TopBar` and the sandbox status dot; verify the score updates without a reload.
- [x] 7.6 Build End attempt with confirmation and the read-only final state; verify the container is gone (`docker ps`) and editing and Run Tests are disabled.

## 8. End-to-end checks

- [x] 8.1 From a clean clone, run `npm install && npm run setup && npm run dev` and complete this flow in the browser: start the challenge, see 0/6, fix one bug by hand from its ticket, run tests, see 1/6; verify each step and note the time a test run takes.
- [x] 8.2 Run `npm test` and `npm run verify-challenges` together; verify both pass with the engine running.
- [x] 8.3 Introduce a regression and a syntax error by hand in the browser; verify the regression is shown separately and the syntax error leaves the score unchanged.
- [x] 8.4 Stop the engine during an attempt; verify the interface shows the blocking message, and that after restarting the engine and reloading, Run Tests starts a new sandbox for the same attempt and uses the saved files.

## Workflow follow-up

- Archive this change once the end-to-end checks pass.
- Propose milestone 2 (integrity and events) next.
