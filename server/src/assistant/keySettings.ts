import { ASSISTANT_LIMITS, type ProviderName, type Tier } from "../config.js";
import { HttpError } from "../errors.js";
import type { AIProvider, AssistantService, ProviderId, SavedKeys } from "./AIProvider.js";
import { invalidKeyReason, type KeySource } from "./credentials.js";

/**
 * THE SETTINGS SCREEN'S SERVER SIDE.
 *
 *   GET    /api/assistant/settings              -> settingsView(): for each provider, is it
 *                                                  usable, where its key comes from and its
 *                                                  models; plus the defaults. NEVER a key.
 *   PUT    /api/assistant/settings/gemini-key   -> saveKey(): save that key
 *   DELETE /api/assistant/settings/gemini-key   -> removeKey(): delete it
 *   PUT    /api/assistant/settings/claude-key   -> the same for the Anthropic key
 *   DELETE /api/assistant/settings/claude-key
 *
 * The two keys are independent: saving or removing one never touches the other. When a
 * provider's key is set in the environment (GEMINI_API_KEY, ANTHROPIC_API_KEY) it wins,
 * so the screen can't change that key: PUT and DELETE for it are refused with 409 and
 * its entry says `canChangeKey: false`. The other provider's key can still be changed.
 *
 * Where a key is saved is the service's business: a file in local mode, the account in hosted mode.
 */

/** One provider as the settings screen shows it. */
export interface ProviderView {
  id: ProviderId;
  /** For people: "Google Gemini", "Anthropic Claude". */
  name: string;
  usable: boolean;
  /** Why it can't be used, when it can't. */
  reason: string | null;
  keySet: boolean;
  keySource: KeySource | null;
  canChangeKey: boolean;
  /** The model each tier would use. */
  models: Record<Tier, string>;
  /** The models' context window in tokens. */
  contextWindow: number;
}

export interface SettingsView {
  /** Every provider the server has, in a fixed order (Gemini, then Claude). */
  providers: ProviderView[];
  /** Where a saved key is kept, for the text next to the input. */
  keysKept: SavedKeys["kept"];
  /** What a new attempt gets when the candidate doesn't choose; null when no provider is usable. */
  defaultProvider: ProviderId | null;
  /** What a new attempt will get. Shown read-only. */
  defaults: { messageBudget: number; maxMessageBudget: number; tokenCap: number; tier: Tier };
}

const NAMES: Record<ProviderId, string> = { gemini: "Google Gemini", claude: "Anthropic Claude", fake: "Scripted test model" };
const ENV_VARS: Record<ProviderName, string> = { gemini: "GEMINI_API_KEY", claude: "ANTHROPIC_API_KEY" };

/** The two providers whose keys can be saved here (the scripted fake has no key). */
const isKeyProvider = (id: ProviderId): id is ProviderName => id === "gemini" || id === "claude";

function providerView(provider: AIProvider, service: AssistantService): ProviderView {
  const status = provider.status();
  const cfg = service.config();
  const block = provider.id === "claude" ? cfg.providers.claude : cfg.providers.gemini;
  // The provider's own model names when it can say them; the configured ones for a provider with no key.
  let models: Record<Tier, string>;
  try {
    models = { strong: provider.model("strong").modelId, weak: provider.model("weak").modelId };
  } catch {
    models = { ...block.models };
  }
  return {
    id: provider.id,
    name: NAMES[provider.id],
    usable: status.usable,
    reason: status.usable ? null : (status.reason ?? null),
    keySet: status.keySource !== undefined,
    keySource: status.keySource ?? null,
    canChangeKey: isKeyProvider(provider.id) && !cfg.providers[provider.id].envKey,
    models,
    contextWindow: block.contextWindow,
  };
}

export function settingsView(service: AssistantService): SettingsView {
  const cfg = service.config();
  return {
    providers: service.providers().map((p) => providerView(p, service)),
    keysKept: service.keys.kept,
    defaultProvider: service.defaultProvider()?.id ?? null,
    defaults: {
      messageBudget: cfg.messageBudget,
      maxMessageBudget: ASSISTANT_LIMITS.maxMessageBudget,
      tokenCap: cfg.tokenCap,
      tier: cfg.tier,
    },
  };
}

const envWins = (provider: ProviderName) => `The key is set in the environment (${ENV_VARS[provider]}) and cannot be changed here.`;

/** Save one provider's key from `{ key }`. Error messages never repeat the key. */
export async function saveKey(service: AssistantService, provider: ProviderName, body: unknown): Promise<SettingsView> {
  const cfg = service.config();
  if (cfg.providers[provider].envKey) throw new HttpError(409, envWins(provider));
  const key = (body as { key?: unknown } | undefined)?.key;
  const reason = invalidKeyReason(key);
  if (reason) throw new HttpError(400, reason);
  try {
    await service.keys.save(provider, (key as string).trim());
  } catch (e) {
    if (e instanceof HttpError) throw e; // the database is away: its message says to try again
    // A file-system message could include the path; ours is enough.
    throw new HttpError(500, "the key could not be saved");
  }
  return settingsView(service);
}

/** Remove one provider's saved key. The other provider's key is kept. */
export async function removeKey(service: AssistantService, provider: ProviderName): Promise<SettingsView> {
  const cfg = service.config();
  if (cfg.providers[provider].envKey) throw new HttpError(409, envWins(provider));
  try {
    await service.keys.remove(provider);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(500, "the key could not be removed");
  }
  return settingsView(service);
}
