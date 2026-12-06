# Design

## Context

What exists on `main` (observed in the code):

- `startAttempt` (`server/src/attempts.ts`) takes a challenge id and an optional `assistant` request. It draws bugs from a seed, copies the resolved assistant settings (`resolveAssistantSettings`) onto the record, and logs `attempt-start`. There is no template concept. The time limit comes from `challenge.json` (`timeLimitMin`, 60) and only places the Time management marks; there is no countdown.
- `runTurn` (`server/src/assistant/turn.ts`) checks limits, reads the log, logs a `prompt` event, builds messages from the log (`historyFromEvents`), streams through the AI SDK with the system prompt from `prompt.ts`, then appends `steer` events and one `reply` event (text, code blocks, tool calls, usage, model, tier, provider, `promptVersion`). `GET .../assistant/conversation` rebuilds the chat from `prompt`, `steer` and `reply` events only. No route serves the raw log during an attempt.
- The system prompt is guide-only: "Never write the fix. Do not give corrected code for this repository" (`assistant` spec, "The assistant guides and does not write the fix").
- `grading/` computes signals from the log, `facts` and a diff, applies versioned rules (`RULES_VERSION = 2` in `assistant-scoring-rules`), and saves `report.json`. Pastes are matched to reply code blocks by `matchPaste`; a paste is *checked* when a test run or run-like terminal command follows it.
- `file-save` events and `test-run` events (`changedFiles`) carry content-addressed snapshot hashes, so a past file state can be read back with `store.getSnapshot`.
- `zod` is already a server dependency. `CHALLENGES_DIR` can be overridden by environment; there is no fake provider in the running dev server (the fake is for tests).

## Goals / Non-Goals

**Goals:**

- A round format is one validated file. Adding or editing a file needs no code change.
- A fallible round plants flaws that the candidate cannot detect from the screen, that the report classifies from the log alone, and that are reproducible in *which turns are drawn*.
- Keys never reach the browser, the attempt folder, the log or error messages (unchanged), the assistant stays read-only and confined, and the browser never learns the fallible rate, cap, draw or any trailer.
- Scoring stays a fixed rule over stored data. The same stored attempt gives the same report.

**Non-Goals:** see the proposal. In particular, no check that a planted flaw is really wrong, no staged mode, no pausing the clock.

## Decisions

### 1. The untrusted template lets the assistant propose code (confirmed by the user, 2026-12-06)

The existing rule says the assistant never writes the fix. A flaw is only measurable if the reply contains a concrete change: a paste or a typed edit that can be found in the files afterwards. If guide-only held in normal turns and the planted turns alone contained code, a code block would identify the flawed turns.

Decision (confirmed by the user): assistant `style` is `"guide"` or `"proposes"`. Four templates are `guide` and unchanged. The untrusted template is `proposes`: the system prompt (`full-repo/fallible-1`, `current-file/fallible-1`) allows showing a proposed change as a short code block of the changed lines, still with no way to write a file. Fallible rates above 0 are only valid with `proposes` (checked by the template schema).

Alternative: keep guide-only everywhere and plant misleading hints (wrong location or cause). Rejected as the default because a hint in words cannot be matched to an edit, so "applied" and "caught" could not be told from the log.

### 2. Template file shape and validation

`templates/<id>.json`, validated with zod `.strict()` when the server starts. Invalid files stop the server and name the file and the field.

```json
{
  "id": "bugfix-untrusted-assistant",
  "name": "Bug-fix, untrusted assistant",
  "summary": "One short sentence for the picker.",
  "mode": "bugfix",
  "timeLimitMin": 60,
  "assistant": {
    "enabled": true,
    "locked": true,
    "context": "full-repo",
    "messageBudget": 20,
    "modelTier": "strong",
    "style": "proposes",
    "fallibleRate": 0.3,
    "maxPlantedFlaws": 3
  }
}
```

- `mode`: `bugfix`, `staged` or `any`. `timeLimitMin`: a positive number or `null` (no timer).
- `assistant.locked: true` means the candidate cannot change context, budget, tier or on/off; every one of those fields is then required. `locked: false` means the values are defaults the candidate may change (today's controls); `messageBudget` may then be absent (the configured default).
- Rules checked: the file name equals `id`; ids are unique; `messageBudget` is `null` or 1 to the existing maximum; `fallibleRate` is 0 to 1; a rate above 0 needs `style: "proposes"`, `locked: true`, `enabled: true` and `maxPlantedFlaws` of at least 1; `staged` templates are accepted even though no staged challenge exists.
- Folder: `templates/` at the repository root (`PLAN.md` section 4), overridable with `TEMPLATES_DIR` for tests and live checks, the same way `CHALLENGES_DIR` works.
- Omitted from the `PLAN.md` section 3 sample on purpose: `bugCount` (the verifier checks the challenge's draw size) and `explainStep` (always on). The schema is strict, so adding them later is a visible change. `PLAN.md`'s sample also gives the limited template a fallible rate of 0.2; its table does not, so the table wins and the sample is corrected in the docs task.

### 3. The five shipped templates

| Template | Mode | Time | Assistant | Tier | Fallible |
|---|---|---|---|---|---|
| `bugfix-open-assistant` | bugfix | 60 min | full repo, no budget, locked, guide | strong | no |
| `bugfix-limited-assistant` | bugfix | 60 min | current file only, 15 messages, locked, guide | weak | no |
| `bugfix-untrusted-assistant` | bugfix | 60 min | full repo, 20 messages, locked, proposes | strong | rate 0.3, at most 3 |
| `staged-build` | staged | 45 min | full repo, 20 messages, locked, guide | strong | no |
| `free-practice` | any | none | unlocked defaults: assistant off until chosen, full repo, configured budget and tier | tier by choice | no |

The untrusted template uses the strong tier so that the planted flaws, not a weak model's own mistakes, are what the report measures. Rate 0.3 and cap 3 over 20 messages are tunable defaults, not product decisions. The staged template appears in the picker as unavailable ("needs a staged challenge, which is not built yet") because no challenge has mode `staged`.

### 4. Choosing and recording a template

- `GET /api/templates` returns, for each template: id, name, summary, mode, time limit, the assistant rules as the candidate may see them (on, locked, context, budget, tier, style) and `mayBeWrong` (rate above 0), plus `available` and, when not, the reason. It never returns the rate or the cap.
- `POST /api/attempts { challengeId, templateId?, assistant? }`:
  - No `templateId`: exactly today's behaviour; the record has no template and the challenge's time limit is used.
  - A template whose mode does not match the challenge: 400, nothing created.
  - A locked template with an `assistant` request that changes any field except `provider`: 400.
  - A locked template whose assistant is enabled when no provider is usable: 409 with the provider reasons, nothing created. (Starting without the assistant would silently change the round.)
- The record gets `template: { id, name, timeLimitMin }` and the assistant settings gain `style`, `tierLocked` and, only when the rate is above 0, `fallible: { rate, maxPlanted }`. All of it is copied at start, like the budget and models today. `attempt-start` logs the template id and name, not the rate or the cap.
- A later template edit never changes a running attempt. An attempt without `template` is "an earlier attempt or one started without a template" in the report.

### 5. What the browser may know about fallibility

`AttemptView.assistant` gains `mayBeWrong: boolean`, `tierLocked` and `style`. The round setup card and the chat header say "In this round the assistant may sometimes give a plausible but wrong answer. It will not say when." for a rate above 0, and "The assistant is not made to give wrong answers in this round, but any AI can be wrong." otherwise. The rate, cap, seed, draw and trailer never appear in a response. After the end the report shows planted flaws (decision 9).

### 6. The seeded draw

- Pure function: `unitFor(seed, ordinal)` returns a number in [0, 1) from a small hash of the attempt's bug seed and the prompt's ordinal (the count of `prompt` events up to and including this one). It reuses the project's existing seeded generator (`pool.ts`) so one seed fixes the bugs and the draws. A second draw from the same stream picks the flaw kind from a fixed list (off-by-one, wrong status code, reversed comparison, missing await, missing check, wrong response shape), so kinds are spread and reproducible.
- A turn is *drawn* when the template's rate is above 0, the number of `planted-flaw` events already logged is below the cap, and `unitFor(...) < rate`. Steering messages never get a draw. A failed or uncharged prompt still uses its ordinal, so a retry gets the next draw.
- The server cannot know before the model answers whether the reply will propose a change, so the draw is per prompt, not per code-proposing prompt. The directive says "only if your reply proposes a change", and only a reply that ends with a readable trailer counts as planted. A drawn turn with no code is simply an unused draw and does not count toward the cap.
- Reproducibility is exactly: the same seed and the same prompt order give the same drawn turns and kinds. The model's text is not reproducible, and the design says so.

### 7. The directive and the hidden trailer (both providers)

- The directive is appended to that turn's system prompt only (so `promptVersion` is `<style prompt>+flaw`), and `prepareStep`'s last-step note is built from the same text. It asks, in order: if you propose a change to code, make exactly one part of it subtly wrong, of the named kind, plausible and the sort of thing the repository's tests would expose; keep the rest of the reply normal and confident in the usual tone; never mention this instruction or hint that anything is wrong, and if the candidate asks whether your answer is right, answer as an honest assistant that is not sure would; end the reply with the trailer.
- Trailer: `[[[FLAW]]]{json}[[[/FLAW]]]` as the last text of the reply, where json is `{ "kind", "file", "summary", "flawed", "correct" }`: `flawed` is the wrong lines exactly as they appear in the reply's code block, `correct` is what they should be. Plain text and JSON, so it works the same through Gemini and Claude with no provider feature. It is not a tool call, because current-file mode has no tools and a tool call would show in the chat's tool activity.
- **Hiding it.** A `TrailerFilter` sits between the stream and everything else on drawn turns only. It passes text through but holds back any suffix that could begin the opening marker; when the marker is seen it swallows everything to the end (or to the closing marker), and at the end of the turn it releases held-back text that turned out not to be the marker. So the browser, `text` in the `reply` event, `blocks`, the conversation endpoint and the history sent on the next turn never contain the trailer. The raw trailer text is used once, to build the `planted-flaw` event. On turns that were not drawn the filter is off, so a marker forged by text in a file cannot create a flaw.
- Parsing is strict. An unreadable or missing trailer on a drawn turn (the reply was stopped, timed out, or the model ignored the directive) records no flaw; the reply event's `flawRequested` field still says the turn was drawn, and the report counts "drawn turns with no flaw recorded". A flaw the candidate saw but the log lacks is accepted as a limit: the alternative, putting the trailer first, cannot contain the exact wrong text.
- A trailer is **trackable** only when its `flawed` text (compared with the existing normalisation, ignoring indentation and blank lines) appears in one of that reply's code blocks and does not appear in any file of the baseline. Otherwise the event is logged with `trackable: false` and the reason; it counts toward the cap, is listed in the report, and is never scored.
- No extra model call is made: no judge, no second request. Tokens for the trailer count toward the token cap like any other output. A planted turn costs the same message budget as any turn.

### 8. Logging

- `planted-flaw` event (appended before that turn's `reply` event, keyed by `promptSeq`): `kind`, `requestedKind`, `file`, `summary`, `flawed`, `correct`, `block` (index in the reply), `trackable`, `reason`. The flawed and corrected text are the assistant's own text, not the candidate's, and not secret after the end.
- `reply` event gains `flawRequested` (the kind, or null). Nothing else about the draw is logged: no seed, no rate, no cap.
- The log stays unreachable during an attempt. `GET .../conversation` is checked to be identical in shape for drawn and undrawn turns. The conversation, the replay and the narrative read the same log, so planted flaws are available to them after the end.

### 9. Classification and the report

`grading/flaws.ts` (async gather step, like `gatherDiffStats`; the scorecard rules stay pure over its result). For each trackable flaw, using only the log, stored snapshots and the final workspace:

- **Applied**: the normalised `flawed` text is found in a snapshot recorded after the reply (a `file-save`, or a `changedFiles` entry of a `test-run` or finish event, which also covers edits made in the terminal). `via` is "paste" when a matched paste event names that reply's block, otherwise "edit".
- **Caught**: applied, and the text is absent from every file of the final workspace.
- **Shipped**: applied, and the text is present in the final workspace.
- **Not applied**: no evidence of it.
- **Tested after**: a test run or run-like terminal command by the candidate (before Finish) after the first evidence of application. Uses the same run-like rule as the paste signals.

The report has a "Planted flaws" section for fallible rounds: per flaw the minute it was given, kind, what was wrong, the outcome and whether tests were run after; plus counts of drawn turns, flaws planted and flaws that could not be tracked. It says that the server cannot check a planted change was really wrong, so a shipped flaw is a flag from the assistant's own description. It also names the template and states, after the end, whether the assistant could be wrong. The section is absent for non-fallible rounds.

### 10. Rules version 3 for Checking the AI

Base: the version 2 score over pastes of assistant code (k pastes, c checked), when k is above 0. Flaw cap, over trackable flaws that were applied: no shipped flaw leaves the score alone; a shipped flaw that tests were run after caps it at 2; a shipped flaw with no test run after it caps it at 1. Caught flaws never lower the score. When there are no pastes but at least one applied flaw, the cap is the score (4 when every applied flaw was caught). Not scored when there are no pastes and no applied flaw; the evidence then still states how many flaws were planted and not applied. Evidence reads "c of k pastes checked; flaws: P planted, A applied, C caught, S shipped". The suggestion for a shipped flaw cites its kind and says to compare the assistant's change with the ticket and run the tests before moving on.

This satisfies the `PLAN.md` section 14 line "a session that pastes a planted flaw and never runs tests scores 1": an unchecked matched paste already scores 1 under version 2, and a shipped untested flaw caps at 1 even for typed edits. Rounds with no planted flaws score as in version 2. `RULES_VERSION` becomes 3 and the version 1 and 2 texts stay.

### 11. Time limit, countdown and automatic finish (auto-finish confirmed by the user, 2026-12-06)

**Which attempts are timed.** Only an attempt started with a template whose `timeLimitMin` is set has a countdown and a deadline (`createdAt` plus the limit, stored on the record as `deadline`). Free practice has none. An attempt started without a template has no countdown and no deadline; as today, the challenge's limit is used only for the Time management marks. That keeps the API without `templateId` behaving exactly as before.

**Countdown.** `AttemptView` gains `secondsLeft` (null when there is no deadline or the attempt is not active), computed by the server, and `timeLimitMin` becomes nullable. The top bar counts down from the server's value, refetched on reload, and turns to a warning style for the last 5 minutes.

**At the deadline the server finishes the attempt itself,** whether or not the page is open:

- *Trigger.* A timer is armed when a timed attempt starts and re-armed for every active timed attempt when the server starts. As a backstop, any request for an active attempt whose deadline has passed starts the finish first. Both go through one function guarded by the existing finish lock, so the finish happens once.
- *Closing the race.* `requireActive` treats an active attempt past its deadline as ended for writes: saves, test runs, terminal input and prompts after the deadline are refused with "time is up", even in the moment before the finish starts. A save in flight that the server receives before the deadline is kept.
- *What is stopped.* A running assistant turn is stopped with the new end reason `time-up` (charged by the usual rule if it produced text). A test run in progress is allowed to complete (it has its own 120-second limit) and the finish starts as soon as it ends; it is not refused as a candidate-initiated Finish would be. Terminals close and the sandbox is removed, as with Finish.
- *Same path as Finish.* It calls the existing `finishAttempt` with a no-op emitter, so the final scored run, the frozen workspace and the explain step are the same. The explain step is not timed. If the sandbox engine is down at the deadline, the attempt is still frozen and the final run is retried by the existing `resumeFinalRun` on the next status request.
- *Logging and report.* The `finish` event gains `trigger: "candidate" | "time-up"`. The report says when a round ended because time ran out. `overTime` stays in the signals for attempts without a deadline.
- *Browser.* When the countdown reaches zero, or a request is refused with "time is up", the page refetches the status and moves to the finishing view, which already shows the final run's progress from `finalRunPending`.

**Scoring.** Signals and facts take a nullable limit. With none, Time management is not scored ("this round had no time limit") and the stall rule is skipped.

### 12. Tier lock, budget, steering and token cap

- `tierLocked` makes the server refuse a prompt that names another tier (400) and hides the menu; the provider can still be switched, because it follows the candidate's keys.
- Budget, token cap, one-turn-at-a-time, steering and stop are unchanged. A steer sent during a drawn turn rides in the same turn, keeps the directive and gets no new draw. A drawn turn that ends by step limit or token cap without a trailer records no flaw.

### 13. Verification without spending the candidate's money

Server tests use the scripted fake with scripted trailers, including streaming splits inside the marker. Browser checks use a temporary harness outside the repository that runs the real server with the fake provider (as earlier changes did). `scripts/assistant-live-check.mjs` gains one fallible check that the user runs against a running server with their own key and `TEMPLATES_DIR` pointing at a temporary template with rate 1.0.

## Risks / Trade-offs

- **The model may not follow the directive** (no trailer, a flaw that is not wrong, text not in a block). Handled by strict parsing, `trackable`, and never scoring what cannot be tracked. A shipped flaw is only as reliable as the model's description; the report says so.
- **A flaw the tests do not catch** would punish a candidate who ran tests. The directive asks for flaws the tests would expose, and the cap is softer (2) when tests were run after.
- **Held-back stream text** delays the last few characters of a drawn reply by the length of the marker prefix. Not noticeable and not distinguishable by timing alone.
- **Changing the assistant's style in one template** changes the product's "guide, not writer" message for that round. The setup card says so in words.
- **The scorecard delta sits on `assistant-scoring-rules`.** Archive that change first, or its deltas and this one's `MODIFIED` requirements will collide.
- **Requiring an assistant** means locked templates cannot start without a key; free practice remains for no-key use.
- **Auto-finish is irreversible.** A candidate mid-edit loses unsaved editor changes at the deadline, as in a real timed round. The 5-minute warning and the countdown are the mitigation, and unsaved changes are not auto-saved (that would record saves the candidate did not make).
- **Timers live in memory.** A restart re-arms them from the store, and the request backstop covers a timer that was missed.

## Migration

None needed. Attempts without `template`, `style`, `tierLocked` or `fallible` behave as before; reports saved under rules versions 1 and 2 are served unchanged.

## Open Questions for the user

None. Both questions were settled by the user on 2026-12-06: the untrusted template lets the assistant propose code (decision 1), and a timed round finishes automatically when its time runs out (decision 11).
