import fs from "node:fs";
import path from "node:path";
import type { AssistantConfig } from "../config.js";

/**
 * WHERE THE GEMINI API KEY COMES FROM, AND HOW IT IS SAVED.
 *
 * There are two places a key can live:
 *   1. the environment (GEMINI_API_KEY, usually from the repo's .env file), or
 *   2. a small settings file in the user's home folder, written when the
 *      candidate pastes a key into the settings screen.
 * The environment wins. If both exist, the settings screen can't change the key.
 *
 * Rules this file exists to keep:
 *   - The key never leaves the server. Callers hand it straight to the Gemini
 *     SDK, and the browser is only ever told `source` ("environment" or
 *     "settings-file"), never the key.
 *   - The settings file is outside the repo and the attempts folder, so it
 *     can't be committed, shared or read back by the assistant's tools.
 *   - Only the current user can read it (see saveGeminiKey).
 *
 * The functions below, in the order they are used:
 *   geminiKey()       "which key should I use?"   (reads environment, then file)
 *   readSavedKey()    reads the settings file     (called by geminiKey)
 *   invalidKeyReason  "does this look like a key?" (called before saving)
 *   saveGeminiKey()   writes the settings file    (settings screen: Save)
 *   removeGeminiKey() deletes the settings file    (settings screen: Remove)
 */

// Where a key came from. The browser is told this, and only this, about the key.
export type KeySource = "environment" | "settings-file";

// A key together with where it came from. Stays on the server.
export interface GeminiKey {
  key: string;
  source: KeySource;
}

// The shape of the settings file on disk: {"geminiApiKey": "..."}.
// The `?` means the field may be missing, which is how a damaged file is handled.
interface CredentialsFile {
  geminiApiKey?: string;
}

/** Longest key we accept. Real keys are about 40 characters. */
const MAX_KEY_CHARS = 512;

/**
 * The key saved in the settings file, or undefined when there is no file or it
 * cannot be used (unreadable, not JSON, no key). A broken file is never an error:
 * the assistant is simply reported as having no key.
 */
export function readSavedKey(file: string): string | undefined {
  // Step 1: read the file's text. A missing file is normal (nobody has saved a key yet).
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return undefined; // no file yet: simply "no key saved"
  }
  // Step 2: parse it. Wrapped in try/catch because a hand-edited or half-written file
  // would make JSON.parse throw, and we must not crash the server over that.
  try {
    // The file looks like {"geminiApiKey": "..."}. Anything else counts as no key.
    const parsed = JSON.parse(raw) as CredentialsFile;
    // `parsed?.` copes with the file holding `null`; the typeof check copes with a number etc.
    const key = typeof parsed?.geminiApiKey === "string" ? parsed.geminiApiKey.trim() : "";
    // An empty or whitespace-only key is treated the same as no key.
    return key ? key : undefined;
  } catch {
    return undefined; // not valid JSON
  }
}

/**
 * The one function the rest of the server calls to ask "which key should I use?".
 * Checked on every request (not once at startup), so saving or removing a key
 * in the settings screen takes effect immediately.
 */
export function geminiKey(cfg: AssistantConfig): GeminiKey | undefined {
  // Priority 1: a key in the environment (.env). It always wins.
  if (cfg.envGeminiApiKey) return { key: cfg.envGeminiApiKey, source: "environment" };
  // Priority 2: a key saved from the settings screen.
  const saved = readSavedKey(cfg.credentialsFile);
  // Neither? Return undefined, which callers treat as "the assistant is off".
  return saved ? { key: saved, source: "settings-file" } : undefined;
}

/** Why a key is unusable, or undefined when it looks like a key. Never echoes the key. */
export function invalidKeyReason(key: unknown): string | undefined {
  // Each message describes the problem without repeating the key, because the message
  // may be shown on screen or logged, and a key must never end up in either.
  if (typeof key !== "string" || key.trim() === "") return "the key is empty";
  if (key.trim().length > MAX_KEY_CHARS) return "the key is too long";
  // A real key is one unbroken string. Spaces or newlines mean something was pasted wrongly.
  if (/\s/.test(key.trim())) return "the key must not contain spaces or line breaks";
  return undefined; // looks fine (we can't know it is *valid* until Google accepts it)
}

/**
 * Save the key, readable only by the current user: the folder is 0700 and the
 * file 0600. Written to a temporary file and renamed, so a crash never leaves
 * half a file.
 */
export function saveGeminiKey(file: string, key: string): void {
  // Refuse bad input first, so we never write a file for a key that is obviously wrong.
  const reason = invalidKeyReason(key);
  if (reason) throw new Error(reason);
  const dir = path.dirname(file);
  // 0o700 = only the owner can open the folder; 0o600 = only the owner can read/write the file.
  // chmod again in case the folder already existed with looser permissions.
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const body: CredentialsFile = { geminiApiKey: key.trim() };
  // Write to a temporary file first, then rename it over the real one. A rename is
  // all-or-nothing, so a crash mid-write can never leave a half-written key file.
  // The name includes the process id and the time so two saves can't collide.
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  try {
    // flag "wx" = create, and fail if it already exists (so we never write into someone else's file).
    fs.writeFileSync(tmp, JSON.stringify(body, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, file); // the swap: from this moment the new key is live
  } catch (err) {
    fs.rmSync(tmp, { force: true }); // don't leave a stray temp file holding the key
    throw err;
  }
  // Belt and braces: make sure the final file has the strict permissions even if
  // the system's default rules changed the temporary file's mode.
  fs.chmodSync(file, 0o600);
}

/** Remove the saved key. The file only ever holds the key, so it is deleted. */
export function removeGeminiKey(file: string): void {
  // `force: true` means "no error if it's already gone", so removing twice is harmless.
  fs.rmSync(file, { force: true });
}
