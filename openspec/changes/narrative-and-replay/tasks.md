# Tasks

Prerequisite: archive `express-challenges` and `fallible-mode-templates` first, so the specs this change builds on are current. Work on a feature branch (`feat/narrative-and-replay`).

## 1. Replay timeline (server)

- [x] 1.1 Run `npm install` and confirm `npm test -w server` and `npm run typecheck -w server` pass before any change. Verify by the command output.
- [x] 1.2 Add `server/src/replay/timeline.ts`: build steps `{ seq, minute, kind, label }` from the events with a per-kind allow-list (`design.md` decision 4), plus the chat (prompt, steer and reply text, model), test (per-test results, score, status) and terminal (command text) data each kind needs; unknown kinds get a generic label and no data; a log starting with `migrated` is flagged. Verify with unit tests over a hand-built log covering every event kind, a fallible round (flaw kind and summary shown; no rate, cap or key anywhere in the JSON), an unknown kind, and a migrated log.
- [x] 1.3 Add `GET /api/attempts/:id/replay` returning the timeline, refused with 409 for active and finishing attempts and 404 for an unknown one. Verify with API tests for each status, and that the same attempt read twice gives identical JSON.

## 2. Files at a step (server)

- [x] 2.1 Add `server/src/replay/files.ts` with the rule of `design.md` decision 2: per path, the latest `file-save` or `test-run` manifest entry at or before the step wins, a manifest that omits an earlier-changed path restores the baseline, `deleted` entries, and entries without a hash shown as "content not kept". Verify with unit tests for the `session-replay` scenarios: saved edit at steps 12 and 30, first step, terminal edit seen at the next run, deletion, a file reverted to baseline, and a file over the snapshot size limit.
- [x] 2.2 Add `GET /api/attempts/:id/replay/files?at=` and `GET /api/attempts/:id/replay/file?at=&path=`: path checked with `resolveInside`, snapshots read only by hashes from this attempt's events, a step past the last one clamped to the last, 409 before the end. Verify with API tests: content at three steps of a real attempt flow, `../../etc/passwd` and a path into `meta/` rejected, a bad `at` rejected, and refused for an active attempt.

## 3. Feedback links (server)

- [x] 3.1 Add `server/src/replay/links.ts` with `feedbackLinks(events, report)` following the table in `design.md` decision 5, sharing helpers with `grading/signals.ts` where the rule is the same (move them, do not copy them). Verify with unit tests, one session per area, checking the linked event is the one the signal used: first run, no run (links to finish), the run fixing the most bugs, a remaining regression, an unrelated file, the bug fix runs and the stall, broad and non-specific prompts, unchecked pastes and a shipped flaw, tickets fixed and never fixed, and suggestions taking their area's links.
- [x] 3.2 Return `{ ...report, links }` from `GET /api/attempts/:id/report`, leaving `writeReport`, `report.json` and `report.md` unchanged. Verify with API tests: the saved files contain no links, the same report read twice gives the same links, the existing repeatability tests still pass unchanged, and a stored rules-version-2 report fixture is returned with its scores unchanged and with links.
- [x] 3.3 Update `PLAN.md` section 9 ("Replay") and the API notes in the README with the replay routes, the file-state rule and the links. Verify by reading the sections against `design.md` decisions 1, 2 and 5.

## 4. Replay screen and report links (web)

- [x] 4.1 Add the replay API calls and types to `web/src/api.ts` and the `#/attempt/<id>/replay/<seq>` route in `App.tsx` (parse, open at the step, clamp an unknown step to the last with a notice, back returns to the report). Verify with web tests for route parsing and clamping.
- [x] 4.2 Build the replay screen: scrubber with markers by kind and text labels, previous and next controls, arrow keys plus Home and End, changed-file list, read-only `EditorTabs`, chat up to the step (reusing the chat rendering), latest test results (reusing `TestsPanel` where it fits) and terminal commands; step kept in the hash with `replaceState`; file content fetched per step with a small cache; a note that typing between saves is not replayed. Verify with web tests for the step-derivation helpers (chat, tests and terminal at a step), and a browser check in both themes on a finished attempt: stepping by key, a reload at a step, typing in the editor changes nothing.
- [x] 4.3 Add "Show in replay" links to area rows, suggestions and tickets in `Report.tsx`, and a "Replay" button in the report header. Verify with a web test that links render only where the report has them, and a browser check that clicking a suggestion opens the replay at its event (`PLAN.md` section 14: "Clicking a feedback item opens the replay at the right event").
- [x] 4.4 Update `PLAN.md` section 10 and `PRODUCT.md` with the replay screen. Verify by reading the sections against the built screen.

## 5. Narrative (server)

- [x] 5.1 Add `Store.putNarrative` and `getNarrative`; `FsStore` writes `meta/narrative.json` and `meta/narrative.md` with write-then-rename. Verify with store tests: round trip, replacement, and that `meta/` stays unreachable from the file API.
- [x] 5.2 Add `server/src/narrative/input.ts`: the report summary and the compact log of `design.md` decision 6 (line format, text cut lengths, merging saves above about 600 lines), with no file content, snapshot, credential, rate or cap. Verify with unit tests over a long fallible session: the output holds none of those, cut lengths hold, and the same attempt gives the same input twice.
- [x] 5.3 Add `server/src/narrative/write.ts` and a versioned system prompt: provider choice (round's provider if usable, else default; strong tier; recorded model when present), `streamText` with no tools, output limit and timeout, JSON parse (fenced block accepted) and zod validation, citation check against the log's sequence numbers, paragraphs for unscored areas dropped, provider errors classified and redacted. Verify with unit tests using the scripted fake: a valid reply, a fenced reply, invalid JSON, a missing area, an unscored area, a cited event that does not exist, a provider error (no key text in the message), and a timeout.
- [x] 5.4 Add `GET` and `POST /api/attempts/:id/narrative`: 409 before the end; `GET` returns the saved narrative or null with whether one can be written and why not; `POST` writes, saves only on success and keeps the previous narrative on failure; a per-attempt lock refuses a second concurrent `POST`. Verify with API tests for each `report-narrative` scenario, including that writing a narrative appends no event and a regenerated report is identical apart from `generatedAt`, and that finishing an attempt makes no provider call.
- [x] 5.5 Document the narrative in `server/src/assistant/README.md` (what is sent, which provider, cost) and `PLAN.md` section 9 ("Narrative"). Verify by reading both against `design.md` decision 6.

## 6. Narrative in the report (web)

- [x] 6.1 Add the narrative section to `Report.tsx`: "Write the narrative" button naming the provider and model, disabled with the reason when none is usable; progress while writing; the overview at the top and each area's paragraph under its fixed score and rule; found citations as replay links and missing ones as plain text with the count; the label naming provider and model and saying scores come from fixed rules; "Rewrite"; errors shown in words. Verify with web tests for citation rendering and the disabled state, and a browser check in both themes with a fake-backed server outside the repository: write, reload (no new call), rewrite, a failing rewrite keeps the old one, and a citation link opens the replay at its event.

## 7. Verification (`PLAN.md` section 14)

- [x] 7.1 Run the section 14 grading check "Clicking a feedback item opens the replay at the right event" in the browser on a finished attempt with an assistant: a suggestion, an area and a ticket each open the replay at the event their link names. Then mark the check as covered in `PLAN.md` section 14.
- [x] 7.2 Run the repeatability check: generating the report twice for the same stored attempt gives identical signals, scores, band and suggestions, before and after a narrative is written. Verify with the existing tests plus the narrative case from 5.4.
- [ ] 7.3 Add a narrative check to `scripts/assistant-live-check.mjs` (finish a short attempt, request the narrative, print the paragraph count, citations found and missing, and tokens; no key in any file) and ask the user to run it against a running server with their own key for each provider. Verify from the printed summary. No key is used by this session.
- [x] 7.4 Run `npm test` with Docker running, `npm run typecheck -w server`, `npm run typecheck -w web`, `npm run verify-challenges` and `openspec validate narrative-and-replay --strict`; verify all pass.

## Workflow follow-up

- Open a pull request from `feat/narrative-and-replay`, then archive the change and sync its specs once it is merged.
- Propose the Explanation judge (rules version 4) as its own change.
