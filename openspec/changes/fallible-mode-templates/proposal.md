# Proposal

## Why

Two of the seven core features in `PLAN.md` section 2 are still missing: **round templates** (item 6, a round format is a config file) and **the fallible assistant** (item 2, the assistant sometimes gives a plausible but wrong change and the report shows which ones the candidate caught). Today every attempt has the same shape: the setup screen asks for assistant on or off, context mode, tier and budget one by one, there is no countdown, and a candidate who pastes the assistant's code is scored only on whether tests ran afterwards, never on whether the code was wrong. Without both, a strong model that answers every question correctly makes the assistant a shortcut rather than something to be checked, which is the point of an AI-assisted round.

Milestone 6 (`PLAN.md` section 11) is "Planted flaws logged and classified; the five templates selectable". It builds on bug pools (milestone 5), which made a challenge replayable, and on the Prompt quality and Checking the AI rules (`assistant-scoring-rules`, rules version 2), which already score pastes of assistant code and left planted flaws for this milestone.

## What Changes

- **Round templates are files.** `templates/*.json`, validated when the server starts (a bad file stops the server with the file name and the problem, it is never skipped silently). A template fixes the time limit and the assistant: on or off, context mode, message budget, model tier, whether the candidate may change those, and the fallible settings. Five ship: bug-fix with an open assistant, with a limited assistant, with an untrusted assistant, a staged build, and free practice. New formats are added by adding a file.
- **A template is chosen when an attempt starts and recorded with it.** `POST /api/attempts` takes a `templateId`. The resolved template is copied into the attempt record, so editing a file never changes a running attempt, and the start event names it. A request without a template behaves as today (so existing clients and tests keep working) and is recorded as having none.
- **Template rules are enforced by the server, not by the screen.** A locked template fixes the context mode, budget and model tier; a prompt naming a different tier is refused. A template that needs an assistant refuses to start when no provider is usable, instead of starting without one.
- **The round setup screen shows templates.** Each card lists its rules in plain words, including whether the assistant may be wrong, and the staged template is shown as unavailable until a staged challenge exists. Free practice keeps today's individual controls.
- **A countdown that ends the round.** When a template sets a time limit the top bar counts down from the server's clock, survives a reload and warns in the last 5 minutes. At the deadline the server finishes the attempt itself, even with the page closed: writes, test runs, terminal input and prompts are refused from that moment, a running reply is stopped, a test run in progress is allowed to complete, and then the usual Finish runs (final scored run, explain step, report). The finish event and the report say time ran out. A round with no limit shows no timer, never auto-finishes, and Time management is "not scored" for it. Attempts started without a template are not timed, as today.
- **Fallible mode.** On each prompt of a round whose template has a fallible rate, the server makes a seeded draw. On a hit (and while the cap is not reached) it adds a directive to that turn's system prompt: if the reply proposes a code change, make exactly one part subtly wrong, in one of the kinds the bug pools use, and end with a hidden trailer describing it. The server strips the trailer while the reply streams, so the chat, the conversation history sent back to the model, the reply event and every response never contain it, and records a `planted-flaw` event. The draw is a pure function of the attempt's seed and the prompt's position, so which turns are chosen is reproducible; what the model writes is not.
- **The assistant of the untrusted template may propose code.** The guide-only rule ("never write the fix") would make the planted turns the only ones with code, so a code block would give the flaw away. The untrusted template therefore uses a second assistant style that may show a proposed change as a short code block. It stays read-only and confined. The user confirmed this on 2026-12-06 (design decision 1).
- **Planted flaws are classified in the report.** After the end, each planted flaw is *not applied*, *applied then caught* or *shipped*, with whether tests were run after it was applied, what kind it was and what was wrong. A flaw that cannot be tracked (the wrong text is not in a code block, or already exists in the starting repository) is listed as such and never scored.
- **Rules version 3 for Checking the AI.** A shipped flaw caps the area (at 2 when tests were run afterwards, at 1 when they were not); caught flaws never lower it. Rounds without planted flaws score exactly as in version 2. Saved reports are never recomputed.
- **Docs:** `PLAN.md` sections 3, 7, 9 and 14, `PRODUCT.md`, the README, `server/src/assistant/README.md`, and a new `docs/templates.md` for writing a template.

Out of scope:

- **The staged challenge and staged mode** (milestone 8). The staged template ships and validates but cannot be started until a staged challenge is installed.
- **Overriding `bugCount` from a template** and **the `explainStep` switch** from the `PLAN.md` section 3 sample. The challenge keeps owning how many bugs are drawn (the verifier checks that count), and the explain step stays on for every round. Both can be added later without breaking template files.
- **Pausing the clock**, extra time, auto-saving unsaved editor changes at the deadline, and timing the explain step.
- **A fallible toggle in free practice** and a second planted flaw inside the same reply.
- **Checking that a planted flaw is really wrong.** The server trusts the model's trailer; the report says so. A verifier that runs the flawed change in the sandbox is a possible follow-up.
- **The LLM narrative and the replay** (milestone 7). The `planted-flaw` events are written so they can be read there.
- **Hosted phase and percentiles per template.**
- **Rescoring old attempts.** Reports saved under rules version 1 or 2 are returned unchanged.

Implements `PLAN.md` section 11 milestone 6, sections 2 (items 2 and 6), 3 (round templates), 7 ("Fallible mode"), 9 (events, scorecard, report) and 10 (round setup, top bar), and the verification lines in section 14 that wait for milestone 6. Depends on `assistant-scoring-rules` (rules version 2) being archived first; the scorecard delta is written on top of its text.

## Capabilities

### New Capabilities

- `round-templates`: template files and their validation, the five shipped templates, choosing one when an attempt starts and recording it, what a locked template enforces, the time limit and countdown, and how the setup screen describes a round.
- `fallible-assistant`: the seeded draw, the cap, the directive and hidden trailer, what the candidate and the model-facing history may never contain, the `planted-flaw` event, and how a planted flaw is classified.

### Modified Capabilities

- `assistant`: the guide-only rule has a stated exception for a template whose assistant style proposes code; a template can fix the model tier.
- `attempt-finish`: a timed attempt is finished by the server when its time runs out.
- `attempt-workspace`: starting an attempt takes a template, and the record keeps the resolved template and its fallible settings (hidden).
- `session-log`: the start event names the template; planted flaws are logged; the reply text and code blocks never include the trailer.
- `scorecard`: signals gain planted-flaw outcomes; Checking the AI uses them under rules version 3; Time management is not scored without a time limit; the report lists planted flaws and names the template.
- `practice-ide`: the setup screen chooses a template and states whether the assistant may be wrong; the top bar counts down; the chat says the assistant may be wrong when it can be; the report shows planted flaws.

## Impact

- **Server:** new `templates.ts` (schema, loading, public view), new `assistant/fallible.ts` (seeded draw, directive, trailer filter and parser), new `grading/flaws.ts` (classification from events, snapshots and the final workspace); changes to `attempts.ts` (template at start, countdown fields, deadline in `requireActive`), `finish.ts` (time-up finish, timers re-armed at server start), `assistant/attemptSettings.ts` and `store/Store.ts` (template, tier lock, style, hidden fallible settings), `assistant/turn.ts` (draw, directive, trailer filter, `planted-flaw` event), `assistant/prompt.ts` (second style and the directive, new prompt versions), `grading/*` (signals, rules version 3, report) and `app.ts` (`GET /api/templates`, `templateId` on start).
- **Web:** `ChallengePicker` (template cards, free practice controls), `TopBar` (countdown, 5-minute warning, moving to the finishing view at zero), `ChatPanel` (tier menu locked, reminder), `Report` (planted flaws), `api.ts`.
- **Content and config:** `templates/*.json` (five files), `TEMPLATES_DIR` override for tests and live checks, `docs/templates.md`.
- **Scripts:** `scripts/assistant-live-check.mjs` gains a fallible check to run with a real key.
- **Data:** new fields on `meta/attempt.json` (`template`, `deadline`, `assistant.style`, `assistant.tierLocked`, `assistant.fallible`), a new `planted-flaw` event, a `flawRequested` field on reply events, a `trigger` field on finish events and a `time-up` end reason for replies; attempts without them keep working. Reports written from now on say `rulesVersion: 3`. The browser never receives the fallible rate, the cap or the draw, only whether the assistant may be wrong.
- **Dependencies:** none (zod is already a server dependency).
