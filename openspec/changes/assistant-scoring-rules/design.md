# Design

## Context

Grading is pure. `computeSignals(record, events, facts, diff)` measures. `buildAreas` applies version 1 rules. `bandFor` averages only the scored areas. `buildSuggestions` picks the lowest areas in a fixed order. Rule texts are written into reports and must not change wording within a version.

The log already holds everything the two new areas need:

- **`prompt`**: `text`, `context`, `openFile`, `selection` (boolean), `testOutput` (boolean), `testRun`.
- **`reply`**: `promptSeq`, `text`, `blocks` (fenced code blocks), `charged`, `endReason`, `modelId`, `tier`, `provider`.
- **`steer`**: `text`, `delivered`, `charged`.
- **`paste`**: `path`, `chars`, `lines`. It also has `match` (`{ replySeq, block, kind: "exact" | "partial" }` or null), or `tooLargeToMatch`.
- **`test-run`**: `tests[].name`. **`terminal-cmd`**: `command`. Run-like terminal commands are already recognised by `RUN_LIKE` in `signals.ts`.
- **`ChallengeFacts.bugs[].tests`**: the target test names.

## Goals / Non-Goals

**Goals:**
- Both areas are scored from the stored log alone. The same log gives the same score.
- Every score can be explained in one sentence with counts.
- The rules are simple enough to publish in `PLAN.md` §9 and on the report.

**Non-Goals:**
- Judging the meaning of a prompt with an LLM. The rules are text patterns and counts.
- Scoring whether the AI's advice was correct. That needs planted flaws (milestone 6).
- Changing what is logged.

## Decisions

### 1. Which prompts count

- **Counted:** prompt events whose reply was charged. A prompt refused before the model ran, or one that ended in an error and was not charged, says nothing about the candidate's prompting.
- **Not counted:** steering messages. They are short course corrections sent mid-reply ("only the route file"). Scoring them for specificity would punish steering, which is the behaviour the round wants.
- **Alternative rejected:** counting every prompt event. Provider failures would then lower the score.

### 2. "Specific" is a fixed set of text patterns

A counted prompt is **specific** when at least one of these is true:

| Pattern | Example |
|---|---|
| A file path or file name: a token with `/`, or ending in a source extension (`.ts .tsx .js .jsx .mjs .cjs .json .py .java .kt .go .rb .sql .yml .yaml .xml`) | `src/routes/watchlist.ts`, `pom.xml` |
| A target test name (from `facts.bugs[].tests`), or a test name seen in any `test-run` event, compared case-insensitively | `returns 404 for a missing item` |
| A code identifier: a backticked span, a `camelCase` or `snake_case` word, `name(`, or `a.b` member access | `` `removeItem` ``, `user_id`, `parseInt(` |
| Error or HTTP detail: a 3-digit status code from 100 to 599, an HTTP method with a path (`GET /api/...`), or an error name (`TypeError`, `...Error`, `...Exception`) | `returns 500`, `GET /api/watchlist/3` |
| An attachment: `selection` or `testOutput` is true | |

`openFile` alone does not count. The open file is sent automatically, so it shows nothing about how the candidate asked.

**Alternative rejected:** matching identifiers against the workspace's symbols. That is more precise, but it needs the workspace at prompt time, and grading would no longer depend only on the log and facts.

### 3. "Broad" means asking for everything and pointing at nothing

A counted prompt is **broad** when it is not specific and it matches:

`/\b(fix|solve|do|find|resolve)\b.{0,40}\b(all|everything|every|each|whole|entire|the (bugs|issues|tickets|tests))\b/i`

or is one of a few whole-prompt forms: `fix it`, `fix this`, `make the tests pass`, `make it work`.

A specific prompt is never broad. For example, "fix all the bugs in `cart.ts`" names a file, so it is not penalised.

### 4. Prompt quality rule (lower share means a lower score)

Let *p* be the number of counted prompts, *s* the number of specific ones, and *b* the number of broad ones.

| Score | Rule (stored text) |
|---|---|
| 4 | at least 3/4 of prompts specific and none broad |
| 3 | at least 1/2 specific and at most 1 broad |
| 2 | at least 1/4 specific |
| 1 | fewer |

- **Not scored** when *p* = 0, with the reason "no prompt was sent to the assistant".
- **Evidence:** "*s* of *p* prompts specific, *b* broad; *m* of *B* messages used". The budget is shown for context only.

### 5. Which pastes count, and "checked"

- **Counted:** paste events with a non-null `match`, before Finish.
- **Not counted:**
  - `tooLargeToMatch` pastes: we can't tell where the text came from;
  - unmatched pastes: the code is the candidate's own or from elsewhere.

A counted paste is **checked** when a candidate test run, or a run-like terminal command, comes after it and before the next counted paste or Finish. Several pastes followed by one run count only the last paste as checked. That is deliberate: it matches Testing discipline's "run after each change".

**Alternative rejected:** checking whether the pasted block survives in the final workspace. A block that was removed might have been wrong or might simply have been refactored, so that signal is ambiguous. Planted flaws (milestone 6) answer the "was it wrong" question properly.

### 6. Checking the AI rule

Let *k* be the number of counted pastes and *c* the number of checked ones.

| Score | Rule (stored text) |
|---|---|
| 4 | every paste of assistant code checked by a test run |
| 3 | at least 2/3 checked |
| 2 | at least 1/3 checked |
| 1 | fewer |

- **Not scored** when *k* = 0, with the reason "no assistant code was pasted".
- **Evidence:** "*c* of *k* pastes of assistant code checked; median *t* min from reply to paste". Reply-to-paste time is shown, not scored: a quick paste followed by a test run is fine.

### 7. Versioning and the band

- `RULES_VERSION = 2`.
- Version 1 texts stay as they were. `RULES_LATER` remains in the code because version 1 reports quote it, even though nothing new uses it.
- The band average now includes these two areas when they are scored. Saved reports are read from `report.json` and never recomputed, so no old band moves.
- The fixed tie order for suggestions grows to: reproduce, discipline, checking, breakdown, prompts, quality, time. Checking sits next to discipline because both are about running tests.

### 8. Suggestion templates

- **Prompt quality:** "Point the assistant at something concrete: *s* of *p* prompts named a file, test, function or error. Name the failing test or paste the error instead of asking it to fix everything."
- **Checking the AI:** "Run the tests after using the assistant's code. *k − c* of *k* pastes were never tested before the next change; the assistant can be wrong."

## Risks / Trade-offs

- **Pattern rules can be gamed.** Putting a backticked word in every prompt earns "specific". That is acceptable for a practice tool whose rules are published, and the report shows the counts. If real sessions show it happening, a later version can tighten the rules.
- **Retyped code is invisible.** Code copied by hand from a reply isn't a paste, so Checking the AI may say "not scored" for a candidate who used the AI heavily. The reason text says what was measured.
- **English-only broad patterns.** Prompts in other languages are rarely flagged broad, which can only raise the score. This is noted in the rule text on the report.
- **Small samples.** One prompt or one paste decides a whole score. That is accepted: the evidence shows the counts, so "1 of 1" is visible.
