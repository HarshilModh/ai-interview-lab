# Proposal

## Why

The vertical slice gives a working edit, run tests, score loop, but its score can be gamed by editing a test, and nothing is recorded about how the candidate worked. The grading planned for milestone 3 needs both a score that can be trusted and a log of what happened. The slice also has no terminal, so a candidate cannot run a single test, start the service or use `grep`, which the real rounds allow.

## What Changes

- **Scored runs use the original tests.** Each challenge declares its protected files (tests and test configuration). A scored run takes those files from the attempt's untouched starting copy, so editing, deleting or adding test files in the workspace cannot change the score. The candidate's own files are never modified by a run. The result says which protected files differed and were not used.
- **Scored runs are isolated from the candidate's processes.** Tests run in a fresh one-off sandbox that sees a read-only copy of the workspace and writes results where nothing the candidate started can reach.
- **Attempt folder layout.** Each attempt gains `baseline/` (the starting repository) and `meta/` (attempt record, event log, snapshots, terminal transcript, run results). `meta/` and `baseline/` are never writable from the sandbox and never served by the file API. Attempts created by the vertical slice keep working.
- **Session event log.** The server appends a timestamped event for attempt start and end, file open, file save, paste, test run and terminal command.
- **Snapshots.** Every save stores the file's content, addressed by its hash, so later milestones can show the file at any moment.
- **Interactive terminal.** A Terminal tab in the bottom panel runs a shell inside the attempt's sandbox. Commands and the raw transcript are recorded.
- **Files changed outside the editor.** The file tree refreshes after terminal commands, unchanged open files reload, and saving over a file that changed on disk asks first.
- **Setup detects an outdated sandbox image**, since the image gains shell configuration for the terminal.
- **BREAKING (internal):** the on-disk attempt layout and the `Sandbox` interface change. Existing attempts are migrated when first opened.

Out of scope (later milestones in `PLAN.md` section 11):

- Finish, the explain step, the scorecard and any reading of the event log by the product (milestone 3). This change only writes the log.
- The AI assistant, and matching pastes to assistant replies (milestone 4). Paste events are recorded with their size and location only.
- Bug sampling (milestone 5), round templates and the timer (milestone 6), the replay view and the Changes diff view (milestone 7).
- Detecting cheating inside the service code itself, such as hard-coding responses for the tests.

Implements `PLAN.md` section 11 milestone 2, using sections 4 (attempt layout), 5 (terminal), 6 (integrity of the score), 9 (events) and the "Integrity" and "Sandbox" checks in section 14. It departs from section 6 in one way: protected files are not restored into the workspace; scored runs use a pristine copy instead (see design.md).

## Capabilities

### New Capabilities

- `session-log`: the per-attempt record of events, file snapshots and the terminal transcript, and the guarantee that the candidate cannot read or alter it.
- `terminal`: an interactive shell in the attempt's sandbox, available from the browser.

### Modified Capabilities

- `test-runner`: scored runs take protected files from the attempt's baseline, run isolated from the candidate's processes, and report which protected files differed.
- `challenge-catalog`: a challenge declares its protected files, and verification checks that they cover the tests.
- `attempt-workspace`: an attempt keeps a baseline and hidden session data; saving detects files changed on disk; older attempts are migrated.
- `sandbox`: reports an outdated image as needing setup.
- `practice-ide`: Terminal tab, notice when protected files were not used, handling of files changed outside the editor.

## Impact

- Server: `runner.ts`, `attempts.ts`, `workspace.ts`, `store/`, `sandbox/`, `app.ts`, `health.ts`, plus new `events.ts`, `snapshots.ts`, `terminal.ts`, `protected.ts`.
- Web: `BottomPanel` replaces `TestsPanel` as the container, new `TerminalPanel`, changes to `App.tsx`, `EditorTabs`, `FileTree`, `api.ts`.
- Sandbox image: adds a shell startup file; `npm run setup` must be run once after this change, and the app says so.
- Challenge: `challenge.json` gains `protected`; `verify-challenges` gains a check.
- New dependencies: `node-pty` and `ws` (server), `@xterm/xterm` and `@xterm/addon-fit` (web). `node-pty` is a native module.
- `PLAN.md` section 6 is updated to describe the pristine-copy approach.
- The vertical slice is still uncommitted on `feat/vertical-slice`; this change builds on that working tree.
