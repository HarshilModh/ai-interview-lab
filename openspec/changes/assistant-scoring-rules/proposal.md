# Proposal

## Why

Prompt quality and Checking the AI are the two areas that make this an AI-assisted round rather than an ordinary bug-fix round. Today the report shows both as "not scored". Their signals have been recorded since milestone 4:
- prompt text, attached selection and test output;
- reply code blocks;
- pastes matched to the reply block they came from.

The rules were held back for a hands-on Chai Prep round, which was dropped on 2026-12-05 (`docs/findings/DECISIONS.md`). This change writes those rules from our own signals as rules version 2.

## What Changes

- **New signals** (computed from the stored log, no new events):
  - each prompt classed as *specific* or not, and as *broad* or not;
  - each matched paste classed as *checked* or not;
  - minutes from a reply to the paste that used it.
- **Prompt quality is scored 1–4** by the share of specific prompts, lowered by broad "fix everything" prompts. An attempt that sent no prompt shows it as not scored, with the reason.
- **Checking the AI is scored 1–4** by the share of pasted assistant code that a test run checked before the next paste or Finish. An attempt that pasted no assistant code shows it as not scored, with the reason.
- **Rules version 2.** `RULES_VERSION` goes from 1 to 2.
  - The two areas now count towards the readiness band average and can give suggestions, each with its measured value.
  - Rule texts stored in version 1 reports keep their wording, and saved reports are not rewritten.
- **Docs:** the scorecard table in `PLAN.md` §9 gets the two rules, and the verification list in §14 gets the matching checks.

Out of scope:
- **Planted-flaw outcomes** (not applied, applied then caught, shipped). They need fallible mode (milestone 6) and will be added to Checking the AI as a later rules version. That later version also covers the §14 check "a session that pastes a planted flaw and never runs tests scores 1".
- **Judging explanations with an LLM.** Explanation stays not scored.
- **The LLM narrative** (milestone 7).
- **Scoring how the budget was spent.** Messages used stays in the Assistant section as information only.
- **Detecting code the candidate retyped instead of pasting.**
- **Rescoring attempts that already have a saved report.**

PLAN.md sections implemented: §9 Scorecard (the Prompt quality and Checking the AI rows) and §14 Verification (Assistant scoring).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `scorecard`: the signals gain prompt and paste measurements; prompt quality and checking the AI become scored areas under published rules; the not-scored rules for these two areas change; suggestions can come from them.

## Impact

- **Code:**
  - `server/src/grading/signals.ts`: new signals.
  - `server/src/grading/scorecard.ts`: two rules, version 2, band and suggestions.
  - `server/src/grading/report.ts`: the Markdown report shows the new evidence.
  - `web/src/components/Report.tsx`: probably no change, since areas are already rendered generically; to be confirmed.
- **Tests:** server unit tests for the signals and rules, report tests, and one browser check of a report.
- **Data:** no new events and no API changes. Reports written from now on say `rulesVersion: 2`.
- **Docs:** `PLAN.md` §9 and §14, and `PRODUCT.md`, which currently says these areas are not scored.
