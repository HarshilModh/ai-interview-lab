import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readAssistantConfig, type ProviderName } from "../src/config.js";
import {
  allKnownKeys,
  invalidKeyReason,
  providerKey,
  readSavedKey,
  readSavedKeys,
  removeProviderKey,
  saveProviderKey,
} from "../src/assistant/credentials.js";

const KEY = "AIzaTestKey_0123456789abcdefghijklmnopq";
const ANTHROPIC = "sk-ant-api03-TestKey_0123456789abcdefghijklmnopqrstuvwxyz";
const KEYS: Record<ProviderName, string> = { gemini: KEY, claude: ANTHROPIC };
const ENV_NAME: Record<ProviderName, string> = { gemini: "GEMINI_API_KEY", claude: "ANTHROPIC_API_KEY" };

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-cred-"));
  return path.join(dir, "rehearse", "credentials.json");
}

const mode = (p: string) => fs.statSync(p).mode & 0o777;
const fileJson = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
const cfgFor = (file: string, env: Record<string, string> = {}) => readAssistantConfig({ ...env, REHEARSE_CREDENTIALS_FILE: file });

describe.each(["gemini", "claude"] as ProviderName[])("credentials for %s", (provider) => {
  const key = KEYS[provider];

  it("has no key when nothing is set", () => {
    expect(providerKey(cfgFor(tmpFile()), provider)).toBeUndefined();
  });

  it("reads a key from the environment", () => {
    const cfg = cfgFor(tmpFile(), { [ENV_NAME[provider]]: ` ${key} ` });
    expect(providerKey(cfg, provider)).toEqual({ key, source: "environment" });
  });

  it("reads a key saved in the settings file", () => {
    const file = tmpFile();
    saveProviderKey(file, provider, key);
    expect(providerKey(cfgFor(file), provider)).toEqual({ key, source: "settings-file" });
  });

  it("prefers the environment over the settings file", () => {
    const file = tmpFile();
    saveProviderKey(file, provider, "saved-key");
    expect(providerKey(cfgFor(file, { [ENV_NAME[provider]]: key }), provider)).toEqual({ key, source: "environment" });
  });

  it("saves with a private folder and file, and nothing else left behind", () => {
    const file = tmpFile();
    saveProviderKey(file, provider, key);
    expect(mode(path.dirname(file))).toBe(0o700);
    expect(mode(file)).toBe(0o600);
    expect(fs.readdirSync(path.dirname(file))).toEqual(["credentials.json"]);
    expect(fileJson(file)).toEqual(provider === "gemini" ? { geminiApiKey: key } : { anthropicApiKey: key });
  });

  it("tightens an existing folder and replaces an earlier key", () => {
    const file = tmpFile();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
    fs.chmodSync(path.dirname(file), 0o755);
    saveProviderKey(file, provider, "first-key");
    saveProviderKey(file, provider, key);
    expect(mode(path.dirname(file))).toBe(0o700);
    expect(readSavedKey(file, provider)).toBe(key);
  });

  it("removes the key and the file with it", () => {
    const file = tmpFile();
    saveProviderKey(file, provider, key);
    removeProviderKey(file, provider);
    expect(fs.existsSync(file)).toBe(false);
    expect(providerKey(cfgFor(file), provider)).toBeUndefined();
    removeProviderKey(file, provider); // removing twice is fine
  });
});

describe("credentials for both providers", () => {
  it("keeps the other key when one is saved, and the file private after each write", () => {
    const file = tmpFile();
    saveProviderKey(file, "gemini", KEY);
    saveProviderKey(file, "claude", ANTHROPIC);
    expect(fileJson(file)).toEqual({ geminiApiKey: KEY, anthropicApiKey: ANTHROPIC });
    expect([mode(path.dirname(file)), mode(file)]).toEqual([0o700, 0o600]);
    saveProviderKey(file, "gemini", "replaced-key");
    expect(fileJson(file)).toEqual({ geminiApiKey: "replaced-key", anthropicApiKey: ANTHROPIC });
    expect([mode(path.dirname(file)), mode(file)]).toEqual([0o700, 0o600]);
  });

  it.each([
    ["gemini", "claude"],
    ["claude", "gemini"],
  ] as [ProviderName, ProviderName][])("removing the %s key keeps the %s key", (removed, kept) => {
    const file = tmpFile();
    saveProviderKey(file, "gemini", KEY);
    saveProviderKey(file, "claude", ANTHROPIC);
    removeProviderKey(file, removed);
    expect(readSavedKeys(file)).toEqual({ [kept]: KEYS[kept] });
    expect([mode(path.dirname(file)), mode(file)]).toEqual([0o700, 0o600]);
    expect(fs.readdirSync(path.dirname(file))).toEqual(["credentials.json"]);
    removeProviderKey(file, kept);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("lets an environment key win for its own provider only", () => {
    const file = tmpFile();
    saveProviderKey(file, "gemini", "saved-gemini");
    saveProviderKey(file, "claude", "saved-claude");
    const cfg = cfgFor(file, { ANTHROPIC_API_KEY: ANTHROPIC });
    expect(providerKey(cfg, "claude")).toEqual({ key: ANTHROPIC, source: "environment" });
    expect(providerKey(cfg, "gemini")).toEqual({ key: "saved-gemini", source: "settings-file" });
  });

  it("reads a file written before Claude existed", () => {
    const file = tmpFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ geminiApiKey: KEY }, null, 2) + "\n", { mode: 0o600 });
    expect(providerKey(cfgFor(file), "gemini")).toEqual({ key: KEY, source: "settings-file" });
    expect(providerKey(cfgFor(file), "claude")).toBeUndefined();
    saveProviderKey(file, "claude", ANTHROPIC);
    expect(fileJson(file)).toEqual({ geminiApiKey: KEY, anthropicApiKey: ANTHROPIC });
  });

  it("treats a damaged or empty file as no keys", () => {
    const file = tmpFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (const body of ["{not json", "", "[]", "null", "42", '{"geminiApiKey": 42}', '{"geminiApiKey": "  ", "anthropicApiKey": false}']) {
      fs.writeFileSync(file, body);
      expect(readSavedKeys(file)).toEqual({});
    }
  });

  it("starts a fresh private file when saving over a damaged one", () => {
    const file = tmpFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{not json", { mode: 0o644 });
    saveProviderKey(file, "claude", ANTHROPIC);
    expect(fileJson(file)).toEqual({ anthropicApiKey: ANTHROPIC });
    expect(mode(file)).toBe(0o600);
  });

  it("deletes a damaged file when a key is removed from it", () => {
    const file = tmpFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{not json");
    removeProviderKey(file, "gemini");
    expect(fs.existsSync(file)).toBe(false);
  });

  it("lists every known key for redaction", () => {
    const file = tmpFile();
    saveProviderKey(file, "claude", ANTHROPIC);
    expect(allKnownKeys(cfgFor(file, { GEMINI_API_KEY: KEY })).sort()).toEqual([ANTHROPIC, KEY].sort());
    expect(allKnownKeys(cfgFor(tmpFile()))).toEqual([]);
  });

  it("refuses keys that cannot be keys, without echoing them", () => {
    const file = tmpFile();
    expect(invalidKeyReason("")).toBe("the key is empty");
    expect(invalidKeyReason("two words")).toMatch(/spaces/);
    expect(invalidKeyReason("x".repeat(600))).toMatch(/too long/);
    expect(invalidKeyReason(KEY)).toBeUndefined();
    expect(invalidKeyReason(ANTHROPIC)).toBeUndefined();
    expect(() => saveProviderKey(file, "claude", "secret with spaces")).toThrow(/spaces/);
    try {
      saveProviderKey(file, "claude", "secret with spaces");
    } catch (err) {
      expect(String(err)).not.toContain("secret");
    }
    expect(fs.existsSync(file)).toBe(false);
  });

  it("defaults to a file outside the repository", () => {
    const cfg = readAssistantConfig({ XDG_CONFIG_HOME: "/home/u/.config" });
    expect(cfg.credentialsFile).toBe("/home/u/.config/rehearse/credentials.json");
  });
});
