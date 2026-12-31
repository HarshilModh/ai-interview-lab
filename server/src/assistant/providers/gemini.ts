import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { AssistantConfig, Tier } from "../../config.js";
import { ProviderUnavailableError, type AIProvider } from "../AIProvider.js";
import type { ProviderKey } from "../credentials.js";

// The message shown to the candidate when there is no key. Exported so tests can check
// that it tells them both ways to fix it (settings screen, or .env).
export const NO_GEMINI_KEY =
  "No Gemini API key. Save one in the assistant settings or set GEMINI_API_KEY in .env.";

/**
 * THE REAL PROVIDER: Gemini through an API key from Google AI Studio.
 *
 * Takes the configuration (for the model names) and the key (found by
 * credentials.ts, or undefined if there isn't one) and returns an AIProvider:
 *   - status():  "usable" if there is a key, otherwise why not.
 *   - model(t):  builds the SDK's Gemini client with the key, and returns the model
 *                configured for tier t (strong or weak) plus its name, which is
 *                recorded on every reply.
 *
 * Two safety points: the key is passed explicitly, so the SDK never reads a key from
 * the environment by itself; and no built-in Gemini tools (web search, code
 * execution) are switched on, so the only tools a turn has are the ones we pass.
 */
export function geminiProvider(cfg: AssistantConfig, key: ProviderKey | undefined, whyNone = NO_GEMINI_KEY): AIProvider {
  return {
    id: "gemini",
    // Usable exactly when a key exists. Only the key's *source* is reported, never the key.
    // No network call is made: a wrong key is discovered by the first real request.
    status: () => (key ? { usable: true, keySource: key.source } : { usable: false, reason: whyNone }),
    model(tier: Tier, recordedModelId?: string) {
      // Callers should check status() first, but fail loudly rather than send a request without a key.
      if (!key) throw new ProviderUnavailableError(whyNone);
      // Create the Gemini client with this key. A fresh client per call is cheap, and it means
      // a key saved a moment ago is used straight away.
      const google = createGoogleGenerativeAI({ apiKey: key.key });
      // The model name: the one the attempt recorded at its start if given, otherwise the one
      // configured (.env) for the tier. Strong and weak tiers map to two models.
      const modelId = recordedModelId ?? cfg.providers.gemini.models[tier];
      // We pass no tools or "grounding" options here; the turn loop supplies only our three tools.
      return { modelId, model: google.languageModel(modelId) };
    },
  };
}
