# Design

## Context

Facts from the current code that shape this design:

- An attempt's status is `active` or `ended`; `DELETE /api/attempts/:id` ends it and logs `attempt-end`. `endAttempt` closes terminals, removes the sandbox and writes a changed-file manifest.
- `runTests` already builds a staging copy and runs it in a one-off sandbox, so it needs neither the attempt's sandbox nor the terminal. It emits output through a callback and logs a `test-run` event holding each test's name and outcome, the protected differences and the changed-file manifest.
- The record stores `targetTests` (all bugs together) but not which test belongs to which bug. `bug.json` has that mapping.
- Events carry server timestamps and a sequence number. Attempts upgraded from the earlier layout start their log with a `migrated` note, so their early history is missing.
- Browser responses are built field by field, and tests assert that no response contains a fix, a bug ID or the test mapping.

See proposal.md for motivation and scope.

## Goals / Non-Goals

**Goals:**
- A report that is a pure function of stored data, so it can be regenerated and tested.
- Rules simple enough to print next to each score.
- No answers reach the browser before the attempt has ended.

**Non-Goals:**
- No language model is called anywhere in this change.
- No tuning of thresholds against real candidates; the numbers below are a first version and carry a rules version so they can change later.
- No timer in the interface.

## Decisions

### Attempt states

`active` → `finishing` → `ended`, with `active` → `ended` for Abandon.

| Request | From | Effect |
|---|---|---|
| `POST /api/attempts/:id/finish` | active | Refuse if a run is in progress. Set `finishing`, close terminals, remove the sandbox, log `finish`, run the tests once more (streamed like any run), store the result as the final score. If no bug is fixed, go straight to `ended` and produce the report. |
| `POST /api/attempts/:id/explanations` | finishing | Body is `{ answers: { "T1": "..." } }` or `{ skip: true }`. Validate ticket IDs against the fixed tickets and each answer against a 600-character limit. Log `explain-submit`, produce the report, set `ended`, log `attempt-end`. |
| `DELETE /api/attempts/:id` | active or finishing | Abandon: log `abandon`, produce the report marked abandoned, set `ended`. |
| `GET /api/attempts/:id/report` | ended | Return the stored report; refuse otherwise. |

The status change to `finishing` is written before the final run starts, so a crash during the run leaves a frozen attempt, not an editable one. On load, a `finishing` attempt with no final `test-run` after its `finish` event gets its final run on the next status request.

`requireActive` keeps guarding saves, runs and terminals, so `finishing` is frozen with no extra checks. File reads stay open in every state.

Alternative considered: keep Finish as a single request that also takes the explanations. Rejected: the explain step must come after the final run, because only then is it known which tickets are fixed.

### What the browser sees while finishing

The attempt view gains `fixedTickets: ["T2", "T5"]` once the status is `finishing`. That reveals which ticket each passing test belonged to, which the candidate needs for the explain step, and nothing else. Locations and fixes stay server-side until `ended`. The existing leak tests are extended to the `finishing` state.

### Per-bug test mapping

At attempt start the record stores `bugTests: { [bugId]: string[] }`. Signals use it to tell which bug a passing test fixed. Older records without it fall back to reading the challenge's `bug.json` files, and if a bug is gone the per-bug signals are marked unavailable.

### Signals

`grading/signals.ts` exports one pure function: `(record, events, challengeFacts, diffStats) → Signals`. It does no I/O; the caller gathers inputs. `diffStats` comes from `git diff --no-index --numstat` between `baseline/` and `workspace/`, limited to non-protected files, plus the list of protected files that differ.

| Signal | Source |
|---|---|
| `firstRunBeforeFirstChange`, `changesBeforeFirstRun`, `minutesToFirstRun` | order of `test-run`, `file-save` and changed-file entries; terminal commands that run the tests or call the service count as a run for this signal |
| `fixedPerRun[]`, `maxFixedInOneRun`, `fixMinutes{bug}` | per-test outcomes in successive `test-run` events with `bugTests` |
| `savesBetweenRuns` (median), `runs`, `saves` | `file-save` and `test-run` events |
| `regressionsIntroduced`, `regressionsAtEnd` | regression lists across runs and in the final run |
| `changedLines`, `minimalFixLines`, `unrelatedFiles[]`, `protectedTouched[]` | `diffStats`, the fixed bugs' patch sizes and the set of files any bug touches |
| `fixedByMark[3]`, `longestStallMinutes`, `totalMinutes`, `overTime` | timestamps against the challenge's `timeLimitMin` split in thirds |
| `pastes`, `pastedChars`, `terminalCommands` | counts, reported for information only |
| `logComplete` | false when the first event is not `attempt-start` |

### Scorecard rules (rules version 1)

`grading/scorecard.ts` is a pure function `Signals → Scorecard`. Each area returns `{ score: 1..4 | null, rule, evidence, reason? }`.

| Area | 4 | 3 | 2 | 1 |
|---|---|---|---|---|
| Reproduce before fixing | tests run before any change | first run after 1 or 2 changes | first run after 3 or more changes | no run before Finish |
| Task breakdown | no run fixed more than 1 bug | most in one run: 2 | most in one run: 3 | 4 or more in one run, or nothing fixed |
| Testing discipline | median saves between runs at most 2 | at most 4 | at most 8 | more than 8, or fewer than 2 runs |
| Code quality | changed lines at most 2 times the minimal fix | at most 4 times | at most 8 times | more, or nothing fixed |
| Time management | 2 fixed by the first mark and 4 by the second | 1 by the first and 3 by the second | 1 by the second | none by the second |

Adjustments, each stated in the rule text when applied: testing discipline is capped at 2 when a regression remains at the end; code quality loses 1 for unrelated files changed and 1 for protected files changed, with a floor of 1; time management loses 1 for a stall longer than a quarter of the time limit, with a floor of 1. For challenges with a different bug count, the time-management counts scale as one third and two thirds of the bugs.

Not scored: prompt quality and checking the AI (`reason: "no assistant in this round"`), explanation (`reason: "explanations are recorded and will be graded when a judge is available"`), and any area whose signals need history the log does not have.

Why these shapes: each rule reads one or two signals, so the evidence fits on one line and a candidate can see exactly what to change. Alternative considered: a weighted composite per area. Rejected because the result cannot be explained in a sentence.

### Band and suggestions

- **Band:** *on track* when at least two thirds of the bugs are fixed and the mean of the scored areas is at least 3; *needs work* when at most one third are fixed or the mean is below 2; otherwise *borderline*. With no scored areas, the band uses the bug fraction alone.
- **Suggestions:** the three lowest scored areas, lowest first with ties broken in a fixed order, each mapped to one fixed sentence template filled with the measured value. Areas scoring 4 produce no suggestion.

### Report

`grading/report.ts` assembles `{ rulesVersion, generatedAt, attemptId, challenge, outcome: finished | abandoned, finalScore, finalRun, band, areas, signals, tickets[], suggestions[], explanations }`. Each ticket has its text, fixed or missed, the bug's file (from its patch), category and fix explanation, and the candidate's explanation if any.

`Store` gains `putReport` and `getReport`; `FsStore` writes `meta/report.json` and `meta/report.md`. The Markdown is rendered from the JSON by one function, so the two cannot disagree. The report is generated once when the attempt ends. A maintenance function regenerates it from stored data, which is what the repeatability test uses; `generatedAt` is the only field allowed to differ.

For attempts that ended before this change, the report is generated on first request.

### Browser

- `TopBar`: Finish replaces End attempt. The confirmation offers Finish and Abandon and says what each does.
- During Finish, the bottom panel's Tests tab shows the final run's stream as usual.
- `ExplainStep`: shown when the status is `finishing`. One text box per fixed ticket with characters remaining, Submit and Skip. The file tree and editor stay available read-only.
- `Report`: shown for `ended`. Score and band at the top, then a table of areas with score, rule and evidence, then tickets, then suggestions. A control switches between the report and the files.

### Testing

- **Unit, signals:** hand-written event lists for each signal, including terminal-only fixes, a regression fixed later, a regression left, and an incomplete log.
- **Unit, scorecard:** every threshold boundary for every area, each adjustment, the band rule and suggestion ordering.
- **Repeatability:** generate a report twice from one stored attempt and compare everything except `generatedAt`.
- **API (needs Docker):** finish with an unscored fix; finish with nothing fixed; explain submit, skip and oversize answer; reload during the explain step; abandon; requests after the end; no answers in any response before `ended`.
- **Browser:** the practice-ide scenarios, and the `PLAN.md` section 14 "Grading" checks that apply without an assistant.

## Risks / Trade-offs

- [Thresholds are untested guesses] → They are versioned and printed with every score; revisit after real use.
- [A candidate can optimise for the rules, for example by running tests after every keystroke] → Accepted: the rules describe habits worth having, and the score that matters is still bugs fixed.
- [Time management without a visible timer may surprise candidates] → The task panel states the nominal time limit; the timer arrives in milestone 6.
- [Revealing which tickets are fixed during the explain step] → It reveals no location or fix, and the attempt is already frozen.
- [Line counts depend on `git`] → Already a server requirement for applying bug patches.
- [Terminal-only work is seen only at test runs and at the end] → The manifest at each run bounds the error; the changed-line signal uses the final diff, which is exact.

## Migration Plan

Existing records have no `bugTests` and may be `ended` with no report. Both are handled on read: mapping falls back to the challenge, and the report is generated on first request. No data is rewritten in place.

## Open Questions

- Whether the explain step should also ask about bugs the candidate attempted but did not fix. It can be added later without changing stored data.
