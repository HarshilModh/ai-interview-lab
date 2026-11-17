# Proposal

## Why

An attempt currently ends with a number out of six and nothing else. The session log from milestone 2 records how the candidate worked, but no part of the product reads it. Candidates practising for AI-assisted rounds need to know how they worked, not only how many tests passed, and the feedback has to be the same every time for the same session or it cannot be trusted.

## What Changes

- **Finish replaces End attempt.** Finish freezes the attempt, runs the tests one last time in the scoring sandbox, removes the attempt's sandbox and terminals, and moves on to the explain step.
- **Explain step.** For each ticket whose bug was fixed, the candidate writes one or two sentences on what was wrong and why the fix is right. The step can be skipped.
- **Signals.** A fixed set of measurements computed from the session log, the final diff and the test results: when tests were first run, how many bugs each run fixed, saves between runs, regressions, diff size against the minimal fix, time to each fix, longest stall.
- **Scorecard.** Each area gets 1 to 4 from published thresholds over the signals, with the evidence that decided it. The same session always produces the same scorecard. Areas that need an assistant (prompt quality, checking the AI) are shown as not applicable until milestone 4, and explanations are recorded but not graded until an LLM judge exists.
- **Report.** Score, scorecard, a readiness band (on track, borderline, needs work), each ticket marked fixed or missed with where the bug was and its fix, and the three changes that would help most. Saved as `report.json` and `report.md` in the attempt's `meta/` folder and shown in the browser. It makes no hire or no-hire claim.
- **Answers are revealed only after the attempt has ended**, in the report.
- **Abandon.** The candidate can end an attempt without the explain step; its report says it was abandoned and is built from whatever was logged.
- **Challenge time limit.** `challenge.json` declares a nominal time limit, used only to place the time-management marks. No countdown is shown yet.

Out of scope (later milestones in `PLAN.md` section 11):

- The AI assistant, prompt-quality and checking-the-AI scoring, and matching pastes to replies (milestone 4).
- Judging explanations and the written narrative (milestones 4 and 7). Explanations are stored for later.
- Bug sampling (milestone 5); round templates, the countdown timer and fallible mode (milestone 6); the replay timeline and the Changes diff view (milestone 7).
- Percentiles or any comparison with other candidates (hosted phase).

Implements `PLAN.md` section 11 milestone 3, using section 9 (explain step, scorecard, report) and the "Grading" checks in section 14.

## Capabilities

### New Capabilities

- `attempt-finish`: finishing or abandoning an attempt, the final scored run, and the explain step.
- `scorecard`: signals, the published scoring rules, the readiness band, the report and its storage.

### Modified Capabilities

- `attempt-workspace`: an attempt can be in a finishing state in which it is frozen but not yet ended.
- `challenge-catalog`: a challenge declares a nominal time limit; answers may be revealed in the report once the attempt has ended.
- `session-log`: finish, explain and report events are recorded.
- `practice-ide`: Finish and Abandon controls, the explain step and the report view replace the bare final score.

## Impact

- Server: new `grading/signals.ts`, `grading/scorecard.ts`, `grading/report.ts`, `finish.ts`; changes to `attempts.ts`, `app.ts`, `runner.ts` (a run that can be started by the server during Finish), `store/Store.ts` (attempt status, per-bug test mapping, report storage).
- Web: `TopBar`, `App.tsx`, new `ExplainStep` and `Report` components, `api.ts`.
- Challenge: `challenge.json` gains `timeLimitMin`.
- `PLAN.md` section 9 is updated to say which areas are scored now and which wait for the assistant.
- No new dependencies. Line counts for the diff signal use `git`, which the server already requires.
- Milestones 1 and 2 are still uncommitted on `feat/vertical-slice`; this change builds on that working tree.
