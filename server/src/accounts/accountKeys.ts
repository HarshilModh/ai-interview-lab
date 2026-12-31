import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { AssistantOf } from "../assistant/AIProvider.js";
import type { ProviderKey } from "../assistant/credentials.js";
import { allProviders, assistantFrom } from "../assistant/select.js";
import { readAssistantConfig, type Env, type ProviderName } from "../config.js";
import { ASK_FOR_MS, whileAway, type Db } from "../store/db.js";

/**
 * AI KEYS IN HOSTED MODE: each account has its own, encrypted in the database.
 *
 * AES-256-GCM, with a new random nonce for every save. Whose key it is and for which provider is
 * part of what is authenticated, so a row that is copied to another account or provider does not
 * open there. The secret comes from REHEARSE_SECRET and is not in the database.
 */

const VERSION = 1;
const NONCE = 12;
const TAG = 16;
const boundTo = (owner: string, provider: ProviderName) => Buffer.from(JSON.stringify(["ai key", VERSION, owner, provider]));

/** `secret` is 32 bytes. The result is: version, nonce, tag, encrypted key. */
export function seal(secret: Buffer, owner: string, provider: ProviderName, key: string): Buffer {
  const nonce = randomBytes(NONCE);
  const c = createCipheriv("aes-256-gcm", secret, nonce, { authTagLength: TAG });
  c.setAAD(boundTo(owner, provider));
  const text = Buffer.concat([c.update(key, "utf8"), c.final()]);
  return Buffer.concat([Buffer.from([VERSION]), nonce, c.getAuthTag(), text]);
}

/** The key, or null when it was made with another secret, for somebody or something else, or was changed. */
export function unseal(secret: Buffer, owner: string, provider: ProviderName, sealed: Uint8Array): string | null {
  const b = Buffer.from(sealed);
  if (b.length <= 1 + NONCE + TAG || b[0] !== VERSION) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", secret, b.subarray(1, 1 + NONCE), { authTagLength: TAG });
    d.setAAD(boundTo(owner, provider));
    d.setAuthTag(b.subarray(1 + NONCE, 1 + NONCE + TAG));
    return Buffer.concat([d.update(b.subarray(1 + NONCE + TAG)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const COMPANY: Record<ProviderName, string> = { gemini: "Gemini", claude: "Anthropic" };
const noKey = (p: ProviderName) => `No ${COMPANY[p]} API key. Save one in the assistant settings.`;
const unreadable = (p: ProviderName) => `Your saved ${COMPANY[p]} API key can no longer be read. Save it again in the assistant settings.`;

/** The assistant of each account. Loaded for every request, so a saved key counts at once. */
export function accountAssistant(db: Pick<Db, "query">, secretText: string, env: Env = process.env): AssistantOf {
  const secret = Buffer.from(secretText, "base64url");
  const ask: Db["query"] = (sql, values) => whileAway(() => db.query(sql, values) as Promise<any>, Date.now() + ASK_FOR_MS);
  // The one place where the keys of this computer are left out: those in the environment, and the settings file.
  const config = () => ({ ...readAssistantConfig({ ...env, GEMINI_API_KEY: undefined, ANTHROPIC_API_KEY: undefined }), credentialsFile: "" });

  return async (owner) => {
    const keys: Partial<Record<ProviderName, ProviderKey>> = {};
    const reasons = { gemini: noKey("gemini"), claude: noKey("claude") };
    for (const { provider, sealed } of await ask<{ provider: ProviderName; sealed: Uint8Array }>("select provider, sealed from ai_keys where owner = $1", [owner])) {
      const key = unseal(secret, owner, provider, sealed);
      if (key) keys[provider] = { key, source: "account" };
      else reasons[provider] = unreadable(provider);
    }
    return assistantFrom(() => allProviders(config(), (p) => keys[p], reasons), config, {
      kept: "account",
      all: () => Object.values(keys).map((k) => k.key),
      save: async (provider, key) => {
        await ask("insert into ai_keys (owner, provider, sealed) values ($1, $2, $3) on conflict (owner, provider) do update set sealed = excluded.sealed", [owner, provider, seal(secret, owner, provider, key)]);
        keys[provider] = { key, source: "account" };
      },
      remove: async (provider) => {
        await ask("delete from ai_keys where owner = $1 and provider = $2", [owner, provider]);
        delete keys[provider];
        reasons[provider] = noKey(provider);
      },
    });
  };
}
