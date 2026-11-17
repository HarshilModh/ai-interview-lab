# Tasks

## 1. Attempt layout and Store

- [x] 1.1 Move the attempt record to `meta/attempt.json`, create `baseline/` (read-only) at attempt start, and drop the attempt container's `/out` mount; verify with a test that a new attempt has `workspace/`, `baseline/` and `meta/`, and that `docker inspect` shows only the workspace and dependency mounts.
- [x] 1.2 Extend `Store` and `FsStore` with `appendEvent`, `readEvents`, `putSnapshot` and `getSnapshot`; verify with unit tests for ordering under 100 concurrent appends, `seq` continuing after a new store instance, and one stored copy for identical content.
- [x] 1.3 Implement migration of old-layout attempts (move the record, remove `out/`, rebuild the baseline, refuse when bugs no longer apply); verify with a unit test on a fixture in the old layout that files and last score are unchanged.
- [x] 1.4 Confirm the file API and tree never expose `baseline/` or `meta/`; verify with API tests for `../meta/events.jsonl`, `../baseline/package.json` and a symbolic link to each.

## 2. Protected files and challenge definition

- [x] 2.1 Add `protected` to the movie watchlist `challenge.json` and implement `protected.ts` (glob matching, difference detection as modified, deleted or added); verify with unit tests for each kind and for a nested added file.
- [x] 2.2 Add the two new checks to `verify-challenges` (every test file is protected; no bug touches a protected file); verify it passes, and fails with the file named when `tests/**` is removed from `protected`.

## 3. Scored runs in a one-off sandbox

- [x] 3.1 Add `runOnce` to `Sandbox` and `DockerSandbox` (same limits, no network, removed at the end and on timeout) and remove `killAll`; verify with integration tests for output streaming, exit code, timeout leaving no container, and orphan cleanup removing a run container.
- [x] 3.2 Build the staging copy (workspace minus hidden and protected paths, plus baseline protected files) under `meta/runs/<n>/work`; verify with unit tests that a modified, a deleted and an added protected file all come out as in the baseline and that non-protected edits are kept.
- [x] 3.3 Switch `runner.ts` to staging plus `runOnce`, add `protectedChanges` to the result, delete `work/` after the run; verify the existing API run tests still pass (0 of 6 on a new attempt, 1 of 6 per reversed bug, syntax error, regression, timeout, one run at a time).
- [x] 3.4 Add API tests for integrity: a target test edited to always pass, a deleted test file, an added test file and a changed Jest configuration each leave the score unchanged, list the file in `protectedChanges`, and leave the workspace file as the candidate left it; verify all pass.
- [x] 3.5 Add an API test that a background process in the attempt container which keeps writing `/out/jest.json` and `/workspace/../out` cannot change a run's score; verify it passes.

## 4. Session log

- [x] 4.1 Log `attempt-start`, `file-save` (with snapshot), `test-run` (with changed-file manifest) and `attempt-end` from the server; verify with an API test that a start, two saves, a run and an end produce those events in order with increasing `seq`, and that each save's content can be read back by its hash.
- [x] 4.2 Add `POST /api/attempts/:id/events` accepting only `file-open` and `paste`, with path validation, clamped numbers and a rate limit; verify with API tests that a forged `test-run` is rejected, an outside path is rejected and a burst is limited.
- [x] 4.3 Make logging failures non-fatal; verify with a test that makes `events.jsonl` unwritable and checks that a save still succeeds and the failure is printed.
- [x] 4.4 Verify by test that no event contains a bug ID, a fix explanation or the target-test list.

## 5. Sandbox image and terminal backend

- [x] 5.1 Add `/etc/lab/bashrc` (prompt, start and end markers, shell PID marker) and an image version label to the Dockerfile; make setup rebuild when the version changes and health report an outdated image; verify with a health test using an image tagged with an older version, and by running setup.
- [x] 5.2 Implement the escape-sequence parser (strips private sequences, yields command start and end, handles split chunks); verify with unit tests including a sequence split at every byte position.
- [x] 5.3 Add `shell()` to `Sandbox` and implement `terminal.ts`: WebSocket upgrade with `Host` and `Origin` checks, `node-pty`, input and resize messages, per-attempt limit, transcript file; verify with integration tests using a WebSocket client for working directory, no network, non-root, `stty size` after resize, and Ctrl+C stopping `sleep 100`.
- [x] 5.4 Log `terminal-cmd` events with command, exit status and duration, and send a `cmd` control message to the browser; verify with an integration test that `false` logs exit status 1 and that the private sequences never reach the client.
- [x] 5.5 Close terminals when the socket closes or the attempt ends, and signal the shell's process group; verify with an integration test that no `bash` or child `sleep` remains in the container after a disconnect, and that a request for an ended attempt, from a foreign origin, or beyond the limit is refused.
- [x] 5.6 Add the terminal checks from `PLAN.md` section 14 as integration tests: `find / -name events.jsonl` finds nothing, `solution` and `bugs` folders are absent, and starting the service then requesting `localhost:8080/movies` from a second terminal prints the catalogue; verify all pass.
- [x] 5.7 Document the `node-pty` requirement and the rerun of setup in `README.md`; verify the documented commands run as written.

## 6. Stale saves

- [x] 6.1 Return `version` from file reads and honour `baseVersion` and `force` on writes; verify with API tests for an unchanged file, a file changed on disk (409 with the current version), a forced overwrite, and a new file that already exists.

## 7. Browser

- [x] 7.1 Replace the Tests panel with a bottom panel holding Tests and Terminal tabs, using xterm with the fit addon and enabling WebSocket proxying in Vite; verify in the browser that a shell opens in the workspace, colours render and the panel resize is followed.
- [x] 7.2 Keep terminals mounted while hidden, allow a second terminal, and show a closed state for ended attempts and disconnects with a reconnect control; verify each practice-ide "Terminal tab" scenario in the browser.
- [x] 7.3 Show the protected-files notice with the results; verify in the browser by editing a test file and pressing Run Tests.
- [x] 7.4 Refresh the tree and open files after terminal commands, test runs and window focus; reload clean tabs, and on a 409 ask whether to overwrite or reload; verify the three "Files changed outside the editor" scenarios in the browser.
- [x] 7.5 Report `file-open` and paste events (using the editor's paste hook), ignoring failures; verify that pasting into the editor produces a `paste` event in `events.jsonl`, and that stopping the server while typing shows no error dialog.

## 8. End-to-end checks

- [x] 8.1 In the browser terminal run the `PLAN.md` section 14 sandbox checks by hand: `curl https://example.com` fails, `ls /Users` fails, `id -u` is not 0, and a fork bomb is capped without affecting a following test run; verify each.
- [x] 8.2 In one attempt: edit a test to always pass, fix one real bug, run the tests; verify the score is 1 of 6, the notice names the test file, and `events.jsonl` holds the saves, the run and the terminal commands in order.
- [x] 8.3 Open an attempt created before this change; verify it migrates, keeps its score and files, and can run tests and open a terminal.
- [x] 8.4 Update `PLAN.md` sections 4, 6 and 14 to describe the pristine-copy scoring and the one-off run sandbox; verify the "Integrity" checks in section 14 match what the tests assert.
- [x] 8.5 Run `npm test` and `npm run verify-challenges`; verify both pass with the engine running.

## Workflow follow-up

- Archive this change once the end-to-end checks pass.
- Propose milestone 3 (Finish and scorecard) next.
