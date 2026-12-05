import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadDotEnv, readAssistantConfig } from "../src/config.js";

describe("assistant configuration", () => {
  it("uses the defaults when nothing is set", () => {
    const c = readAssistantConfig({ XDG_CONFIG_HOME: "/cfg" });
    expect(c).toEqual({
      envGeminiApiKey: undefined,
      models: { strong: "gemini-3.8-flash", weak: "gemini-3.5-flash-lite" },
      tier: "strong",
      messageBudget: 20,
      tokenCap: 500_000,
      contextWindow: 1_048_576,
      credentialsFile: path.join("/cfg", "rehearse", "credentials.json"),
    });
  });

  it("reads values and falls back on invalid ones", () => {
    const c = readAssistantConfig({
      GEMINI_API_KEY: " k1 ",
      ASSISTANT_TIER: "weak",
      ASSISTANT_MESSAGE_BUDGET: "2",
      ASSISTANT_TOKEN_CAP: "-5",
      ASSISTANT_MODEL_WEAK: "m-weak",
    });
    expect(c.envGeminiApiKey).toBe("k1");
    expect(c.tier).toBe("weak");
    expect(c.messageBudget).toBe(2);
    expect(c.tokenCap).toBe(500_000);
    expect(c.models.weak).toBe("m-weak");
    expect(readAssistantConfig({ ASSISTANT_TIER: "nonsense" }).tier).toBe("strong");
  });

  it("loads a .env file without overriding variables already set", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-env-"));
    const file = path.join(dir, ".env");
    fs.writeFileSync(file, "ASSISTANT_MESSAGE_BUDGET=7\nASSISTANT_TIER=weak\n# comment\n");
    const env: Record<string, string | undefined> = { ASSISTANT_TIER: "strong" };
    loadDotEnv(file, env);
    expect(env.ASSISTANT_MESSAGE_BUDGET).toBe("7");
    expect(env.ASSISTANT_TIER).toBe("strong");
    expect(readAssistantConfig(env).messageBudget).toBe(7);
  });

  it("ignores a missing .env file", () => {
    const env: Record<string, string | undefined> = {};
    loadDotEnv(path.join(os.tmpdir(), "does-not-exist", ".env"), env);
    expect(env).toEqual({});
  });
});
