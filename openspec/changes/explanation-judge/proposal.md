# Judge the explanations

## Why

The explain step stores what the candidate writes about each fix, but nothing reads it: the report shows the area as "not graded". `PLAN.md` section 9 has planned an LLM judge for it since the start, and `narrative-and-replay` left it to a change of its own.

## What Changes

- The narrative's one model call also judges each explanation against the reference fix: right, partly right or not right, with one or two sentences why.
- The report shows the judgement beside the explanation, and the Explanation row counts them.
- No score, band or suggestion changes, and the rules version stays 5.

Not in this change: a 1 to 4 score for the area, judging without being asked, or a call of its own.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `report-narrative`: judges explanations, and is sent them with their reference fixes.
- `scorecard`: the Explanation area says what the model found and stays outside the band.

## Impact

`server/src/narrative/`, one reason text in `server/src/grading/scorecard.ts`, the report page, the landing page, the privacy policy and the documents. No new route, no database change, no new dependency.
