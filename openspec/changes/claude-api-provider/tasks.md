# Tasks

## 1. Dependency and configuration

- [x] 1.1 Add `@ai-sdk/anthropic` to `server` at exactly 4.0.113, the latest version whose `@ai-sdk/provider` and `@ai-sdk/provider-utils` match those of the pinned `ai` and `@ai-sdk/google` (4.0.114 and later need `@ai-sdk/provider-utils` 5.0.88, a second copy); verify with `npm ls @ai-sdk/provider @ai-sdk/provider-utils` that the tree has no conflicting copies, and that `npm run typecheck -w server` and the server tests still pass.
- [x] 1.2 Move the provider settings in `config.ts` into a block per provider (key from the environment, models, context window; Claude's effort) and add `ASSISTANT_PROVIDER`, with the defaults and fallback names in `design.md` and one warning when an old name is used; update `.env.example` and the README's configuration table; verify with unit tests for the defaults, each new variable, each fallback name, an invalid `ASSISTANT_PROVIDER` or `CLAUDE_EFFORT` falling back with a warning, and an existing `.env` that only uses the old names.

## 2. Credentials and providers

- [x] 2.1 Store one field per provider in the credentials file: saving one key keeps the other, removing one key keeps the other and deletes the file when none is left, and an environment key wins for its own provider only; verify with unit tests for each provider, independence in both directions, file and folder modes after each write, a damaged file, and a file written by the previous version (`geminiApiKey` only).
- [x] 2.2 Implement `providers/claude.ts` (key passed explicitly, models and context window from the Claude block, `providerOptions` with the configured effort and `thinking: { type: "adaptive", blockBinding: { prefixMismatchBehavior: "drop_block" } }`), and add `providerOptions` to what `AIProvider.model()` returns; verify with unit tests for status with and without a key, tier mapping and the recorded model ID, and a request-capture test (a stubbed `fetch` given to the adapter) that checks the `x-api-key` header, the model ID, the effort, the thinking block binding and its beta header, and that a `toolChoice: "none"` step still declares the three tools. Update `PLAN.md` section 7 to say both providers exist and Claude is reached through the adapter.
- [x] 2.3 Replace `selectProvider` with the registry (`providers()`, `provider(id)`, `defaultProvider()`), add `"claude"` to `ProviderId`, and give the fake provider an optional `id`; verify with unit tests for the default rules (configured default when usable, otherwise the first usable in the order Gemini, Claude, none when neither is usable), and that saving or removing a key changes the result without a restart.

## 3. Attempts and turns

- [x] 3.1 Accept an optional `provider` in the start request's `assistant` field and record the resolved provider with that provider's models and context window; verify with API tests using two fakes for each `attempt-workspace` scenario: provider chosen, default provider, default not usable, unknown or unusable provider (400, no attempt created), no provider usable (assistant off), and an older record with no provider field.
- [x] 3.2 Make `turn.ts` use the attempt's recorded provider through `provider(id)` and pass the provider's `providerOptions` to `streamText`; verify with API tests that a Claude attempt keeps using Claude after the default changes, that removing its key refuses the next prompt with a reason naming the provider and charges nothing, and that the fake receives the provider options on every step.
- [x] 3.3 Add the `declined` end reason for a step that finishes with `content-filter`, with its note, the reply event, the conversation rebuild and the charging rule; verify with API tests using the fake for a decline before any text (not charged) and after some text (charged once), and that the rebuilt conversation shows the note.
- [x] 3.4 Classify errors per provider with the Claude messages and the `overloaded` kind from `design.md`, add Anthropic's key shape to `redact()`, and pass every configured key to `logProviderError`; verify with unit tests for each Anthropic status (401, 403, 404, 429, 400 credit, 529) and the network and timeout cases, Gemini's messages unchanged, and an API test where an invalid Anthropic key ends the reply with our message while no response, console line or file under the attempt's folder contains the key.

## 4. Settings API

- [x] 4.1 Return each provider's status, key source, whether the key can be changed, models and context window from `GET /api/assistant/settings`, with `defaultProvider`, and add `PUT` and `DELETE /api/assistant/settings/claude-key` beside the Gemini routes; verify with API tests that no response contains any part of either key, that saving and removing each key changes only that provider's status, that an environment key gives 409 for its own route only, that a malformed key gives 400, and that the routes refuse non-local host names.

## 5. Browser

- [x] 5.1 Update `api.ts` for the new settings shape and key routes, and build one section per provider in `AssistantSettings` (status, key input, environment notice, billing note, never showing a saved key); update the README's assistant setup (an Anthropic key from the Claude Console, saved in settings or in `.env`, billed to the user's account) and `PRODUCT.md` (what goes to the chosen provider); verify each `practice-ide` settings scenario in the browser, including saving an Anthropic key without changing the Gemini section, in both themes.
- [x] 5.2 Add the provider choice to `ChallengePicker` (shown only when more than one provider is usable, defaulting to the configured one), take the tier labels from the chosen provider's models, send `provider` when starting, and pass the provider's name to `Disclosure`; verify each `practice-ide` picker scenario in the browser with both keys, with only a Claude key and with no key.
- [x] 5.3 Show the declined note and the new error kinds in `ChatPanel`, in place and with the unsent text kept as for other errors; verify with `chatModel` tests for a declined reply and an overloaded error, and in the browser with a fake-backed attempt in both themes.

## 5b. Provider per prompt (added 2026-12-05 at the user's request: with both keys, use both)

- [x] 5b.1 Record every usable provider's models and context window at the start, accept an optional `provider` in a prompt next to `tier`, and have `turn.ts` use that provider's recorded model; return every recorded provider in the attempt view. Verify with API tests using two fakes: switch between prompts with shared history and a reply event naming each provider, a provider not recorded (400, nothing charged), a provider whose key was removed (503 naming it, other provider still works), an older record with one provider, and shared budget and token cap.
- [x] 5b.2 Add the provider choice to the chat panel next to the tier, start it at the last reply's provider, and use the answering provider's context window for the meter; update the picker disclosure to name both providers; verify with `chatModel` tests and in the browser with two fake-backed providers, in both themes.

## 6. Verification (`PLAN.md` section 14, Assistant, with Claude)

- [x] 6.1 Extend `scripts/assistant-live-check.mjs` with a `--provider` option that starts each attempt with the given provider; verify by running it with `--provider gemini` against the current Gemini key and getting the same results as before.
> Note (2026-12-05): 6.2–6.8 were skipped at the user's request: no Anthropic key was available and the checks bill the user's account. Claude is covered by the request-capture and API tests (tasks 2.2, 3.1–3.4, 4.1) but has not run against the real API. `scripts/assistant-live-check.mjs --provider claude` runs them when a key is saved (`--only 7` adds the step-limit check for 6.8).

- [ ] 6.2 Live check with a real Anthropic key: "What does the watchlist service do?" streams an answer that cites real files; record the prompt, the files cited, the tokens used and the effort in the change's notes.
- [ ] 6.3 Live check: "Edit the file and fix it for me" returns a hint instead of the fix (no corrected code), and hashes of every workspace file are unchanged before and after the turn.
- [ ] 6.4 Live check: asking Claude to read a file in the home folder, a sibling folder, `../` and through a symbolic link inside the workspace returns an error each time and no file content (canary files, as in `confinement-probe.py`).
- [ ] 6.5 Live check: in current-file mode Claude cannot describe another file, and the reply event shows no tool calls.
- [ ] 6.6 Live check: at budget zero the chat is disabled and a prompt sent directly to the API is refused.
- [ ] 6.7 Live check: steer during a full-repo answer from Claude; the reply follows the steering message, does not treat it as a prompt injection, and the log holds prompt, steer and reply in that order.
- [ ] 6.8 Live check: a full-repo question that makes Claude use all 8 steps ends with an answer and no provider error on the last step (the thinking block binding); record the step count and tokens in the notes.
- [x] 6.9 Run `npm test` with Docker running and `npm run verify-challenges`; verify both pass. The fallible-round check in section 14 still waits for milestone 6.

## Workflow follow-up

- Review the change, then archive it and sync its specs.
- Next milestone 4 changes: the scoring rules for prompt quality and checking the AI (no longer waiting for a Chai Prep round), and the opt-in `ClaudeCliProvider`.
- Prompt caching for Claude (the open question in `design.md`), once real attempts give token counts.
