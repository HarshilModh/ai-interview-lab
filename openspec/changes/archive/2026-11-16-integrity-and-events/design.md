# Design

## Context

The vertical slice is in the working tree (uncommitted, on `feat/vertical-slice`). Facts from the code that shape this design:

- `runner.ts` runs tests with `sandbox.exec` inside the long-lived attempt container, which mounts `workspace/` at `/workspace` and `out/` at `/out`. A terminal in that same container would let a background process overwrite the result file.
- `FsStore` keeps `attempts/<id>/attempt.json` beside `workspace/` and `out/`.
- `buildStartingRepo` is deterministic for a challenge and a bug list, so a baseline can be rebuilt for older attempts.
- Report parsing strips the `/workspace/` prefix from paths, and the dependency volume is mounted at `/workspace/node_modules`.
- `DockerSandbox.exec` already had to learn that killing processes at the process limit needs a container restart; a one-off container avoids that for runs.

See proposal.md for motivation and scope.

## Goals / Non-Goals

**Goals:**
- A score that cannot be changed by anything in the candidate's workspace or terminal, short of changing the service's own behaviour.
- A complete, append-only record of the session, behind the `Store` seam.
- A terminal that behaves like a real one.

**Non-Goals:**
- Nothing reads the event log yet; there is no route that returns it.
- No replay or diff views.
- No defence against a candidate hard-coding responses in the service code.

## Decisions

### Attempt layout

```
attempts/<id>/
  workspace/            mounted read-write in the attempt container
  baseline/             starting repo; made read-only; mounted nowhere in the attempt container
  meta/
    attempt.json
    events.jsonl
    snapshots/<sha256>
    terminal/<sessionId>.cast
    runs/<n>/work/      staging copy for one scored run (deleted after the run)
    runs/<n>/out/       that run's result file (kept)
```

The attempt container mounts only `workspace/` and the dependency volume; the `/out` mount is removed.

### Scored runs use a pristine staging copy in a one-off container

For each run the server builds `meta/runs/<n>/work/`: the workspace's files except hidden folders and anything matching the challenge's protected globs, then the baseline's protected files on top. It then starts a fresh container with the same limits and no network, mounting `work/` at `/workspace`, `runs/<n>/out/` at `/out` and the dependency volume read-only, runs the test command, and removes the container.

Why this instead of restoring protected files into the workspace, as `PLAN.md` section 6 says:

- Restoring destroys the candidate's own debugging edits to tests and leaves open editor tabs out of date.
- With a terminal, a process the candidate left running in the attempt container could rewrite the result file after the tests finish. A separate container with its own `/out` closes that.
- A timeout becomes `docker rm -f` of the run container; the attempt's terminal is untouched.
- Because the paths inside the run container are the same as before (`/workspace`, `/out`), the test command, report parser and dependency mount are unchanged.

Alternatives considered: restore in place (rejected above); copy inside the container from a read-only mount (more moving parts, same result). Cost: a container start per run, a few hundred milliseconds, and a file copy, which uses copy-on-write cloning where the filesystem supports it.

Rule for protected paths: they come only from the baseline. A workspace file matching a protected glob is never copied, so modified, deleted and added files are all handled by one rule. Before copying, the server compares hashes and reports each difference as `modified`, `deleted` or `added`.

`challenge.json` gains `"protected": ["tests/**", "jest.config.js", "package.json", "package-lock.json", "tsconfig.json"]`. Globs are matched with `picomatch`.

### Sandbox interface

- Add `runOnce(spec, cmd, opts)`: start a one-off container, stream output, enforce the timeout by removing the container, always remove it at the end. Containers carry the project label, so orphan cleanup covers them.
- Add `shell(attemptId)`: returns the program and arguments that open an interactive shell in the attempt's sandbox, so `terminal.ts` does not know about Docker.
- `exec` stays for short internal commands. `killAll` is no longer used by runs and is removed along with its tests.
- Image version: the Dockerfile sets a label with a version number, the server and setup script share the required number, and `available()` reports `image: "current" | "outdated" | "missing"`.

### Terminal

- **Transport:** a WebSocket at `/api/attempts/:id/terminal`, handled on the HTTP server's `upgrade` event with the `ws` package. The upgrade is refused unless the `Host` and `Origin` headers are local, the attempt is active and fewer than three terminals are open for it. Output goes to the browser as binary frames; control messages (`exit`, `cmd`, `error`) and client messages (`input`, `resize`) are JSON text frames.
- **Process:** `node-pty` spawns the command from `sandbox.shell()`, which for Docker is `docker exec -it -e TERM=xterm-256color <container> bash --rcfile /etc/lab/bashrc -i`. The server calls `ensure` first, so a missing container is replaced.
- **Command capture:** the image's `bashrc` emits private escape sequences into the terminal stream: the shell's process ID at startup, the command text (base64) from `PS0` when a command starts, and the exit status from `PROMPT_COMMAND` when it ends. A small stream parser on the server removes these sequences before forwarding (handling sequences split across chunks) and logs one `terminal-cmd` event per command with its text, exit status and duration. This is the "pipe" in `PLAN.md` section 5, carried in-band so no extra channel into the container is needed. Alternative considered: parsing keystrokes (wrong for history, tab completion and pasted text).
- **Cleanup:** when the socket closes or the attempt ends, the server kills the pty and then signals the recorded shell process group inside the container, so no shell is left behind. Ending an attempt closes its terminals before removing the container.
- **Transcript:** each session is written to `meta/terminal/<sessionId>.cast` in asciicast v2 format, with the private sequences already removed, capped at 20 MB per attempt.
- **Browser:** `@xterm/xterm` with the fit addon. Terminal components stay mounted while hidden so sessions and scrollback survive tab switches. The Vite proxy forwards WebSocket upgrades.

### Session log behind the Store seam

`Store` gains `appendEvent`, `readEvents`, `putSnapshot` and `getSnapshot`; `FsStore` implements them with `events.jsonl` and `snapshots/`. Events are `{ seq, ts, type, data }`. Appends for one attempt are serialised through a per-attempt queue, and `seq` continues from the existing file after a restart. A logging failure is caught and printed; it never fails the request.

| Event | Source | Data |
|---|---|---|
| `attempt-start` | server | challenge ID, bug count |
| `file-open` | browser | path |
| `file-save` | server | path, bytes, snapshot hash, whether it overwrote a changed file |
| `paste` | browser | path, characters, lines |
| `test-run` | server | status, score, per-test outcomes, protected differences, changed-file manifest, duration |
| `terminal-cmd` | server | session, command, exit status, duration |
| `attempt-end` | server | final score, changed-file manifest |

- Browser-reported events go through `POST /api/attempts/:id/events`, which accepts only `file-open` and `paste`, validates the path with the path guard, clamps the numbers and rate-limits per attempt.
- The changed-file manifest lists files that differ from the baseline, each with a snapshot hash. It is what makes edits made in the terminal visible to later grading.
- No target-test mapping is written to events; per-test outcomes are names and pass/fail, which the candidate already sees.

### Stale saves

`GET file` returns a `version` (a hash of the content). `PUT file` accepts `baseVersion` and `force`. If `baseVersion` is present, differs from the file on disk and `force` is not set, the server answers 409 with the current version. The browser refreshes the tree and checks open files' versions after a terminal command ends, after a test run and when the window regains focus: a clean tab is reloaded, a tab with unsaved edits is marked and resolved when the candidate saves.

### Migration of earlier attempts

When an attempt is loaded and `meta/attempt.json` is missing but the old `attempt.json` exists, the store moves it into `meta/`, deletes the old `out/`, and the attempt layer rebuilds `baseline/` from the challenge and the recorded bug IDs. If the bugs no longer apply to the current challenge, the attempt is reported as no longer usable rather than given a wrong baseline. The log for a migrated attempt starts with a `migrated` note instead of `attempt-start`.

### Testing

- **Unit:** protected-difference detection, staging copy rules, the escape-sequence parser with split chunks, event ordering under concurrent appends, snapshot de-duplication, stale-save responses, migration.
- **Integration (needs Docker):** edited, deleted and added tests and changed configuration do not change the score and leave the workspace as it was; a background process in the attempt container cannot affect a run; a timed-out run leaves no container; session data is not findable from the terminal; terminal behaviour through a WebSocket client (working directory, isolation, Ctrl+C, resize, command events, origin refusal, limit, cleanup).
- **Browser:** the practice-ide scenarios, and the `PLAN.md` section 14 "Sandbox" checks typed into the real terminal.

## Risks / Trade-offs

- [`node-pty` is a native module and may need a compiler on some machines] → Document it in the README; if installation proves fragile, switch to a prebuilt fork.
- [A candidate can print the private escape sequences and forge a `terminal-cmd` event] → Accepted for the local phase and recorded here; forged commands do not affect the score.
- [Copying the workspace per run is slow for large imported repositories] → Copy-on-write cloning now; revisit with an overlay mount when import mode arrives.
- [Orphan cleanup at server start closes open terminals] → The terminal reports the disconnect and reconnects to a new shell; files are unaffected.
- [The transcript and snapshots grow without bound] → Transcript cap; snapshots are de-duplicated and limited by the existing 1 MB file limit.
- [Changing the image requires users to rerun setup] → The outdated-image check turns a confusing failure into a clear instruction.

## Migration Plan

1. Ship the image change and version check together, so an old image is reported as outdated.
2. Existing attempts migrate on first load as described above.
3. Rollback: the previous code ignores `baseline/` and `meta/`; moving `meta/attempt.json` back to the attempt folder restores the old layout.

## Open Questions

- Whether a third terminal is ever needed; the limit is a constant and can change without affecting the specs.
