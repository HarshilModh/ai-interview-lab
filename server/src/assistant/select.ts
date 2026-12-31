import { readAssistantConfig, type AssistantConfig, type Env, type ProviderName } from "../config.js";
import type { AIProvider, AssistantService, ProviderId, SavedKeys } from "./AIProvider.js";
import { allKnownKeys, providerKey, removeProviderKey, saveProviderKey, type ProviderKey } from "./credentials.js";
import { claudeProvider } from "./providers/claude.js";
import { geminiProvider } from "./providers/gemini.js";

/**
 * THE PROVIDER REGISTRY: "which providers exist, and which one should a new attempt use?"
 *
 * Every provider the server knows, in a fixed order (Gemini, then Claude). Each is built
 * with its own key, found by credentials.ts, or none; a provider without a key reports
 * itself as unusable and says why. This is the single place that knows the list.
 *
 * Hosted mode passes the keys of an account as `keyOf`, and why a provider has none.
 */
export function allProviders(
  cfg: AssistantConfig,
  keyOf: (provider: ProviderName) => ProviderKey | undefined = (p) => providerKey(cfg, p),
  reasons?: Record<ProviderName, string>,
): AIProvider[] {
  return [geminiProvider(cfg, keyOf("gemini"), reasons?.gemini), claudeProvider(cfg, keyOf("claude"), undefined, reasons?.claude)];
}

/** Saved keys in the settings file of this computer. */
function fileKeys(config: () => AssistantConfig): SavedKeys {
  return {
    kept: "file",
    save: async (provider, key) => saveProviderKey(config().credentialsFile, provider, key),
    remove: async (provider) => removeProviderKey(config().credentialsFile, provider),
    all: () => allKnownKeys(config()),
  };
}

/**
 * The provider a new attempt gets when the candidate doesn't choose one:
 *   1. the configured default (ASSISTANT_PROVIDER) if it is usable,
 *   2. otherwise the first usable provider in the list's order (Gemini, then Claude),
 *   3. otherwise none, and the attempt starts with the assistant off.
 */
export function pickDefault(providers: AIProvider[], cfg: AssistantConfig): AIProvider | undefined {
  const usable = providers.filter((p) => p.status().usable);
  return usable.find((p) => p.id === cfg.defaultProvider) ?? usable[0];
}

/**
 * An AssistantService over any list of providers. Both functions are called on every
 * request, so the answers always reflect the configuration and keys as they are now.
 * The real server passes the providers above; tests pass scripted fakes.
 */
export function assistantFrom(providers: () => AIProvider[], config: () => AssistantConfig, keys: SavedKeys = fileKeys(config)): AssistantService {
  return {
    providers,
    provider: (id: ProviderId) => providers().find((p) => p.id === id),
    defaultProvider: () => pickDefault(providers(), config()),
    config,
    keys,
  };
}

/**
 * This is what gets plugged into `Deps.assistant` in services.ts for local mode. Every call re-reads the
 * environment and the settings file, so there is nothing to restart when the candidate
 * saves or removes a key.
 */
export function configuredAssistant(env: Env = process.env): AssistantService {
  return assistantFrom(
    () => allProviders(readAssistantConfig(env)),
    () => readAssistantConfig(env),
  );
}
