# Tasks

## 1. States, record and storage

- [ ] 1.1 Add the `finishing` status and `bugTests` to the attempt record, store `bugTests` at attempt start, and add `timeLimitMin: 60` to the movie watchlist challenge; verify with unit tests that a new attempt records the mapping and that an older record without it falls back to the challenge.
- [ ] 1.2 Add `putReport` and `getReport` to `Store` and `FsStore` (JSON and Markdown under `meta/`); verify with a unit test that both files are written and read back, and that neither is reachable through the file API.
- [ ] 1.3 Confirm `requireActive` refuses saves, runs, terminals and browser events for `finishing` attempts while file reads stay open; verify with API tests.

## 2. Signals

- [ ] 2.1 Implement the diff statistics gatherer (changed lines per non-protected file between baseline and workspace, protected files that differ) and the challenge facts (per-bug patch size and files); verify with a unit test on a fixture pair of folders, including a file changed only by a tool outside the editor.
- [ ] 2.2 Implement `signals.ts` as a pure function and unit-test each signal with hand-written event lists: tests before the first change, changes before the first run, a terminal command counted as a run, bugs fixed per run, fix minutes per bug, median saves between runs, a regression fixed later, a regression left at the end, marks, the longest stall, and an incomplete log; verify all pass.

## 3. Scorecard, band and suggestions

- [ ] 3.1 Implement `scorecard.ts` with rules version 1 and unit-test every threshold boundary for the five scored areas and each adjustment (regression cap, unrelated files, protected files, stall); verify all pass.
- [ ] 3.2 Mark prompt quality, checking the AI and explanation as not scored with their reasons, and mark areas needing missing history as not scored for incomplete logs; verify with unit tests that none of them affects the band.
- [ ] 3.3 Implement the band rule and the suggestion selection with fixed templates; verify with unit tests for each band, for tie-breaking order, and that an area scoring 4 yields no suggestion.

## 4. Report

- [ ] 4.1 Implement `report.ts` (assemble the report, including tickets with file, category, fix and the candidate's explanation) and the Markdown renderer; verify with a unit test that the Markdown contains every area, ticket and suggestion from the JSON.
- [ ] 4.2 Add regeneration from stored data and a repeatability test that generates a report twice for one stored attempt and compares everything except the generation time; verify it passes.

## 5. Finish flow on the server

- [ ] 5.1 Implement `POST /api/attempts/:id/finish`: refuse during a run, freeze, close terminals, remove the sandbox, log `finish`, run the tests once more with the stream returned to the caller, store the final score, and end immediately with a report when nothing is fixed; verify with API tests for an unscored fix being counted, nothing fixed, a run in progress, and a final run that errors.
- [ ] 5.2 Add `fixedTickets` to the attempt view for `finishing` attempts and complete an interrupted final run on the next status request; verify with API tests, including a new server instance over the same data.
- [ ] 5.3 Implement `POST /api/attempts/:id/explanations` (answers or skip, ticket validation, 600-character limit) logging `explain-submit`, producing the report and ending the attempt; verify with API tests for submit, skip, an unknown ticket, an oversize answer and a second submission.
- [ ] 5.4 Change `DELETE /api/attempts/:id` to abandon (log `abandon`, report marked abandoned) from `active` or `finishing`; verify with API tests and that the existing end-of-attempt tests still pass.
- [ ] 5.5 Implement `GET /api/attempts/:id/report` for ended attempts only, generating on first request for attempts that ended before this change; verify with API tests for an ended, a finishing and an active attempt.
- [ ] 5.6 Extend the leak tests: no response for an `active` or `finishing` attempt contains a bug's file, fix, category or the test mapping, and the report of an ended attempt contains them for every ticket; verify they pass.
- [ ] 5.7 Verify by API test that the event order for a finished attempt is `finish`, `test-run`, `explain-submit`, `report`, `attempt-end`, and for an abandoned one `abandon`, `report`, `attempt-end`.

## 6. Browser

- [ ] 6.1 Replace End attempt with Finish and a confirmation offering Finish and Abandon, and show the final run in the Tests tab; verify in the browser that an unsaved fix is saved, run and counted.
- [ ] 6.2 Build `ExplainStep` (one box per fixed ticket, characters remaining, Submit, Skip, files still readable) and return to it after a reload; verify each scenario in the browser.
- [ ] 6.3 Build `Report` (score, band, areas with rule and evidence, tickets with fixes and explanations, suggestions, switch to files, back to challenges) and show it when an ended attempt is reopened; verify in the browser.
- [ ] 6.4 State the nominal time limit in the task panel; verify it is shown.

## 7. End-to-end checks

- [ ] 7.1 In the browser, complete an attempt that fixes two bugs with tests run after each fix, finish, explain and read the report; verify the areas, tickets and suggestions match what was done and that `report.md` exists.
- [ ] 7.2 In the browser, complete a careless attempt (no test run before Finish, a large unrelated edit, a regression left in); verify the low scores, the cap and the suggestions cite those facts.
- [ ] 7.3 Open an attempt that ended before this change and one upgraded from the earlier layout; verify a report is produced and the areas that need missing history are marked not scored.
- [ ] 7.4 Update `PLAN.md` section 9 with the rules version 1 table and which areas wait for the assistant, and the "Grading" checks in section 14; verify they match the tests.
- [ ] 7.5 Run `npm test` and `npm run verify-challenges`; verify both pass with the engine running.

## Workflow follow-up

- Archive this change once the end-to-end checks pass.
- Propose milestone 4 (the assistant) next.
