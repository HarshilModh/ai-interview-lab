import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readAssistantConfig } from "../src/config.js";
import { geminiKey, invalidKeyReason, readSavedKey, removeGeminiKey, saveGeminiKey } from "../src/assistant/credentials.js";

const KEY = "AIzaTestKey_0123456789abcdefghijklmnopq";

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-cred-"));
  return path.join(dir, "rehearse", "credentials.json");
}

const mode = (p: string) => fs.statSync(p).mode & 0o777;

describe("credentials", () => {
  it("has no key when nothing is set", () => {
    const file = tmpFile();
    expect(geminiKey(readAssistantConfig({ REHEARSE_CREDENTIALS_FILE: file }))).toBeUndefined();
  });

  it("reads a key from the environment", () => {
    const cfg = readAssistantConfig({ GEMINI_API_KEY: ` ${KEY} `, REHEARSE_CREDENTIALS_FILE: tmpFile() });
    expect(geminiKey(cfg)).toEqual({ key: KEY, source: "environment" });
  });

  it("reads a key saved in the settings file", () => {
    const file = tmpFile();
    saveGeminiKey(file, KEY);
    expect(geminiKey(readAssistantConfig({ REHEARSE_CREDENTIALS_FILE: file }))).toEqual({ key: KEY, source: "settings-file" });
  });

  it("prefers the environment over the settings file", () => {
    const file = tmpFile();
    saveGeminiKey(file, "saved-key");
    const cfg = readAssistantConfig({ GEMINI_API_KEY: KEY, REHEARSE_CREDENTIALS_FILE: file });
    expect(geminiKey(cfg)).toEqual({ key: KEY, source: "environment" });
  });

  it("saves with a private folder and file, and nothing else left behind", () => {
    const file = tmpFile();
    saveGeminiKey(file, KEY);
    expect(mode(path.dirname(file))).toBe(0o700);
    expect(mode(file)).toBe(0o600);
    expect(fs.readdirSync(path.dirname(file))).toEqual(["credentials.json"]);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({ geminiApiKey: KEY });
  });

  it("tightens an existing folder and replaces an earlier key", () => {
    const file = tmpFile();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
    fs.chmodSync(path.dirname(file), 0o755);
    saveGeminiKey(file, "first-key");
    saveGeminiKey(file, KEY);
    expect(mode(path.dirname(file))).toBe(0o700);
    expect(readSavedKey(file)).toBe(KEY);
  });

  it("removes the key", () => {
    const file = tmpFile();
    saveGeminiKey(file, KEY);
    removeGeminiKey(file);
    expect(fs.existsSync(file)).toBe(false);
    expect(geminiKey(readAssistantConfig({ REHEARSE_CREDENTIALS_FILE: file }))).toBeUndefined();
    removeGeminiKey(file); // removing twice is fine
  });

  it("treats a corrupt or empty file as no key", () => {
    const file = tmpFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (const body of ["{not json", "", "[]", "null", '{"geminiApiKey": 42}', '{"geminiApiKey": "  "}']) {
      fs.writeFileSync(file, body);
      expect(readSavedKey(file)).toBeUndefined();
    }
  });

  it("refuses keys that cannot be keys, without echoing them", () => {
    const file = tmpFile();
    expect(invalidKeyReason("")).toBe("the key is empty");
    expect(invalidKeyReason("two words")).toMatch(/spaces/);
    expect(invalidKeyReason("x".repeat(600))).toMatch(/too long/);
    expect(invalidKeyReason(KEY)).toBeUndefined();
    expect(() => saveGeminiKey(file, "secret with spaces")).toThrow(/spaces/);
    try {
      saveGeminiKey(file, "secret with spaces");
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
