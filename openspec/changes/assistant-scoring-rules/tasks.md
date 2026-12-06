# Tasks

## 1. Signals

- [x] 1.1 Add the prompt signals to `computeSignals`: counted prompts (those with a charged reply; steers excluded), specific and broad per `design.md` decisions 2–3, kept as a per-prompt list (seq, specific reason or none, broad) plus the totals, and the messages used and budget for the evidence. Verify with unit tests: one prompt per specific pattern (path, file name, target test name, test name from a run, backticked span, camelCase, snake_case, `name(`, member access, status code, method and path, error name, selection, test output); `openFile` alone not specific; each broad form; "fix all the bugs in `cart.ts`" specific and not broad; an uncharged or refused prompt not counted; a steer not counted.
- [x] 1.2 Add the paste signals: counted pastes (non-null `match`, before Finish), checked per `design.md` decision 5 (test run or `RUN_LIKE` terminal command before the next counted paste or Finish), and minutes from the matched reply to each paste with their median. Verify with unit tests: a checked paste, an unchecked paste, two pastes then one run (only the second checked), a terminal `npm test` counting as a check, a run only after Finish not counting, unmatched and `tooLargeToMatch` pastes not counted.

## 2. Rules

- [x] 2.1 Score Prompt quality and Checking the AI in `buildAreas` with the thresholds, stored rule texts, evidence and not-scored reasons of `design.md` decisions 4 and 6; set `RULES_VERSION` to 2 and keep the version 1 texts (including `RULES_LATER`). Verify with unit tests at every threshold edge for both areas (for example 3 of 4 specific with 0 broad gives 4, with 1 broad gives 3), no prompts, prompts but no matched paste, and no assistant (both not applicable, unchanged text).
- [x] 2.2 Include the two areas in the band average and the suggestions: the new tie order and the two templates of `design.md` decisions 7–8. Verify with unit tests: a session whose band changes because Checking the AI scores 1, a suggestion for each area citing its counts, an area scoring 4 giving none, and generating the scorecard twice giving identical output.

## 3. Report

- [x] 3.1 Show the new evidence in `report.md` and check that `Report.tsx` renders both scored areas and their not-scored reasons with no change (adjust only if needed); the report says rules version 2. Verify with report tests for a round with an assistant (both scored), one without (both not applicable), and a saved version 1 `report.json` that is returned unchanged.

## 4. Docs

- [x] 4.1 Update `PLAN.md` §9 (the two rows: rules, status Scored in version 2; the paragraph that says the assistant's use never changes a score), §14 (the checks in section 5 below, and the planted-flaw check left to milestone 6), and `PRODUCT.md` (these areas are scored now; planted flaws later). Verify by reading the three places against `design.md`.

## 5. Verification (`PLAN.md` section 14)

- [ ] 5.1 With the fake provider in the browser: send a prompt naming a file and one saying "fix everything", paste a reply's code block, run the tests, paste another and finish without running; the report shows Prompt quality with "1 of 2 prompts specific, 1 broad" and Checking the AI with "1 of 2 pastes … checked", rules version 2, and a suggestion for the lower area. Check both themes.
- [ ] 5.2 Generating the report twice for the same stored attempt with an assistant gives identical signals, scores, band and suggestions (only `generatedAt` differs).
- [ ] 5.3 Run `npm test` with Docker running and `npm run verify-challenges`; verify both pass.
