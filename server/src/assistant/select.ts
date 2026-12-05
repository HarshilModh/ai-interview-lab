import { readAssistantConfig, type AssistantConfig, type Env } from "../config.js";
import type { AIProvider, AssistantService } from "./AIProvider.js";
import { geminiKey } from "./credentials.js";
import { geminiProvider } from "./providers/gemini.js";

/**
 * "Which provider should answer right now?"  Today there is only one (Gemini through
 * an API key), so this is short, but it is the single place that decision lives: when
 * a second provider (Claude) arrives, only this file learns to choose between them.
 * With no key, the provider it returns reports why it cannot be used.
 */
export function selectProvider(cfg: AssistantConfig): AIProvider {
  // geminiKey(cfg) looks for a key (environment, then settings file) and returns undefined
  // if there is none; geminiProvider then builds a provider that is usable or reports why not.
  return geminiProvider(cfg, geminiKey(cfg));
}

/**
 * This is what gets plugged into `Deps.assistant` in services.ts. Every call to
 * `provider()` re-reads the environment and the settings file, so there is nothing
 * to restart when the candidate saves or removes a key.
 */
export function configuredAssistant(env: Env = process.env): AssistantService {
  return {
    provider: () => selectProvider(readAssistantConfig(env)),
    config: () => readAssistantConfig(env),
  };
}
