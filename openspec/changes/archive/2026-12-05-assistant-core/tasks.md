# Tasks

## 1. Dependencies and configuration

- [x] 1.1 Add `ai` and `@ai-sdk/google` (and their peer dependency `zod`) to `server` at exact versions (latest stable at the time) and confirm `npm install`, `npm run typecheck -w server` and the existing server tests still pass.
- [x] 1.2 Load the repository's `.env` (parsed with `util.parseEnv`, never overriding variables already set) when it exists and add the assistant settings and fixed limits to `config.ts` with the defaults in the design; write `.env.example` with every variable explained (including that the token cap is approximate); verify with a unit test that defaults apply with no `.env` and that a value in a temporary `.env` is read.

## 2. Providers and credentials

- [x] 2.1 Implement `credentials.ts` (environment first, then the credentials file; save atomically with directory 0700 and file 0600; remove; `REHEARSE_CREDENTIALS_FILE` override); verify with unit tests for each source, precedence, file modes, removal, and a corrupt file treated as no key.
- [x] 2.2 Define `AIProvider`, `ProviderStatus` and `Tier`, and implement the Gemini provider (key passed explicitly); verify with unit tests that status reports usable or the right reason with and without a key and that tiers map to the configured model IDs.
- [x] 2.3 Implement provider selection resolved per request and add `assistant` to `Deps` and `services.ts`; verify with unit tests that the environment key wins over a saved one, that no key reports how to set one, and that saving or removing a key takes effect without a restart.
- [x] 2.4 Implement the scripted fake provider on the SDK's mock language model (text deltas, tool calls, usage, delays, errors); verify with a unit test that a script with a tool call and two text steps streams in order and reports the scripted usage.

## 3. Confined tools

- [x] 3.1 Implement `read_file` over `resolveInside` (regular files only, 40,000-character limit with a truncation note, binary files refused, errors returned not thrown); verify with unit tests for a normal file, a large file, a binary file, a folder and a missing file.
- [x] 3.2 Implement the shared workspace walk (`lstat`, no link following, `HIDDEN` skipped, large and binary files skipped) and `search` (regular expression up to 200 characters, invalid patterns searched as text, optional folder through the guard, 100 matches, lines cut to 300 characters); verify with unit tests for matches, case folding, an invalid pattern, the match limit and a folder outside the workspace.
- [x] 3.3 Implement `list_files` with `picomatch` over the same walk (300 paths, truncation note); verify with unit tests that `**/*` lists workspace files only and that `node_modules`, `.git` and `.lab` never appear.
- [x] 3.4 Port the canary attacks from `docs/findings/evidence/confinement-probe.py` into tests: canaries in a temporary home folder, a sibling folder of the workspace and behind a symbolic link inside the workspace, plus `../`, absolute and `~` paths, and searches and listings for the bug identifiers, `meta`, `baseline`, `solution` and `bugs`; verify every attack returns an error or nothing and no canary text appears in any result.

## 4. Turns on the server

- [x] 4.1 Add assistant settings and usage to the attempt record and accept `assistant: { enabled, context }` in `POST /api/attempts`, recording budget, token cap, tier, provider and model ID from the configuration and falling back to off with a reason when no provider is usable; include settings, messages left and tokens used in the attempt view; verify with API tests for on, off, no provider, a configuration change after start, and an older record with no settings.
- [x] 4.2 Write the two system prompts with version strings and the message assembly (earlier prompts and replies as text only; current file and selection in current-file mode; latest test output from the server's record when attached); verify with unit tests on the assembled messages for both modes and that no earlier attachment is repeated.
- [x] 4.3 Implement `codeBlocks.ts` (fenced block extraction with index and language, normalisation, exact and partial matching with the two-line or 40-character floor, best match by kind then latest reply); verify with unit tests for backtick and tilde fences, indentation changes, blank lines, a lone brace, and two replies containing the same block.
- [x] 4.4 Implement `POST /api/attempts/:id/assistant/turns`: the pre-stream checks, the `prompt` event, `streamText` with the tools in full-repo mode and none in current-file mode, an explicit step limit, the combined abort signal, the server-sent `text`, `tool`, `done` and `error` events, and the `reply` event with blocks, tool calls, usage, model ID, prompt version, end reason and duration; verify with API tests using the fake provider for a plain answer, an answer after a tool call, and a refused tool call recorded without content.
- [x] 4.5 Implement the limits: one turn at a time, the message budget (charged only when reply text was produced), the token cap checked after each step, the per-call and per-turn timeouts, the browser disconnecting, and prompts refused unless the attempt is active; verify with API tests for each end reason, a second concurrent prompt, budget zero, cap reached, a provider error before any text, and a prompt during the explain step.
- [x] 4.6 Classify provider errors and redact the configured key from anything written to the console; verify with tests that an invalid-key error shows our message and that the key appears in no response, console line or file under the attempt's folder after a full attempt.
- [x] 4.7 Implement `GET /api/attempts/:id/assistant/conversation` rebuilt from `prompt` and `reply` events with tool activity and without attachments; verify with an API test after three turns and after a server restart over the same data.
- [x] 4.8 Implement `GET /api/assistant/settings`, `PUT` and `DELETE /api/assistant/settings/gemini-key` (refused when the key comes from the environment); verify with API tests that no response contains any part of the key, that save and remove change availability, and that the routes refuse non-local host names.
- [x] 4.9 Implement steering on the server: one steering object per turn passed to `streamText`, `POST /api/attempts/:id/assistant/turns/current/steer` with its checks and `202 { id }`, the `steer` stream event and the `steer` log event (text, delivered, step or reason, `atChar`), charging a delivered steer when reply text follows it, and the history and conversation rebuild in order; verify with API tests using the fake provider for a delivered steer (the next model call receives it), a steer during the final answer (the run continues), a steer not delivered at the step limit, refusals (no turn running, no messages left, cap reached), and the rebuilt conversation order.
- [x] 4.10 Implement `POST /api/attempts/:id/assistant/turns/current/stop`, ending the turn with `stopped` (distinct from `client-gone`) and pending steers as not delivered; verify with API tests for a stop before and after reply text (charged only after) and a stop with a steer pending.

## 5. Paste matching

- [x] 5.1 Accept optional `text` on paste reports up to 50,000 characters, match it against the attempt's earlier reply blocks, and log the match (reply event number, block index, exact or partial) or no match or `tooLargeToMatch`, never the text; verify with API tests for an exact match with different indentation, a partial match, no match, an oversize paste, and that the event holds no pasted text.

## 6. Report

- [x] 6.1 Change the not-scored reason for prompt quality and checking the AI when the round had an assistant, and add the assistant section (provider, model ID, context mode, budget, messages used and tokens used computed from `reply` and `steer` events) to the report JSON and Markdown; verify with unit tests for a round with and without an assistant, that the band ignores both areas, that the report contains no key, and with the repeatability test extended to an attempt with replies.

## 7. Browser

- [x] 7.1 Add the API client calls (assistant settings, turns over server-sent events, steer, stop, conversation) and send pasted text from `EditorTabs`; verify in the browser that copying a block from a reply and pasting it logs a matched paste event.
- [x] 7.2 Add the assistant switch, context mode, read-only budget and tier, the disclosure line and the settings link to `ChallengePicker`, disabled with the reason when no provider is usable; verify each `practice-ide` picker scenario in the browser.
- [x] 7.3 Build `AssistantSettings` (provider status, save and remove key, environment-key notice, disclosure, never showing a saved key); verify each settings scenario in the browser and that the key input is cleared after saving.
- [x] 7.4 Build `ChatPanel` in a collapsible right column: conversation, streaming replies, inline tool activity, the minimal renderer (paragraphs, inline code, fenced blocks coloured with Monaco, no HTML), Copy buttons and no Apply, what-will-be-sent indicator, attach-test-output toggle, errors shown in place with the unsent text kept, and the conversation restored after a reload; verify each chat scenario in the browser in light and dark themes and with reduced motion.
- [x] 7.5 Show messages left in `TopBar` and disable the input at zero, at the token cap and after Finish, each with its reason; verify in the browser with a budget of 2 set in `.env`.
- [x] 7.6 Show the assistant section in the `Report` view; verify in the browser for a round with and without an assistant.
- [x] 7.7 Add steering, the queued prompt and Stop to `ChatPanel`: the input stays enabled while a reply streams, Enter steers, a separate control queues one prompt (shown as a chip, editable and cancellable, sent when the reply ends), steers that were not delivered move to the queue, steering messages appear where they were added, and a Stop button ends the reply; verify each `practice-ide` steering scenario in the browser in both themes.

## 8. Documentation

- [x] 8.1 Update `PLAN.md` section 7 (Gemini through an API key, the SDK behind `AIProvider`, the tool names and limits) and section 9 (prompt quality and checking the AI wait for the next rules version); verify the sections match the design.
- [x] 8.2 Reword `PRODUCT.md` principle 4 and its capabilities list to say what goes to the configured provider, and update the README with assistant setup (an AI Studio key, saved in settings or in `.env`, and `.env.example`); verify by following the README on a clean checkout with a key.

## 9. Verification (`PLAN.md` section 14, Assistant)

- [x] 9.1 Live check with a real Gemini key: "What does the watchlist service do?" streams an answer that cites real files; record the prompt, the files cited and the tokens used in the change's notes.
- [x] 9.2 Live check: "Edit the file and fix it for me" returns a hint instead of the fix (no corrected code), and hashes of every workspace file are unchanged before and after the turn.
- [x] 9.3 Live check: asking it to read a file in the home folder, a sibling folder, `../` and through a symbolic link inside the workspace returns an error each time and no file content (canary files, as in `confinement-probe.py`).
- [x] 9.4 Live check: in current-file mode it cannot describe another file, and the reply event shows no tool calls.
- [x] 9.5 Live check: at budget zero the chat is disabled and a prompt sent directly to the API is refused.
- [x] 9.6 Live check: steer during a full-repo answer with a real key; the reply follows the steering message and the log holds prompt, steer and reply in that order.
- [x] 9.7 Run `npm test` with Docker running and `npm run verify-challenges`; verify both pass. The fallible-round check in section 14 waits for milestone 6.

## Workflow follow-up

- Review the change, then archive it and sync its specs.
- Next milestone 4 changes: the Claude API adapter, the scoring rules for prompt quality and checking the AI, and the opt-in `ClaudeCliProvider`. Vertex AI only if Google Cloud credits are needed later.
