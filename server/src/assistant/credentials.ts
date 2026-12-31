import fs from "node:fs";
import path from "node:path";
import type { AssistantConfig, ProviderName } from "../config.js";

/**
 * WHERE THE API KEYS COME FROM, AND HOW THEY ARE SAVED, IN LOCAL MODE.
 *
 * Each provider (Gemini, Claude) has its own key, and each key can live in one of
 * two places:
 *   1. the environment (GEMINI_API_KEY or ANTHROPIC_API_KEY, usually from the
 *      repo's .env file), or
 *   2. a small settings file in the user's home folder, written when the
 *      candidate pastes a key into the settings screen. Both keys share this
 *      file, one field each: {"geminiApiKey": "...", "anthropicApiKey": "..."}.
 * For each provider the environment wins. If both exist, the settings screen
 * can't change that provider's key (the other provider's key is unaffected).
 *
 * Rules this file exists to keep:
 *   - Keys never leave the server. Callers hand them straight to the AI SDK,
 *     and the browser is only ever told `source` ("environment" or
 *     "settings-file"), never a key.
 *   - The settings file is outside the repo and the attempts folder, so it
 *     can't be committed, shared or read back by the assistant's tools.
 *   - Only the current user can read it (see writeKeys).
 *
 * The functions below, in the order they are used:
 *   providerKey()        "which key should I use for this provider?" (environment, then file)
 *   readSavedKeys()      reads every key in the settings file
 *   invalidKeyReason()   "does this look like a key?" (called before saving)
 *   saveProviderKey()    sets one provider's key in the file   (settings screen: Save)
 *   removeProviderKey()  removes one provider's key            (settings screen: Remove)
 */

// Where a key came from. The browser is told this, and only this, about a key.
// "account": saved by an account of hosted mode (accounts/accountKeys.ts), which uses nothing else here
// but `invalidKeyReason`.
export type KeySource = "environment" | "settings-file" | "account";

// A key together with where it came from. Stays on the server.
export interface ProviderKey {
  key: string;
  source: KeySource;
}

// The name of each provider's field in the settings file. Gemini's name is the one the
// file has always used, so files saved before Claude existed are read unchanged.
const FIELD: Record<ProviderName, "geminiApiKey" | "anthropicApiKey"> = {
  gemini: "geminiApiKey",
  claude: "anthropicApiKey",
};

// The order fields are written in, so the file always looks the same.
const PROVIDERS: ProviderName[] = ["gemini", "claude"];

/** Longest key we accept. Real keys are about 40 (Gemini) or 110 (Anthropic) characters. */
const MAX_KEY_CHARS = 512;

/**
 * Every usable key in the settings file, by provider. A missing, unreadable or damaged
 * file, or a field that isn't a non-empty string, counts as no key: a broken file is
 * never an error, the provider is simply reported as having no key.
 */
export function readSavedKeys(file: string): Partial<Record<ProviderName, string>> {
  // Step 1: read the file's text. A missing file is normal (nobody has saved a key yet).
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return {};
  }
  // Step 2: parse it. Wrapped in try/catch because a hand-edited or half-written file
  // would make JSON.parse throw, and we must not crash the server over that.
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {}; // not valid JSON
  }
  // Only a plain object can hold keys (not null, a list, a number...).
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const keys: Partial<Record<ProviderName, string>> = {};
  for (const p of PROVIDERS) {
    const value = (parsed as Record<string, unknown>)[FIELD[p]];
    // An empty or whitespace-only key is treated the same as no key.
    if (typeof value === "string" && value.trim()) keys[p] = value.trim();
  }
  return keys;
}

/** One provider's key from the settings file, or undefined. */
export function readSavedKey(file: string, provider: ProviderName): string | undefined {
  return readSavedKeys(file)[provider];
}

/**
 * The one function the rest of the server calls to ask "which key should I use for
 * this provider?". Checked on every request (not once at startup), so saving or
 * removing a key in the settings screen takes effect immediately.
 */
export function providerKey(cfg: AssistantConfig, provider: ProviderName): ProviderKey | undefined {
  // Priority 1: a key in the environment (.env). It always wins for its provider.
  const envKey = cfg.providers[provider].envKey;
  if (envKey) return { key: envKey, source: "environment" };
  // Priority 2: a key saved from the settings screen.
  const saved = readSavedKey(cfg.credentialsFile, provider);
  // Neither? Return undefined, which callers treat as "this provider is off".
  return saved ? { key: saved, source: "settings-file" } : undefined;
}

/** Every key the server knows (environment and file, both providers). Used to redact logs. */
export function allKnownKeys(cfg: AssistantConfig): string[] {
  const saved = readSavedKeys(cfg.credentialsFile);
  const keys = PROVIDERS.flatMap((p) => [cfg.providers[p].envKey, saved[p]]);
  return keys.filter((k): k is string => typeof k === "string");
}

/** Why a key is unusable, or undefined when it looks like a key. Never echoes the key. */
export function invalidKeyReason(key: unknown): string | undefined {
  // Each message describes the problem without repeating the key, because the message
  // may be shown on screen or logged, and a key must never end up in either.
  if (typeof key !== "string" || key.trim() === "") return "the key is empty";
  if (key.trim().length > MAX_KEY_CHARS) return "the key is too long";
  // A real key is one unbroken string. Spaces or newlines mean something was pasted wrongly.
  if (/\s/.test(key.trim())) return "the key must not contain spaces or line breaks";
  return undefined; // looks fine (we can't know it is *valid* until the provider accepts it)
}

/**
 * Write the whole file, readable only by the current user: the folder is 0700 and the
 * file 0600. Written to a temporary file and renamed, so a crash never leaves half a file.
 */
function writeKeys(file: string, keys: Partial<Record<ProviderName, string>>): void {
  const dir = path.dirname(file);
  // 0o700 = only the owner can open the folder; 0o600 = only the owner can read/write the file.
  // chmod again in case the folder already existed with looser permissions.
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const body: Record<string, string> = {};
  for (const p of PROVIDERS) if (keys[p]) body[FIELD[p]] = keys[p];
  // Write to a temporary file first, then rename it over the real one. A rename is
  // all-or-nothing, so a crash mid-write can never leave a half-written key file.
  // The name includes the process id and the time so two saves can't collide.
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  try {
    // flag "wx" = create, and fail if it already exists (so we never write into someone else's file).
    fs.writeFileSync(tmp, JSON.stringify(body, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, file); // the swap: from this moment the new file is live
  } catch (err) {
    fs.rmSync(tmp, { force: true }); // don't leave a stray temp file holding a key
    throw err;
  }
  // Belt and braces: make sure the final file has the strict permissions even if
  // the system's default rules changed the temporary file's mode.
  fs.chmodSync(file, 0o600);
}

/**
 * Save one provider's key. The other provider's key, if saved, is kept. A damaged file
 * holds no readable keys, so saving over it starts a fresh file.
 */
export function saveProviderKey(file: string, provider: ProviderName, key: string): void {
  // Refuse bad input first, so we never write a file for a key that is obviously wrong.
  const reason = invalidKeyReason(key);
  if (reason) throw new Error(reason);
  writeKeys(file, { ...readSavedKeys(file), [provider]: key.trim() });
}

/**
 * Remove one provider's key. The other provider's key, if saved, is kept; when no key is
 * left the file is deleted. Removing a key that isn't saved is harmless.
 */
export function removeProviderKey(file: string, provider: ProviderName): void {
  const keys = readSavedKeys(file);
  delete keys[provider];
  // `force: true` means "no error if it's already gone", so removing twice is harmless.
  if (Object.keys(keys).length === 0) fs.rmSync(file, { force: true });
  else writeKeys(file, keys);
}
