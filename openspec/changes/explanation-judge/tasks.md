# Tasks

## 1. Server

- [x] 1.1 Send each explanation with its reference, and nothing of the others. Verify: `narrative.test.ts`, `stagedReport.test.ts`.
- [x] 1.2 Read, check and save the judgements; prompt version `narrative/2`. Verify: `narrative.test.ts` for valid, doubled, unknown, missing and malformed ones, and an unchanged report.

## 2. Page and texts

- [x] 2.1 The judgement beside the explanation, and the Explanation row. Verify: `narrative.test.tsx`, and by looking at a report in both themes and on a phone.
- [x] 2.2 What is sent is said beside the button, in the README and in the privacy policy; the landing page no longer lists it as later. Verify: the page tests.

## 3. With a real model

- [ ] 3.1 The owner asks for the narrative of a round with one good, one half and one wrong explanation, with a key of each provider. Verify: the three verdicts fit.
