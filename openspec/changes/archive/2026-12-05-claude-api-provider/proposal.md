# Proposal

## Why

The assistant has one provider, Gemini, so the `AIProvider` seam has never been tested by a second implementation, and anything Gemini-specific in it would stay hidden until a later change depends on it. Claude through an Anthropic API key is the provider `PLAN.md` names next. It is also the only kind the hosted phase may use (section 12), and fallible mode (milestone 6) needs more than one model to compare against. The turn loop, tools, limits and logging already sit outside the provider, so adding Claude now is cheap, and it moves the Gemini-only parts (one key, one model list, Gemini wording) behind the seam while they are still few.

## What Changes

- **Claude as a second provider.** Claude through an Anthropic API key, using the Vercel AI SDK's Anthropic adapter (`@ai-sdk/anthropic`) behind `AIProvider`, like Gemini. The three confined tools, streaming, steering, Stop, the message budget, the token cap, the timeouts, paste matching and the log events work the same with either provider.
- **Claude tiers.** By default, strong is Claude Sonnet 5.5 (`claude-sonnet-5-5`) and weak is Claude Haiku 5.5 (`claude-haiku-5-5`). Both can be changed in `.env`.
- **Two keys, each from the environment or the settings screen.** `ANTHROPIC_API_KEY` sits next to `GEMINI_API_KEY`. The settings screen saves and removes each key separately in the same private credentials file, and an environment key still wins for its provider. Keys still never reach the browser, the attempt folder or the session log, and the key redaction also covers Anthropic keys.
- **The provider is chosen per round.** When both providers are usable, the challenge picker offers the choice. `ASSISTANT_PROVIDER` sets the default. The choice is the attempt's starting provider. When both are usable, the attempt records both providers' models and can switch between them for each prompt from the chat panel, as it already can between tiers; the conversation history is plain text, so the other provider continues the same conversation. When only one provider is usable, it is used with no choice shown. The disclosure line names every provider the attempt can use.
- **Provider-specific settings move into each provider.** Model names and the context window size are configured per provider. **BREAKING (configuration):** `ASSISTANT_MODEL_STRONG`, `ASSISTANT_MODEL_WEAK` and `ASSISTANT_CONTEXT_WINDOW` become `GEMINI_MODEL_STRONG`, `GEMINI_MODEL_WEAK` and `GEMINI_CONTEXT_WINDOW`; the old names are still read for Gemini when the new ones are unset.
- **Claude's errors and declines are explained.** An invalid key, rate limits or no credit, an overloaded service and a model not available to the key each get a message naming Anthropic. A request Claude declines on safety grounds ends with its own reason and a note, and is not charged when it produced no text.
- **Settings API per provider.** `GET /api/assistant/settings` lists each provider's status. Keys are saved and removed at `PUT` and `DELETE /api/assistant/settings/{provider}-key`. **BREAKING (internal API):** the browser is updated in the same change.
- **Docs.** `PLAN.md` section 7, the README's assistant setup, `.env.example` and `PRODUCT.md` (what leaves the machine, now naming the chosen provider).

Out of scope:

- The opt-in `ClaudeCliProvider` that runs the user's own `claude` binary (a later milestone 4 change).
- Scoring rules for prompt quality and checking the AI (a later milestone 4 change; the hands-on Chai Prep round it once waited for was dropped on 2026-12-05).
- Signing in with the Anthropic Console (`ant auth login`) instead of a key. The server passes a key to the adapter explicitly and does not read CLI profiles.
- Anthropic's own SDK (`@anthropic-ai/sdk`) and a second turn loop. The adapter keeps one loop for both providers. New Claude API features reach us only as the adapter adds them.
- Prompt caching, server-side refusal fallbacks, compaction and showing Claude's thinking. These are Claude features the assistant does not need yet; caching is noted as a follow-up in `design.md`.
- Switching provider in the middle of an attempt, and a currency cost estimate (token counts only, as before).
- Claude through Amazon Bedrock, Google Cloud Vertex AI or Microsoft Foundry.

Implements `PLAN.md` section 11 milestone 4 (the Claude API adapter, after the first part), using section 7 ("Read-only and confined, by enforcement", "What leaves the machine" and "Handicaps"), and re-runs the "Assistant" checks in section 14 with Claude, except the fallible-round check.

## Capabilities

### New Capabilities

None. Claude is a second provider of the existing `assistant` capability.

### Modified Capabilities

- `assistant`: providers (Gemini or Claude, each through its own key); keys are saved per provider; the provider is chosen per round and can be switched per prompt when both are usable; tiers are configured per provider; a declined request has its own end reason.
- `attempt-workspace`: starting an attempt accepts an optional provider and records it, and the start is refused when the named provider is unknown or not usable.
- `practice-ide`: the challenge picker offers the provider choice when more than one is usable; the settings screen shows each provider and saves or removes each key.

## Impact

- **Server:** `server/src/config.ts` (per-provider settings, `ASSISTANT_PROVIDER`); `server/src/assistant/credentials.ts` (two keys in one file); `AIProvider.ts` and `select.ts` (a provider registry, looked up by ID); a new `providers/claude.ts`; `providerErrors.ts` (Anthropic error kinds, messages and key redaction); `keySettings.ts` and the settings routes in `app.ts`; `attemptSettings.ts` (provider in the start request); `turn.ts` (the attempt's recorded provider, provider options for each call, the declined end reason, redaction with every key).
- **Web:** `ChallengePicker.tsx` (provider choice), `AssistantSettings.tsx` (two key sections), `Disclosure.tsx`, `api.ts` (settings types and key routes).
- **Dependency:** `@ai-sdk/anthropic` in `server`, pinned to an exact version that matches the installed `ai` and `@ai-sdk/provider` versions.
- **Configuration:** new `ANTHROPIC_API_KEY`, `ASSISTANT_PROVIDER`, `CLAUDE_MODEL_STRONG`, `CLAUDE_MODEL_WEAK`, `CLAUDE_CONTEXT_WINDOW` and `CLAUDE_EFFORT`; the Gemini model settings are renamed with fallbacks.
- **Records:** older attempts recorded `provider: "gemini"` and keep working unchanged; no migration.
- **Cost to the user:** Claude has no free tier, so every Claude request is billed to the user's Anthropic account. The settings screen and the README say so.
