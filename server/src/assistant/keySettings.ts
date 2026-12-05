import { ASSISTANT_LIMITS, type Tier } from "../config.js";
import { HttpError } from "../errors.js";
import type { AssistantService } from "./AIProvider.js";
import { invalidKeyReason, removeGeminiKey, saveGeminiKey } from "./credentials.js";

/**
 * THE SETTINGS SCREEN'S SERVER SIDE.
 *
 *   GET    /api/assistant/settings             -> settingsView(): is it usable, where the key
 *                                                 comes from, the defaults. NEVER the key.
 *   PUT    /api/assistant/settings/gemini-key  -> saveKey(): write the credentials file
 *   DELETE /api/assistant/settings/gemini-key  -> removeKey(): delete it
 *
 * When GEMINI_API_KEY is set in the environment it wins, so the screen can't change the
 * key: PUT and DELETE are refused with 409 and the view says `canChangeKey: false`.
 */

export interface SettingsView {
  provider: string;
  usable: boolean;
  /** Why it can't be used, when it can't. */
  reason: string | null;
  keySet: boolean;
  keySource: "environment" | "settings-file" | null;
  canChangeKey: boolean;
  /** What a new attempt will get. Shown read-only. */
  defaults: { messageBudget: number; maxMessageBudget: number; tokenCap: number; tier: Tier; models: Record<Tier, string> };
}

export function settingsView(service: AssistantService): SettingsView {
  const provider = service.provider();
  const status = provider.status();
  const cfg = service.config();
  return {
    provider: provider.id,
    usable: status.usable,
    reason: status.usable ? null : (status.reason ?? null),
    keySet: status.keySource !== undefined,
    keySource: status.keySource ?? null,
    canChangeKey: !cfg.envGeminiApiKey,
    defaults: {
      messageBudget: cfg.messageBudget,
      maxMessageBudget: ASSISTANT_LIMITS.maxMessageBudget,
      tokenCap: cfg.tokenCap,
      tier: cfg.tier,
      models: { ...cfg.models },
    },
  };
}

const ENV_WINS = "The key is set in the environment (GEMINI_API_KEY) and cannot be changed here.";

/** Save the key from `{ key }`. Error messages never repeat the key. */
export function saveKey(service: AssistantService, body: unknown): SettingsView {
  const cfg = service.config();
  if (cfg.envGeminiApiKey) throw new HttpError(409, ENV_WINS);
  const key = (body as { key?: unknown } | undefined)?.key;
  const reason = invalidKeyReason(key);
  if (reason) throw new HttpError(400, reason);
  try {
    saveGeminiKey(cfg.credentialsFile, key as string);
  } catch {
    // A file-system message could include the path; ours is enough.
    throw new HttpError(500, "the key could not be saved");
  }
  return settingsView(service);
}

export function removeKey(service: AssistantService): SettingsView {
  const cfg = service.config();
  if (cfg.envGeminiApiKey) throw new HttpError(409, ENV_WINS);
  try {
    removeGeminiKey(cfg.credentialsFile);
  } catch {
    throw new HttpError(500, "the key could not be removed");
  }
  return settingsView(service);
}
