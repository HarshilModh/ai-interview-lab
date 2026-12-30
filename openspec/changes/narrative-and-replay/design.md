# Design

## Context

See `proposal.md` for why. What the code already gives this change:

- **The log has what the replay needs.** `meta/events.jsonl` (`LabEvent`: `seq`, `ts`, `type`, `data`) holds `file-save` with a `snapshot` hash per save (`app.ts`), `test-run` with per-test results, the score and `changedFiles` (a manifest of every file that differs from `baseline/`, each with a snapshot hash or `deleted`, from `changedManifest` in `attempts.ts`), `prompt` and `steer` with their text, `reply` with its text, blocks, model and usage, `paste` with `match.replySeq`, `planted-flaw`, `terminal-cmd`, `finish`, `explain-submit`, `report` and `attempt-end`. Snapshots are content-addressed through `Store.getSnapshot`. `baseline/` is kept after the end.
- **The report is a pure function of stored data** (`grading/report.ts`, `buildReport`). `reportFor` (`finish.ts`) serves the saved `meta/report.json` when it exists and only regenerates when it does not. Repeatability tests compare everything but `generatedAt`. `Signals` already carry `seq` for prompts (`PromptSignal`) and pastes (`PasteSignal`), but the other areas only keep minutes and counts.
- **Providers sit behind `AIProvider`** (`assistant/AIProvider.ts`): `model(tier, modelId?)` returns an AI SDK `LanguageModel`. `providerErrors.ts` classifies and redacts errors. Tests use the scripted fake (`providers/fake.ts`, built on `MockLanguageModelV4`, stream only).
- **The web app routes by URL hash** (`#/attempt/<id>`), shows `Report.tsx` for an ended attempt and has a read-only file browser for ended attempts (`browsingFiles` in `App.tsx`). `EditorTabs` takes `readOnly`.

## Goals / Non-Goals

**Goals:**
- The replay and the links are pure functions of the stored attempt, so the same attempt always gives the same timeline, file states and links.
- Nothing is appended to the log or written into `report.json` after the end. Regeneration tests stay as they are.
- The narrative is one optional server call with a fixed contract that the scripted fake can drive in tests.

**Non-Goals:**
- A general event viewer or a debugging tool for the log. Labels are written for the candidate.
- Caching or indexing the replay for very long sessions beyond what is described under risks.
- Any change to how events are written during an attempt.

## Decisions

### 1. Replay is computed on read on the server, in three small reads

`server/src/replay/timeline.ts` turns the events into steps `{ seq, minute, kind, label, ... }` plus the per-step data the browser needs for chat, tests and terminal (prompt and reply text, test results, command text). `server/src/replay/files.ts` answers "files changed at step N" and "content of path P at step N". The routes are:

- `GET /api/attempts/:id/replay`: the timeline (all steps, with chat, test and terminal data inline).
- `GET /api/attempts/:id/replay/files?at=N`: changed, added and deleted paths at step N.
- `GET /api/attempts/:id/replay/file?at=N&path=P`: one file's content at step N.

The browser derives chat, tests and terminal at a step by filtering the timeline it already has (`seq <= N`). Only file content is fetched per step, because sending every snapshot up front would be large.

*Alternatives:* one endpoint returning the whole state at each step (too big, repeats unchanged files); building a replay bundle at Finish (adds work and a file at the end, and would not exist for attempts already ended).

### 2. File state rule: the latest save or run manifest wins, per path

For path P at step N, look at events with `seq <= N` that mention P: a `file-save` of P (its `snapshot`) or a `test-run` whose `changedFiles` lists P (its `hash`, or `deleted`). The most recent one gives the content. A `test-run` whose manifest omits a path that an earlier event changed means the path is back to its baseline content. With no such event, the content comes from `baseline/`. "Changed at step N" is the set of paths whose content differs from the baseline under this rule.

This makes terminal edits appear at the next test run (the only time the server reads the whole workspace) and keeps saves exact. A manifest entry without a hash (file over 1 MiB or not a regular file) is shown as "changed, content not kept".

*Alternative:* saves only. Rejected because fixes made in the terminal would never appear, and section 14 scoring already counts them.

### 3. Path checks reuse the workspace rules

`path` is resolved with the existing `resolveInside` against the baseline tree, so `../` and absolute paths are rejected as on the file API. Snapshots are only read by hashes that appear in the attempt's own events, never by a hash the browser sends.

### 4. Hidden data in the timeline

Labels and step data are built from an allow-list per event kind, not by passing `data` through. `attempt-start` drops template fallible settings (they are not logged there today, and the allow-list keeps it that way). `planted-flaw` shows kind, file and summary, as the report does after the end. `reply` text is already stripped of the trailer when logged. Events of unknown kinds appear with a generic label and no data.

### 5. Feedback links: a separate pure function, applied on read

`server/src/replay/links.ts` exports `feedbackLinks(events, report, record)` (the record gives the bug ids, the bug-to-test mapping and the start time, which the report does not hold) returning `{ areas: Partial<Record<AreaKey, number[]>>, suggestions: number[][], tickets: Record<string, number | null> }`. `reportFor` returns `{ ...report, links }`; `writeReport`, `report.json` and `report.md` are untouched. It needs only the stored report (areas, signals, tickets, bug tests) and the events, so it works for reports saved under rules versions 1–3.

Which events each area links to (first link is where the replay opens):

| Area | Links |
|---|---|
| Reproduce before fixing | the first test run or test-like terminal command; with none, the `finish` event |
| Task breakdown | the run that newly fixed the most bugs (first such run on a tie) |
| Testing discipline | a run left with a regression at the end, else the run preceded by the most saves |
| Code quality | the first save of each file no fix needed and of each protected file changed, else the final run |
| Time management | the run that fixed each bug, then the event that ends the longest stall |
| Prompt quality | each broad prompt, then each prompt that was not specific |
| Checking the AI | each shipped planted flaw, then each unchecked paste |

A ticket links to the first run where all of its tests pass (null if never). A suggestion links to its area's events. These rules mirror the signals code, so they are implemented next to it and use the same helpers where possible (for example the "test-like terminal command" check).

*Alternative:* adding `seq` fields to `Signals` and storing links in the report. Rejected: it changes `report.json`, so older reports would have no links and the repeatability fixture would change.

### 6. Narrative: one call, JSON in plain text, checked by zod

`server/src/narrative/` builds the input, calls the model, validates and stores.

- **Model:** the round's provider if `status().usable`, else `defaultProvider()`. Strong tier, using the model the attempt recorded for that provider when it has one, otherwise the configured one.
- **Call:** `streamText` with a system prompt (versioned, like the assistant's `prompt.ts`) and one user message, no tools, `maxOutputTokens` 8,000 (thinking models count their thinking against it, so the 2,000 first planned could cut the JSON off) and a 120 s abort timeout. The text is collected and parsed as JSON (a fenced block is accepted) and validated with zod against `{ overview: string, areas: { key: AreaKey, text: string }[] }`. This works the same for Gemini, Claude and the stream-only fake, unlike provider-specific structured output.
- **Citations:** the model is told to cite events as `[#17]`. After parsing, each `[#n]` is checked against the log's sequence numbers. The stored narrative keeps the text and a list of `{ seq, found }` per paragraph. The browser renders found ones as replay links and the rest as plain text. Paragraphs for keys that are not scored areas in the report are dropped. A missing paragraph for a scored area is allowed and shown as "no paragraph written".
- **Input:** report summary (areas with score, rule and evidence, band, tickets with status and kind, suggestions, signals) and a compact log: one line per event, `#seq m<minute> <kind> <short summary>` (prompt text cut to 300 characters, reply text cut to 200, test runs as passed of total plus names of failing target tests, saves as path only). Above about 600 lines, consecutive saves of the same file are merged into one line. No file content and no snapshot is sent.
- **Storage:** `Store` gets `putNarrative(id, narrative, markdown)` and `getNarrative(id)`; `FsStore` writes `meta/narrative.json` and `meta/narrative.md` atomically (write then rename), only after validation succeeds. The record holds provider, model, `generatedAt`, prompt version, token usage, the paragraphs and the citation checks.
- **API:** `GET /api/attempts/:id/narrative` returns the saved narrative or `null` plus whether one can be written now and, if not, why. `POST` writes one and returns it. Both 409 before the end. A per-attempt in-memory lock refuses a second `POST` while one runs. Errors use `classifyProviderError` and are redacted.

*Alternatives:* AI SDK structured output (`Output.object`) — provider differences and the fake's stream-only mock make it harder to test; writing the narrative into `report.json` — breaks the "LLM never touches the report" line and repeatability.

### 7. Web: replay route and report links

- Route `#/attempt/<id>/replay/<seq>`. `App.tsx` parses it next to the existing attempt route. The replay screen loads the timeline once, keeps the current step in the hash (`history.replaceState` while scrubbing, so back goes to the report), and fetches file lists and content per step with a small cache.
- Layout follows the IDE: changed-file list on the left, read-only `EditorTabs` in the centre, chat and tests on the right, terminal commands below, a scrubber across the top with markers by kind using the existing tokens. Left and right arrow keys step events; Home and End go to the ends. Each marker has a text label for screen readers.
- `Report.tsx`: area rows, suggestions and tickets get a "Show in replay" link when they have one; a narrative section with the button, the label and the paragraphs under each area (the overview at the top).
- Design follows `DESIGN.md` and both themes, checked in the browser as in earlier milestones.

## Risks / Trade-offs

- **[Saves are coarse]** The replay shows saved and run states only, not typing. → Said on the replay screen; keystroke logging is out of scope.
- **[Terminal edits appear late]** A file changed in the terminal shows up at the next test run, not when it was changed. → Labelled in the step ("changes found at this run"); the rule is exact for everything the score uses.
- **[Large logs]** A long session can have thousands of events, making the timeline response large. → The timeline is built once per request from a file that is already read whole by the report; reply and prompt texts are included because the chat needs them. If this becomes slow, the timeline can be cached in memory per ended attempt, since an ended attempt's log no longer changes.
- **[Model invents events or restates scores]** → Citations are checked against the log, paragraphs for unknown areas are dropped, scores are always rendered from the report, and the narrative is labelled as the model's text.
- **[Cost]** Each narrative is a paid call on the user's key. → Only on request, with the button showing the provider and model; a rewrite is a separate click.
- **[Prompts leave the machine again]** The candidate's prompts are sent to the provider a second time. → Same provider and key the user chose for the assistant when usable; no file contents; noted in the docs.
- **[Links disagree with signals]** Link rules re-derive what the signals decided. → Tests build sessions for each area and check that the linked event is the one the signal used; shared helpers where possible.

## Migration Plan

No migration. Old attempts get the replay and links from their existing logs. Attempts upgraded from the earliest layout (a `migrated` event and no early history) replay from that point, and the replay says the log starts partway through. No stored file is rewritten. Rolling back removes the routes and screens; `meta/narrative.*` files left behind are ignored.
