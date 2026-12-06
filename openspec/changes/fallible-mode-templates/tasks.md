# Tasks

Prerequisite: archive `assistant-scoring-rules` first (its rules version 2 text is what the scorecard delta builds on).

## 1. Template files

- [x] 1.1 Run `npm install` in the worktree and confirm `npm test -w server` and `npm run typecheck -w server` pass before any change. Verify by the command output.
- [x] 1.2 Add `server/src/templates.ts` with the strict zod schema of `design.md` decision 2, `loadTemplates()` (reads `templates/*.json`, `TEMPLATES_DIR` override in `config.ts`, file name equals id, unique ids, the cross-field rules), a thrown error naming file and field, and `toPublicTemplate` (rules and `mayBeWrong`, never the rate or cap). Verify with `server/test/templates.test.ts`: a valid file, each rejected case (unknown field, budget 0 or above the maximum, rate above 0 with `locked: false` or `style: "guide"` or no cap, rate outside 0 to 1, id differing from the file name, duplicate id, a locked template missing a required field), and that the public view holds no rate, cap or seed.
- [x] 1.3 Add the five files in `templates/` as in `design.md` decision 3, and call `loadTemplates()` at server start so an invalid file stops it. Verify with a test that loads the shipped folder and checks each template's time, context, budget, tier, style and that only the untrusted one has a rate; and by starting the server against a folder with a broken file and reading the message.
- [x] 1.4 Add `GET /api/templates` returning the public view plus `available` and a reason (staged without a staged challenge; templates with an assistant when no provider is usable). Verify with API tests for each listing case, including the staged template unavailable and the response holding no rate or cap.

## 2. Starting an attempt with a template

- [x] 2.1 Extend `AttemptRecord` and `AssistantSettings` in `store/Store.ts` with `template`, `style`, `tierLocked` and `fallible`, and `resolveAssistantSettings` with the template's defaults and locks; accept `templateId` in `startAttempt` and `POST /api/attempts` with the rules of `round-templates` (mode match, unknown template 404, locked settings changed 400, locked template without a provider 409, nothing created in any refusal). Verify with API tests for each scenario and that a request without `templateId` produces the same record as before.
- [x] 2.2 Enforce the tier lock in `turn.ts` (400, no message used) and expose `mayBeWrong`, `tierLocked`, `style` and the template name in `assistantView` and `AttemptView`, never the rate, cap or seed. Verify with API tests for a refused tier, and extend the hidden-words checks in `api.integration.test.ts` and `integrity.integration.test.ts` with the fallible settings.
- [x] 2.3 Log the template id and name in `attempt-start` without the rate or cap, and keep an attempt without `template` working. Verify with a log test and an API test over a stored record shaped like today's.
- [x] 2.4 Confirm a template edit mid-attempt changes nothing for a running attempt. Verify with an API test that rewrites a template file after the start.

## 3. Time limit, countdown and automatic finish

- [x] 3.1 Store `deadline` on timed attempts (template with a limit only), add `secondsLeft` and a nullable `timeLimitMin` to `AttemptView`, and make facts, signals and the scorecard accept no limit (Time management not scored with the reason, no stall rule). Verify with unit tests for a timed template, free practice and an attempt without a template (untimed, challenge limit for scoring), and with an API test that a reload mid-round reports the remaining time.
- [x] 3.2 Refuse writes after the deadline: `requireActive` treats a timed attempt past its deadline as closed for saves, test runs, terminal input and prompts ("time is up", 409). Verify with API tests for each action with a deadline in the past and an injectable clock, and that an untimed attempt is never refused for time.
- [x] 3.3 Finish at the deadline in `finish.ts`: one guarded `finishForTimeUp` reached from a timer armed at start, timers re-armed for active timed attempts at server start, and a request backstop; stop a running turn with end reason `time-up`; let a running test run complete, then finish; record `trigger` on the finish event; say so in the report. Verify with tests using a short deadline and the fake sandbox: page closed, save racing the deadline, test run in progress, reply streaming, restart after the deadline (finished once), Docker down at the deadline (frozen, final run resumed later), the finish event's trigger and the report line.
- [x] 3.4 Show the countdown in `TopBar.tsx` (from the server's value, warning style in the last 5 minutes, moving to the finishing view at zero or on a "time is up" refusal, no timer without a limit) and update `TaskPanel` and `Rubric` for a nullable limit. Verify with web tests for the display logic and a browser check in both themes with a 2-minute test template (via `TEMPLATES_DIR`): counting down, a reload, the warning, the automatic move to the explain step, and free practice.

## 4. Setup screen and chat

- [x] 4.1 Rework `ChallengePicker` to choose a template: cards with the rules in plain words and the may-be-wrong statement of `round-templates`, locked values shown without controls, free practice keeping today's controls and disclosure, unavailable templates with their reasons, and `api.ts` types. Verify with web tests and a browser check of every scenario in the `practice-ide` delta (locked card, free practice, no provider, staged unavailable) in both themes.
- [x] 4.2 In `ChatPanel` hide the tier menu when the tier is locked and show the standing note when the assistant may be wrong. Verify with `chatModel`/component tests and a browser check in the untrusted and open rounds.

## 5. Fallible core

- [x] 5.1 Add `server/src/assistant/fallible.ts`: the seeded unit draw and kind pick (reusing the generator in `pool.ts`), the draw rule with the cap, `FLAW_KINDS`, the directive text, `TrailerFilter` (holds back a possible marker prefix, swallows the trailer, releases a false start at the end) and `parseTrailer` (strict, size-limited fields). Verify with `server/test/fallible.test.ts`: the same seed and ordinal always draw the same, different seeds differ, the draw stays below the rate over many ordinals, the cap stops draws, the filter on text split at every position of the marker, a look-alike prefix released in full, a missing closing marker, and parse failures for each bad field.
- [x] 5.2 Add the proposes style to `prompt.ts` (`full-repo/fallible-1`, `current-file/fallible-1`), keep the guide prompts unchanged, and build the drawn-turn system text (style prompt plus directive, `+flaw` in the version). Verify with prompt tests that guide prompts are byte-identical to today's, that the proposes prompts allow a code block and still say the assistant cannot change files, and that the directive appears only on a drawn turn.
- [x] 5.3 Add the trackable check (wrong lines found in a block of the same reply by the existing normalisation, and in no baseline file). Verify with unit tests for found, not in a block, present in the baseline, and indentation differences.

## 6. Planting in the turn loop

- [x] 6.1 In `runTurn`, draw per prompt from the attempt's seed and the prompt's ordinal, count existing `planted-flaw` events for the cap, add the directive to that turn's system text (and to the last-step text), run the filter on drawn turns only, and keep `text`, `blocks`, the stream and the history free of the trailer. Verify with API tests using the scripted fake: a rate-1 round whose script ends with a trailer shows the reply without it in the stream and in the conversation after a reload, a trailer split across chunks, a drawn turn with no code, a trailer on an undrawn turn, a stopped drawn turn, and the next prompt's history holding no trailer.
- [x] 6.2 Append the `planted-flaw` event before the `reply` event and add `flawRequested` to the reply event; leave budget, token cap, steering, stop and timeouts untouched. Verify with tests for the event fields, an untrackable flaw still counting toward the cap, one message charged, a single provider request, a steer during a drawn turn getting no draw, and the conversation endpoint having the same shape for drawn and undrawn replies.
- [x] 6.3 Confirm no response during an attempt contains a planted-flaw event, a trailer, the rate, the cap or the draw. Verify by extending the hidden-words tests with the marker text and a planted `flawed` string.

## 7. Classification, rules version 3 and the report

- [x] 7.1 Add `grading/flaws.ts` (async gather step reading snapshots from saves and `changedFiles`, the final workspace and matched pastes) producing the outcome per flaw as in `design.md` decision 9, and add the results to the signals. Verify with unit tests for pasted and kept, applied then reverted after a test run, ignored, typed in the terminal, a flaw absent from a deleted file, and a test run only after Finish not counting.
- [x] 7.2 Apply rules version 3 to Checking the AI (base from pastes, caps for shipped flaws, flaw-only scoring, not scored with no pastes and no applied flaw, the new evidence text), keep the version 1 and 2 texts, set `RULES_VERSION` to 3 and add the shipped-flaw suggestion. Verify with unit tests at every cap edge, a round with no planted flaws scoring exactly as version 2, the evidence text, the suggestion citing the kind, and the same stored attempt giving identical output twice.
- [x] 7.3 Add the planted-flaw section and the template line to `report.json` and `report.md` (absent for non-fallible rounds, available only after the end) and make the saved version 1 and 2 reports unchanged. Verify with report tests for a fallible round, a non-fallible round, an untrackable flaw, drawn turns with none recorded, and an old saved report.
- [x] 7.4 Show the section and the template in `Report.tsx`. Verify with a browser check of a report built from a fake-backed attempt, in both themes.

## 8. Documentation

- [x] 8.1 Write `docs/templates.md` (fields, the rules checked, the five shipped templates, how to add one). Update `PLAN.md` sections 3 (sample JSON and table, the omitted fields), 7 (fallible mode, proposes style, hidden trailer), 9 (rules version 3 row, the countdown and automatic finish, the events list), 10 (top bar countdown) and 14 (the checks below), plus `PRODUCT.md`, `README.md` and `server/src/assistant/README.md`. Verify by reading each changed place against `design.md`.

## 9. Verification (`PLAN.md` section 14)

- [x] 9.1 Run the section 14 assistant check with the scripted fake end to end over HTTP: a fallible round with rate 1.0, the reply contains a flaw, the trailer is not visible in the chat or after a reload, and a `planted-flaw` event is in the log. Verify by the test and by reading the log file.
- [x] 9.2 Run the section 14 grading check: a session that pastes a planted flaw and never runs tests scores 1 on Checking the AI, one that applies it, runs tests and reverts it is not lowered, and generating the report twice gives the same result. Verify with the tests and a browser check of both reports.
- [ ] 9.3 Add a fallible check to `scripts/assistant-live-check.mjs` (a temporary template with rate 1.0 through `TEMPLATES_DIR`, a code-asking prompt, the trailer absent from the stream, a `planted-flaw` event on disk, no key in any file) and ask the user to run it against a running server with their own key for each provider; verify from the printed summary. No key is used by this session.
- [x] 9.4 Browser check of the five templates on the movie watchlist with a temporary fake-backed server outside the repository: locked values, tier menu hidden, countdown, the standing note, a full attempt through the report, and one timed attempt left to run out with the page closed. Verify with screenshots in both themes.
- [x] 9.5 Run `npm test`, `npm run typecheck -w server`, `npm run verify-challenges` and `openspec validate fallible-mode-templates --strict`; verify all pass.

## Workflow follow-up

- Stop for the user's review after each task group.
- Commit only when the user asks; never include `.env` or any key.
- Archive `assistant-scoring-rules` before this change, then archive this one with `/opsx:archive` after review.
