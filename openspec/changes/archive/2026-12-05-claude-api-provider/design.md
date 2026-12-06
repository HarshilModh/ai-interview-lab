# Design

## Context

See `proposal.md` for why. The assistant-core change (archived as `2026-12-05-assistant-core`) built everything around one provider:

- `AIProvider` (`server/src/assistant/AIProvider.ts`) returns an AI SDK `LanguageModel` and its model ID for a tier. `AssistantService.provider()` returns the single provider. `select.ts` always builds Gemini.
- `turn.ts` runs one `streamText` loop for every provider: the three tools, `stopWhen` (8 steps or the token cap), `prepareStep` (on the last step, `toolChoice: "none"` and an extra system prompt line), steering through `experimental_createSteering`, `maxRetries: 0`, and the abort signal. It refuses a prompt with 503 when `deps.assistant.provider().id` differs from the recorded provider.
- Gemini-only pieces: `AssistantConfig.envGeminiApiKey`, one `models` map and one `contextWindow`; the credentials file holds `{ "geminiApiKey": ... }`; `providerErrors.ts` messages say "Gemini" and redaction knows only Google's key shape; the settings view, routes and web screens deal with one Gemini key.

The Anthropic adapter (`@ai-sdk/anthropic` 4.0.113, checked in the published package) depends on the same `@ai-sdk/provider` (4.0.40) and `@ai-sdk/provider-utils` (5.0.87) as our pinned `ai` and `@ai-sdk/google`, knows `claude-sonnet-5-5` and `claude-haiku-5-5`, sends `toolChoice: "none"` as Anthropic's `tool_choice: {type: "none"}` with the tools still declared, maps `stop_reason: "refusal"` to the finish reason `content-filter`, passes thinking blocks back between steps by default (`sendReasoning: true`), and accepts `effort` and `thinking` (including `display` and `blockBinding`) as provider options.

Two Claude API rules matter for the loop as it is:

- **The history-editing check.** On Sonnet 5.5 and Haiku 5.5, a request that replays a thinking block after the system prompt, the tools or an earlier message changed since that block was produced is refused with a 400 for accounts created on or after 2026-08-31 (older accounts are not checked by default). Our last step changes the system prompt, and that step replays the thinking blocks from earlier steps of the same turn.
- **Thinking is always on.** Sonnet 5.5 rejects `thinking: {type: "disabled"}`; both models think adaptively, and thinking tokens are billed as output tokens. With the default `display: "omitted"`, thinking arrives as reasoning parts with empty text, and longer notes Sonnet 5.5 writes between tool calls also arrive that way.

## Goals / Non-Goals

**Goals:**
- One turn loop for both providers. Anything provider-specific comes from the `AIProvider`, never from `if (provider === ...)` in `turn.ts`.
- Each attempt records the models and context window of every provider usable at its start, as it records its tiers' models. A prompt names the provider (and tier) that answers it; later configuration or default changes do not change which models an attempt can use.
- Adding a third provider later means a new file in `providers/`, a configuration block and a credentials field, with no change to the turn loop, the routes' shape or the picker's logic.

**Non-Goals:**
- Showing Claude's thinking or its progress notes in the chat.
- Retrying failed calls, server-side refusal fallbacks, or falling back to the other provider.
- Validating a key by calling the provider when it is saved (the first real request discovers a bad key, as for Gemini).

## Decisions

### 1. Vercel's Anthropic adapter behind `AIProvider`

Claude is reached through `@ai-sdk/anthropic`, created per call with the key passed explicitly (`createAnthropic({ apiKey })`), exactly as Gemini's provider does. The adapter would otherwise read `ANTHROPIC_API_KEY` by itself, which would bypass our precedence rules and the settings file.

- *Alternative: Anthropic's own SDK with a second tool loop.* First-party support and every new API feature immediately, but steering, the step and token limits, the last-step rule, timeouts and event recording would have to be written twice and kept identical. Chosen against with the user on 2026-12-05.
- The version is pinned exactly, like `ai` and `@ai-sdk/google`, at 4.0.113: later versions need a newer `@ai-sdk/provider-utils` than `ai` uses, which would put a second copy in the tree. Upgrading the adapter later means upgrading `ai` and `@ai-sdk/google` with it.

### 2. A provider registry instead of one provider

`AssistantService` becomes:

```ts
interface AssistantService {
  providers(): AIProvider[];                 // every known provider, fixed order: gemini, claude
  provider(id: ProviderId): AIProvider | undefined;
  defaultProvider(): AIProvider | undefined; // configured default if usable, else first usable
  config(): AssistantConfig;
}
```

Each call re-reads the configuration and the credentials file, so a saved key still works without a restart. `ProviderId` gains `"claude"`. `resolveAssistantSettings` takes the provider from the request (400 when unknown or unusable), or `defaultProvider()`, or starts with the assistant off when there is none. `turn.ts` looks up `provider(s.provider)` instead of comparing IDs; a missing or unusable provider keeps the current 503 with a reason that names it.

**Per-prompt provider.** At the start, `resolveAssistantSettings` records, for every usable provider, its two models and its context window (`providers: { gemini: {models, contextWindow}, claude: {...} }`); `provider`, `modelId`, `models` and `contextWindow` keep describing the starting provider, so older records and readers are unchanged. A prompt may carry `provider` next to `tier`; without one it uses the starting provider. `turn.ts` looks the provider up in the registry, takes the recorded model for that provider and tier, and refuses (400) a provider the attempt did not record, or (503, naming it) one that is no longer usable, charging nothing. The history sent to the model is rebuilt from the session log as text, with no provider-specific blocks, so any provider can continue a conversation another one started. The token cap and the message budget are shared across providers. The attempt view lists every recorded provider with its models and context window, and the chat panel offers the provider switch only when there is more than one.

The scripted fake gets an optional `id`, so tests can register two fakes under `gemini` and `claude` and check selection and pinning without network calls.

### 3. Configuration per provider, old names kept as fallbacks

```ts
interface ProviderConfig { envKey?: string; models: Record<Tier, string>; contextWindow: number }
interface AssistantConfig {
  providers: { gemini: ProviderConfig; claude: ProviderConfig & { effort: ClaudeEffort } };
  defaultProvider: ProviderId;            // ASSISTANT_PROVIDER, "gemini" when unset or unknown
  tier; messageBudget; tokenCap; credentialsFile;   // unchanged, shared by both providers
}
```

| Setting | Variable | Default |
|---|---|---|
| Gemini models | `GEMINI_MODEL_STRONG`, `GEMINI_MODEL_WEAK` (fall back to `ASSISTANT_MODEL_STRONG`, `ASSISTANT_MODEL_WEAK`) | unchanged |
| Gemini context window | `GEMINI_CONTEXT_WINDOW` (falls back to `ASSISTANT_CONTEXT_WINDOW`) | 1,048,576 |
| Claude key | `ANTHROPIC_API_KEY` | none |
| Claude models | `CLAUDE_MODEL_STRONG`, `CLAUDE_MODEL_WEAK` | `claude-sonnet-5-5`, `claude-haiku-5-5` |
| Claude context window | `CLAUDE_CONTEXT_WINDOW` | 1,000,000 |
| Claude effort | `CLAUDE_EFFORT` (`low`, `medium` or `high`) | `low` |
| Default provider | `ASSISTANT_PROVIDER` (`gemini` or `claude`) | `gemini` |

The message budget, token cap and starting tier stay shared: they are rules of the round, not of a provider. The fallbacks keep existing `.env` files working; a warning is logged once when an old name is used.

### 4. One credentials file, one field per provider

The file becomes `{ "geminiApiKey"?: string, "anthropicApiKey"?: string }`. `saveKey(file, provider, key)` reads the current file, sets one field and writes the whole file atomically with the same modes as today (folder 0700, file 0600). `removeKey(file, provider)` removes one field and deletes the file when no field is left. A damaged file still counts as no keys; saving over it starts a fresh file. Old files are read unchanged, and an older build that reads a file with both fields simply ignores `anthropicApiKey`, so rolling back is safe.

- *Alternative: one file per provider.* Simpler writes, but two files to protect and clean up, and the current file name and path are already documented.

### 5. Provider-specific call options come from the provider

`AIProvider.model()` also returns optional `providerOptions`, which `turn.ts` passes to `streamText` unchanged. Gemini returns none. Claude returns:

```ts
{ anthropic: { effort: cfg.providers.claude.effort,
               thinking: { type: "adaptive", blockBinding: { prefixMismatchBehavior: "drop_block" } } } }
```

- **`drop_block` keeps the last-step rule.** On the last step the system prompt gains a line, which the history-editing check counts as an edit. `drop_block` makes the API drop the earlier steps' thinking blocks on that step instead of refusing the request; the model still sees all the text and tool results. The other steps change nothing, so their thinking is kept.
  - *Alternative: give the last-step note as an appended message.* No edit, but the change would apply to Gemini too, and Sonnet 5.5 can read text placed after tool results as a prompt injection.
  - *Alternative: stop sending thinking back (`sendReasoning: false`).* Avoids the check on every step, but loses the reasoning between tool calls on every step instead of only the last.
  - The adapter must send the `thinking-binding-controls-2026-08-01` beta header with this option. A test captures the outgoing request (a stubbed `fetch` given to `createAnthropic`) and checks both the header and the field, so a future adapter version that drops either fails the test instead of failing live.
- **`effort: "low"` by default.** The assistant answers questions and gives hints; Anthropic suggests `low` for chat, where the models skip thinking on simple requests, and `medium` for multistep tool use. Thinking tokens count against `maxOutputTokens` (8,000) and the attempt's token cap, so a lower level keeps replies fast and the cap meaningful. `CLAUDE_EFFORT` can raise it if the live checks show weak answers.
- **Thinking stays hidden.** `display` is left at its default (`omitted`). Reasoning parts are already ignored by `turn.ts`; nothing changes there.

### 6. Declined requests get their own end reason

A step that finishes with `content-filter` ends the turn with a new end reason, `declined`, and the note "The provider declined this request." The existing charging rule already does the rest: a reply is charged only when it produced text. Gemini's safety stops also arrive as `content-filter`, so they get the same treatment. `declined` is added to `EndReason`, to the reply event, to the conversation rebuild and to the chat's notes.

### 7. Errors and redaction per provider

`classifyProviderError(err, providerId, modelId)` keeps its kinds and adds `overloaded`:

| Anthropic answer | Kind | Message (Claude wording) |
|---|---|---|
| 401, or 403 `permission_error` | `invalid-key` | The Anthropic API key was refused. Check the key in the assistant settings or `ANTHROPIC_API_KEY` in `.env`. |
| 429, or 400 saying the credit balance is too low | `quota` | The Anthropic rate limit or credit was reached. Wait and try again, or check your plan and billing in the Claude Console. |
| 404 `not_found_error` | `model-not-found` | The model "…" is not available with this key. Check `CLAUDE_MODEL_STRONG` and `CLAUDE_MODEL_WEAK` in `.env`. |
| 529 `overloaded_error` | `overloaded` | Anthropic is busy right now. Try again in a moment. |

The Gemini messages keep their wording. `redact()` gains Anthropic's key shape (`sk-ant-` followed by 20 or more key characters), and `turn.ts` passes every configured key to `logProviderError`, not only the attempt's provider's key.

### 8. Settings API and screen

`GET /api/assistant/settings` returns:

```ts
{ providers: { id: ProviderId; name: string; usable: boolean; reason: string | null; keySet: boolean;
               keySource: KeySource | null; canChangeKey: boolean; models: Record<Tier, string>;
               contextWindow: number }[];
  defaultProvider: ProviderId | null;   // what a new attempt gets without a choice; null if none usable
  defaults: { messageBudget; maxMessageBudget; tokenCap; tier } }
```

Keys are saved and removed at `PUT` and `DELETE /api/assistant/settings/gemini-key` and `/api/assistant/settings/claude-key`, with the same rules as today (409 when the key comes from the environment, 400 for a malformed key, local host names only). The screen shows one section per provider (Google Gemini, Anthropic Claude), each with its status, its key input and the billing note. The picker shows a provider choice only when more than one provider is usable, takes the tier labels from the chosen provider's models, and passes the chosen provider's name to `Disclosure`.

## Risks / Trade-offs

- [The adapter lags the Claude API or changes behaviour in an update] → It is pinned exactly; the request-capture test (Decision 5) and the live checks run on every upgrade.
- [`drop_block` is not honoured, so a last step is refused on newer accounts] → The request-capture test checks it on every run; the live checks include a turn that reaches the step limit. If it still fails, fall back to an appended last-step message for Claude only.
- [Sonnet 5.5 reads a steering message as a prompt injection, because the AI SDK puts it after tool results] → The steering live check with Claude watches for this. If it happens, the steering text gets a short framing line that marks it as the candidate's own message.
- [Safety classifiers decline ordinary debugging prompts] → The decline is shown plainly and not charged; finding and fixing bugs in source code is within Anthropic's allowed use. Declines are visible in the reply events, so they can be counted later.
- [Thinking at `low` effort gives weaker hints than Gemini] → The effort is configurable; the live checks compare the watchlist question's answer with Gemini's.
- [Claude has no free tier, so every request costs the user money] → The message budget and token cap bound each attempt; the settings screen and README say requests are billed to the user's account.
- [A stray `ANTHROPIC_API_KEY` in the user's shell is picked up without them meaning to] → The settings screen shows that the key comes from the environment, as it does for Gemini.

## Migration Plan

1. Existing `.env` files keep working through the fallback names; `.env.example` and the README show the new names.
2. Existing credentials files and attempt records need no change.
3. Rollback: revert the change. Old attempts still say `provider: "gemini"`; attempts started with Claude would show their assistant as unavailable on an older build, which is the existing behaviour for an unknown provider.

## Open Questions

- Prompt caching for Claude. Each step resends the conversation, so a cache breakpoint on the system prompt and tools could cut input costs within a turn. It needs measured token counts from real attempts first; it changes no spec and can be a follow-up.
- Whether to show Sonnet 5.5's progress notes between tool calls (`display: "updates"`). The chat already shows tool activity; decide after using it.
