import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { loadDotEnv, readAssistantConfig, resetConfigWarnings } from "../src/config.js";

// Every test starts with no warnings remembered, and collects the ones printed.
let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  resetConfigWarnings();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

const warnings = () => warn.mock.calls.map((c) => String(c[0]));

describe("assistant configuration", () => {
  it("uses the defaults when nothing is set", () => {
    const c = readAssistantConfig({ XDG_CONFIG_HOME: "/cfg" });
    expect(c).toEqual({
      providers: {
        gemini: {
          envKey: undefined,
          models: { strong: "gemini-4-hydrogen", weak: "gemini-3.5-flash-lite" },
          contextWindow: 1_048_576,
        },
        claude: {
          envKey: undefined,
          models: { strong: "claude-sonnet-5-5", weak: "claude-haiku-5-5" },
          contextWindow: 1_000_000,
          effort: "low",
        },
      },
      defaultProvider: "gemini",
      tier: "strong",
      messageBudget: 20,
      tokenCap: 500_000,
      credentialsFile: path.join("/cfg", "rehearse", "credentials.json"),
    });
    expect(warnings()).toEqual([]);
  });

  it("reads values and falls back on invalid ones", () => {
    const c = readAssistantConfig({
      GEMINI_API_KEY: " k1 ",
      ASSISTANT_TIER: "weak",
      ASSISTANT_MESSAGE_BUDGET: "2",
      ASSISTANT_TOKEN_CAP: "-5",
      GEMINI_MODEL_WEAK: "m-weak",
    });
    expect(c.providers.gemini.envKey).toBe("k1");
    expect(c.tier).toBe("weak");
    expect(c.messageBudget).toBe(2);
    expect(c.tokenCap).toBe(500_000);
    expect(c.providers.gemini.models.weak).toBe("m-weak");
    expect(readAssistantConfig({ ASSISTANT_TIER: "nonsense" }).tier).toBe("strong");
  });

  it("reads every Gemini and Claude variable", () => {
    const c = readAssistantConfig({
      GEMINI_API_KEY: "g-key",
      GEMINI_MODEL_STRONG: "g-strong",
      GEMINI_MODEL_WEAK: "g-weak",
      GEMINI_CONTEXT_WINDOW: "2000",
      ANTHROPIC_API_KEY: " a-key ",
      CLAUDE_MODEL_STRONG: "c-strong",
      CLAUDE_MODEL_WEAK: "c-weak",
      CLAUDE_CONTEXT_WINDOW: "3000",
      CLAUDE_EFFORT: "medium",
      ASSISTANT_PROVIDER: "claude",
    });
    expect(c.providers).toEqual({
      gemini: { envKey: "g-key", models: { strong: "g-strong", weak: "g-weak" }, contextWindow: 2000 },
      claude: { envKey: "a-key", models: { strong: "c-strong", weak: "c-weak" }, contextWindow: 3000, effort: "medium" },
    });
    expect(c.defaultProvider).toBe("claude");
    expect(warnings()).toEqual([]);
  });

  it("treats an empty key as no key", () => {
    const c = readAssistantConfig({ GEMINI_API_KEY: "", ANTHROPIC_API_KEY: "  " });
    expect(c.providers.gemini.envKey).toBeUndefined();
    expect(c.providers.claude.envKey).toBeUndefined();
  });

  it("reads each old Gemini name when the new one is unset, with a warning naming the new one", () => {
    const c = readAssistantConfig({
      ASSISTANT_MODEL_STRONG: "old-strong",
      ASSISTANT_MODEL_WEAK: "old-weak",
      ASSISTANT_CONTEXT_WINDOW: "4000",
    });
    expect(c.providers.gemini.models).toEqual({ strong: "old-strong", weak: "old-weak" });
    expect(c.providers.gemini.contextWindow).toBe(4000);
    expect(warnings()).toEqual([
      "[config] ASSISTANT_MODEL_STRONG is an old name; rename it to GEMINI_MODEL_STRONG in .env",
      "[config] ASSISTANT_MODEL_WEAK is an old name; rename it to GEMINI_MODEL_WEAK in .env",
      "[config] ASSISTANT_CONTEXT_WINDOW is an old name; rename it to GEMINI_CONTEXT_WINDOW in .env",
    ]);
    // The old names never configure Claude.
    expect(c.providers.claude.models).toEqual({ strong: "claude-sonnet-5-5", weak: "claude-haiku-5-5" });
    expect(c.providers.claude.contextWindow).toBe(1_000_000);
  });

  it("prefers the new name over the old one, without a warning", () => {
    const c = readAssistantConfig({ GEMINI_MODEL_STRONG: "new", ASSISTANT_MODEL_STRONG: "old" });
    expect(c.providers.gemini.models.strong).toBe("new");
    expect(warnings()).toEqual([]);
  });

  it("falls back with a warning on an invalid provider or effort", () => {
    const c = readAssistantConfig({ ASSISTANT_PROVIDER: "openai", CLAUDE_EFFORT: "max" });
    expect(c.defaultProvider).toBe("gemini");
    expect(c.providers.claude.effort).toBe("low");
    expect(warnings()).toEqual([
      '[config] CLAUDE_EFFORT="max" is not one of low, medium, high; using low',
      '[config] ASSISTANT_PROVIDER="openai" is not one of gemini, claude; using gemini',
    ]);
  });

  it("prints each warning once, however often the configuration is read", () => {
    for (let i = 0; i < 3; i++) readAssistantConfig({ ASSISTANT_TOKEN_CAP: "abc", ASSISTANT_MODEL_WEAK: "old" });
    expect(warnings()).toHaveLength(2);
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

  it("keeps working with a .env file written before Claude (old names only)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-env-"));
    const file = path.join(dir, ".env");
    fs.writeFileSync(
      file,
      [
        "GEMINI_API_KEY=old-key",
        "ASSISTANT_MODEL_STRONG=gemini-old-strong",
        "ASSISTANT_MODEL_WEAK=gemini-old-weak",
        "ASSISTANT_TIER=weak",
        "ASSISTANT_MESSAGE_BUDGET=12",
        "ASSISTANT_TOKEN_CAP=90000",
        "ASSISTANT_CONTEXT_WINDOW=500000",
        "",
      ].join("\n"),
    );
    const env: Record<string, string | undefined> = {};
    loadDotEnv(file, env);
    const c = readAssistantConfig(env);
    expect(c.providers.gemini).toEqual({
      envKey: "old-key",
      models: { strong: "gemini-old-strong", weak: "gemini-old-weak" },
      contextWindow: 500_000,
    });
    expect(c.defaultProvider).toBe("gemini");
    expect(c.providers.claude.envKey).toBeUndefined();
    expect([c.tier, c.messageBudget, c.tokenCap]).toEqual(["weak", 12, 90_000]);
  });

  it("ignores a missing .env file", () => {
    const env: Record<string, string | undefined> = {};
    loadDotEnv(path.join(os.tmpdir(), "does-not-exist", ".env"), env);
    expect(env).toEqual({});
  });
});
