import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readAssistantConfig } from "../src/config.js";
import { removeProviderKey, saveProviderKey } from "../src/assistant/credentials.js";
import { geminiProvider, NO_GEMINI_KEY } from "../src/assistant/providers/gemini.js";
import { claudeProvider, NO_CLAUDE_KEY } from "../src/assistant/providers/claude.js";
import { createTools } from "../src/assistant/tools.js";
import { streamText } from "ai";
import { allProviders, assistantFrom, configuredAssistant } from "../src/assistant/select.js";
import { fakeProvider } from "../src/assistant/providers/fake.js";
import { noProviderReason, ProviderUnavailableError } from "../src/assistant/AIProvider.js";

const KEY = "AIzaTestKey_0123456789abcdefghijklmnopq";
const ANTHROPIC = "sk-ant-api03-TestKey_0123456789abcdefghijklmnopqrstuvwxyz";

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
    const cfg = readAssistantConfig(sandboxEnv({ GEMINI_MODEL_STRONG: "m-strong", GEMINI_MODEL_WEAK: "m-weak" }));
    const p = geminiProvider(cfg, { key: KEY, source: "environment" });
    const strong = p.model("strong");
    const weak = p.model("weak");
    expect(strong.modelId).toBe("m-strong");
    expect(weak.modelId).toBe("m-weak");
    expect((weak.model as { modelId: string }).modelId).toBe("m-weak");
  });
});

describe("Claude provider", () => {
  it("is unusable without a key and says how to set one", () => {
    const p = claudeProvider(readAssistantConfig(sandboxEnv()), undefined);
    expect(p.id).toBe("claude");
    expect(p.status()).toEqual({ usable: false, reason: NO_CLAUDE_KEY });
    expect(NO_CLAUDE_KEY).toMatch(/assistant settings/);
    expect(NO_CLAUDE_KEY).toMatch(/ANTHROPIC_API_KEY/);
    expect(() => p.model("strong")).toThrow(ProviderUnavailableError);
  });

  it("is usable with a key, reports its source and never the key", () => {
    const p = claudeProvider(readAssistantConfig(sandboxEnv()), { key: ANTHROPIC, source: "environment" });
    expect(p.status()).toEqual({ usable: true, keySource: "environment" });
    expect(JSON.stringify(p.status())).not.toContain(ANTHROPIC);
  });

  it("maps tiers to the configured model IDs, and a recorded ID wins", () => {
    const p = claudeProvider(readAssistantConfig(sandboxEnv()), { key: ANTHROPIC, source: "environment" });
    expect(p.model("strong").modelId).toBe("claude-sonnet-5-5");
    expect(p.model("weak").modelId).toBe("claude-haiku-5-5");
    const custom = claudeProvider(
      readAssistantConfig(sandboxEnv({ CLAUDE_MODEL_STRONG: "c-strong", CLAUDE_MODEL_WEAK: "c-weak" })),
      { key: ANTHROPIC, source: "settings-file" },
    );
    expect(custom.model("weak").modelId).toBe("c-weak");
    expect((custom.model("weak").model as { modelId: string }).modelId).toBe("c-weak");
    const recorded = custom.model("strong", "claude-recorded");
    expect(recorded.modelId).toBe("claude-recorded");
    expect((recorded.model as { modelId: string }).modelId).toBe("claude-recorded");
  });

  it("returns the effort and the thinking block binding as provider options", () => {
    const cfg = readAssistantConfig(sandboxEnv({ CLAUDE_EFFORT: "medium" }));
    const { providerOptions } = claudeProvider(cfg, { key: ANTHROPIC, source: "environment" }).model("strong");
    expect(providerOptions).toEqual({
      anthropic: { effort: "medium", thinking: { type: "adaptive", blockBinding: { prefixMismatchBehavior: "drop_block" } } },
    });
    // Gemini needs none.
    expect(geminiProvider(cfg, { key: KEY, source: "environment" }).model("strong").providerOptions).toBeUndefined();
  });

  describe("the request the adapter sends", () => {
    // A stand-in for the network: records each request and answers with a short streamed
    // reply in the Messages API's event format, so nothing leaves the machine.
    function captureFetch() {
      const requests: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
      const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      const reply = [
        sse("message_start", {
          type: "message_start",
          message: { id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [], stop_reason: null, usage: { input_tokens: 12, output_tokens: 0 } },
        }),
        sse("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
        sse("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } }),
        sse("content_block_stop", { type: "content_block_stop", index: 0 }),
        sse("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } }),
        sse("message_stop", { type: "message_stop" }),
      ].join("");
      const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({ url: String(input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
        return new Response(reply, { status: 200, headers: { "content-type": "text/event-stream" } });
      }) as typeof fetch;
      return { fetchImpl, requests };
    }

    async function send(opts: { toolChoice?: "none" }) {
      const { fetchImpl, requests } = captureFetch();
      const cfg = readAssistantConfig(sandboxEnv());
      const { model, providerOptions } = claudeProvider(cfg, { key: ANTHROPIC, source: "settings-file" }, fetchImpl).model("strong");
      const result = streamText({
        model,
        system: "You are a test.",
        messages: [{ role: "user", content: "Hi" }],
        tools: createTools(fs.mkdtempSync(path.join(os.tmpdir(), "lab-ws-"))),
        ...(opts.toolChoice ? { toolChoice: opts.toolChoice } : {}),
        providerOptions,
        maxRetries: 0,
      });
      expect(await result.text).toBe("Hello");
      expect(requests).toHaveLength(1);
      return requests[0];
    }

    it("sends the key, the model, the effort and the thinking block binding with its beta", async () => {
      const req = await send({});
      expect(req.url).toBe("https://api.anthropic.com/v1/messages");
      expect(req.headers.get("x-api-key")).toBe(ANTHROPIC);
      expect(req.headers.get("anthropic-beta") ?? "").toContain("thinking-binding-controls-2026-08-01");
      expect(req.body.model).toBe("claude-sonnet-5-5");
      expect(req.body.output_config).toMatchObject({ effort: "low" });
      expect(req.body.thinking).toEqual({ type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } });
      const tools = (req.body.tools as { name: string }[]).map((t) => t.name).sort();
      expect(tools).toEqual(["list_files", "read_file", "search"]);
    });

    it("still declares the three tools on a step with toolChoice none", async () => {
      const req = await send({ toolChoice: "none" });
      expect(req.body.tool_choice).toEqual({ type: "none" });
      const tools = (req.body.tools as { name: string }[]).map((t) => t.name).sort();
      expect(tools).toEqual(["list_files", "read_file", "search"]);
      expect(req.body.thinking).toEqual({ type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } });
    });
  });
});

describe("provider registry", () => {
  const ids = (ps: { id: string }[]) => ps.map((p) => p.id);

  it("knows Gemini and Claude, in that order, usable or not", () => {
    const assistant = configuredAssistant(sandboxEnv());
    expect(ids(assistant.providers())).toEqual(["gemini", "claude"]);
    expect(assistant.provider("gemini")?.status()).toEqual({ usable: false, reason: NO_GEMINI_KEY });
    expect(assistant.provider("claude")?.status()).toEqual({ usable: false, reason: NO_CLAUDE_KEY });
    expect(assistant.provider("fake")).toBeUndefined();
  });

  it("has no default provider when no key is set, and says why for each", () => {
    const assistant = configuredAssistant(sandboxEnv());
    expect(assistant.defaultProvider()).toBeUndefined();
    expect(noProviderReason(assistant)).toBe(`${NO_GEMINI_KEY} ${NO_CLAUDE_KEY}`);
  });

  it.each([
    // [keys set, ASSISTANT_PROVIDER, expected default]
    [{ GEMINI_API_KEY: KEY, ANTHROPIC_API_KEY: ANTHROPIC }, undefined, "gemini"],
    [{ GEMINI_API_KEY: KEY, ANTHROPIC_API_KEY: ANTHROPIC }, "gemini", "gemini"],
    [{ GEMINI_API_KEY: KEY, ANTHROPIC_API_KEY: ANTHROPIC }, "claude", "claude"],
    [{ GEMINI_API_KEY: KEY }, "claude", "gemini"], // configured default not usable: first usable
    [{ ANTHROPIC_API_KEY: ANTHROPIC }, "gemini", "claude"],
    [{ ANTHROPIC_API_KEY: ANTHROPIC }, undefined, "claude"],
  ] as [Record<string, string>, string | undefined, string][])("keys %j with default %s picks %s", (keys, configured, expected) => {
    const env = sandboxEnv({ ...keys, ...(configured ? { ASSISTANT_PROVIDER: configured } : {}) });
    expect(configuredAssistant(env).defaultProvider()?.id).toBe(expected);
  });

  it("uses a key from the environment before a saved one, per provider", () => {
    const env = sandboxEnv({ ANTHROPIC_API_KEY: ANTHROPIC });
    saveProviderKey(env.REHEARSE_CREDENTIALS_FILE!, "gemini", "saved-gemini");
    saveProviderKey(env.REHEARSE_CREDENTIALS_FILE!, "claude", "saved-claude");
    const statuses = allProviders(readAssistantConfig(env)).map((p) => p.status());
    expect(statuses).toEqual([
      { usable: true, keySource: "settings-file" },
      { usable: true, keySource: "environment" },
    ]);
  });

  it("a saved or removed key takes effect without a restart", () => {
    const env = sandboxEnv({ ASSISTANT_PROVIDER: "claude" });
    const file = env.REHEARSE_CREDENTIALS_FILE!;
    const assistant = configuredAssistant(env);
    expect(assistant.defaultProvider()).toBeUndefined();
    saveProviderKey(file, "gemini", KEY);
    expect(assistant.defaultProvider()?.id).toBe("gemini");
    expect(assistant.provider("gemini")?.status()).toEqual({ usable: true, keySource: "settings-file" });
    saveProviderKey(file, "claude", ANTHROPIC);
    expect(assistant.defaultProvider()?.id).toBe("claude");
    removeProviderKey(file, "claude");
    expect(assistant.defaultProvider()?.id).toBe("gemini");
    expect(assistant.provider("claude")?.status().usable).toBe(false);
    removeProviderKey(file, "gemini");
    expect(assistant.defaultProvider()).toBeUndefined();
  });

  it("works the same over fakes registered as Gemini and Claude", () => {
    const gemini = fakeProvider({ id: "gemini", status: { usable: false, reason: "no Gemini here" } });
    const claude = fakeProvider({ id: "claude" });
    const cfg = readAssistantConfig(sandboxEnv());
    const assistant = assistantFrom(() => [gemini, claude], () => cfg);
    expect(assistant.provider("claude")).toBe(claude);
    expect(assistant.defaultProvider()).toBe(claude);
    expect(fakeProvider().id).toBe("fake");
  });
});
