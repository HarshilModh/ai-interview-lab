import { createAnthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import type { AssistantConfig, Tier } from "../../config.js";
import { ProviderUnavailableError, type AIProvider } from "../AIProvider.js";
import type { ProviderKey } from "../credentials.js";

// The message shown to the candidate when there is no key. Exported so tests can check
// that it tells them both ways to fix it (settings screen, or .env).
export const NO_CLAUDE_KEY =
  "No Anthropic API key. Save one in the assistant settings or set ANTHROPIC_API_KEY in .env.";

/**
 * THE SECOND REAL PROVIDER: Claude through an API key from the Claude Console.
 *
 * Built like geminiProvider: takes the configuration (model names, effort) and the key
 * found by credentials.ts (or undefined), and returns an AIProvider. The differences:
 *
 *   - The SDK client comes from Vercel's Anthropic adapter (`@ai-sdk/anthropic`), so the
 *     turn loop's `streamText`, tools, steering and limits work unchanged.
 *   - model() also returns `providerOptions`, Claude-only settings sent on every step:
 *       effort   how hard Claude thinks before answering (CLAUDE_EFFORT, default "low").
 *       thinking adaptive (Claude decides when to think), and `blockBinding: drop_block`.
 *     Why drop_block: on the last step the turn loop adds a line to the system prompt. The
 *     API treats that as editing the history its earlier thinking was produced from and, by
 *     default, refuses the request. With drop_block it drops those earlier thinking blocks
 *     on that one step instead; the model still sees all the text and tool results.
 *     (The adapter adds the beta header this option needs; a test checks that it does.)
 *
 * Safety points, as for Gemini: the key is passed explicitly, so the adapter never reads
 * ANTHROPIC_API_KEY by itself; no Anthropic-defined tools (web search, code execution,
 * text editor) are added, so a turn only has the three tools the turn loop passes; and
 * thinking is never shown (`display` is left at its default, omitted).
 *
 * `fetchImpl` is for tests only: a stand-in for the network, so a test can see exactly
 * what would be sent without sending it.
 */
export function claudeProvider(
  cfg: AssistantConfig,
  key: ProviderKey | undefined,
  fetchImpl?: typeof fetch,
  whyNone = NO_CLAUDE_KEY,
): AIProvider {
  return {
    id: "claude",
    // Usable exactly when a key exists. No network call: a wrong key is found by the first request.
    status: () => (key ? { usable: true, keySource: key.source } : { usable: false, reason: whyNone }),
    model(tier: Tier, recordedModelId?: string) {
      if (!key) throw new ProviderUnavailableError(whyNone);
      // A fresh client per call, so a key saved a moment ago is used straight away.
      const anthropic = createAnthropic({ apiKey: key.key, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
      // The recorded model if the attempt has one, otherwise the one configured for the tier.
      const modelId = recordedModelId ?? cfg.providers.claude.models[tier];
      // `satisfies` checks the names against the adapter's own option type while keeping
      // the object's plain (JSON-shaped) type, which is what `providerOptions` accepts.
      const options = {
        effort: cfg.providers.claude.effort,
        thinking: { type: "adaptive", blockBinding: { prefixMismatchBehavior: "drop_block" } },
      } satisfies AnthropicLanguageModelOptions;
      return { modelId, model: anthropic.languageModel(modelId), providerOptions: { anthropic: options } };
    },
  };
}
