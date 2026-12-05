import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readAssistantConfig } from "../src/config.js";
import { saveGeminiKey, removeGeminiKey } from "../src/assistant/credentials.js";
import { geminiProvider, NO_GEMINI_KEY } from "../src/assistant/providers/gemini.js";
import { configuredAssistant, selectProvider } from "../src/assistant/select.js";
import { ProviderUnavailableError } from "../src/assistant/AIProvider.js";

const KEY = "AIzaTestKey_0123456789abcdefghijklmnopq";

/** An environment that touches nothing of the developer's: a temporary settings file. */
function sandboxEnv(extra: Record<string, string> = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "lab-prov-"));
  return { REHEARSE_CREDENTIALS_FILE: path.join(base, "rehearse", "credentials.json"), ...extra } as Record<string, string | undefined>;
}

describe("Gemini provider", () => {
  it("is unusable without a key and says how to set one", () => {
    const p = geminiProvider(readAssistantConfig(sandboxEnv()), undefined);
    expect(p.status()).toEqual({ usable: false, reason: NO_GEMINI_KEY });
    expect(NO_GEMINI_KEY).toMatch(/assistant settings/);
    expect(NO_GEMINI_KEY).toMatch(/GEMINI_API_KEY/);
    expect(() => p.model("strong")).toThrow(ProviderUnavailableError);
  });

  it("is usable with a key, reports its source and never the key", () => {
    const p = geminiProvider(readAssistantConfig(sandboxEnv()), { key: KEY, source: "settings-file" });
    expect(p.status()).toEqual({ usable: true, keySource: "settings-file" });
    expect(JSON.stringify(p.status())).not.toContain(KEY);
  });

  it("maps tiers to the configured model IDs", () => {
    const cfg = readAssistantConfig(sandboxEnv({ ASSISTANT_MODEL_STRONG: "m-strong", ASSISTANT_MODEL_WEAK: "m-weak" }));
    const p = geminiProvider(cfg, { key: KEY, source: "environment" });
    const strong = p.model("strong");
    const weak = p.model("weak");
    expect(strong.modelId).toBe("m-strong");
    expect(weak.modelId).toBe("m-weak");
    expect((weak.model as { modelId: string }).modelId).toBe("m-weak");
  });
});

describe("provider selection", () => {
  it("reports no assistant when no key is set", () => {
    const p = selectProvider(readAssistantConfig(sandboxEnv()));
    expect(p.status()).toEqual({ usable: false, reason: NO_GEMINI_KEY });
  });

  it("uses a key from the environment before a saved one", () => {
    const env = sandboxEnv({ GEMINI_API_KEY: KEY });
    saveGeminiKey(env.REHEARSE_CREDENTIALS_FILE!, "saved-key");
    expect(selectProvider(readAssistantConfig(env)).status()).toEqual({ usable: true, keySource: "environment" });
  });

  it("a saved or removed key takes effect without a restart", () => {
    const env = sandboxEnv();
    const assistant = configuredAssistant(env);
    expect(assistant.provider().status().usable).toBe(false);
    saveGeminiKey(env.REHEARSE_CREDENTIALS_FILE!, KEY);
    expect(assistant.provider().status()).toEqual({ usable: true, keySource: "settings-file" });
    removeGeminiKey(env.REHEARSE_CREDENTIALS_FILE!);
    expect(assistant.provider().status().usable).toBe(false);
  });
});
