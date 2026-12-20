import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { APICallError } from "ai";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { AssistantService } from "../src/assistant/AIProvider.js";
import { assistantFrom, configuredAssistant } from "../src/assistant/select.js";
import { fakeProvider, type FakeOptions } from "../src/assistant/providers/fake.js";
import { removeProviderKey, saveProviderKey } from "../src/assistant/credentials.js";
import type { Deps } from "../src/attempts.js";
import { FsStore } from "../src/store/FsStore.js";
import { fakeAssistant, noAssistant, stubSandbox, testAssistantConfig } from "./helpers.js";

/**
 * The assistant's HTTP routes, end to end through Express, with the scripted fake model
 * and a stand-in sandbox. No Docker, no network.
 */

const CHALLENGE = "movie-watchlist";
const servers: http.Server[] = [];
afterAll(() => servers.forEach((s) => s.close()));
afterEach(() => vi.restoreAllMocks());

/** One server event, as the browser would receive it. */
interface Sse {
  event: string;
  data: any;
}

function parseSse(text: string): Sse[] {
  return text
    .trim()
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const [e, d] = block.split("\n");
      return { event: e.replace("event: ", ""), data: JSON.parse(d.replace("data: ", "")) };
    });
}

/** A server over a fresh attempts folder (or an existing one, to simulate a restart). */
async function serve(assistant: AssistantService, extra: Partial<Deps> = {}, root?: string) {
  const dir = root ?? fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-assist-")));
  const store = new FsStore(dir);
  const deps: Deps = { sandbox: stubSandbox(), store, assistant, ...extra };
  const server = createApp(deps).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  /** Any request; returns status, parsed JSON (if JSON), raw text and parsed events (if a stream). */
  const api = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* an event stream */
    }
    return { status: res.status, json, text, events: json ? [] : parseSse(text) };
  };
  const start = (assistantReq?: unknown) => api("POST", "/api/attempts", { challengeId: CHALLENGE, assistant: assistantReq });
  const ask = (id: string, body: unknown) => api("POST", `/api/attempts/${id}/assistant/turns`, body);
  const events = (id: string) => store.readEvents(id);
  return { api, start, ask, events, store, root: dir, deps, base, port };
}

const done = (r: { events: Sse[] }) => r.events.find((e) => e.event === "done")?.data;
const text = (r: { events: Sse[] }) => r.events.filter((e) => e.event === "text").map((e) => e.data.delta).join("");

// ======================================================================
// 4.1 SETTINGS AT START
// ======================================================================

describe("assistant settings at start (4.1)", () => {
  it("records the settings from the configuration when on", async () => {
    const a = fakeAssistant({ config: { messageBudget: 15, tokenCap: 1000, tier: "weak" } });
    const s = await serve(a);
    const r = await s.start({ enabled: true, context: "current-file" });
    expect(r.status).toBe(201);
    expect(r.json.assistant).toEqual({
      enabled: true, context: "current-file", tier: "weak", provider: "fake", modelId: "fake-weak",
      models: { strong: "fake-strong", weak: "fake-weak" }, contextWindow: 1_048_576,
      providers: { fake: { models: { strong: "fake-strong", weak: "fake-weak" }, contextWindow: 1_048_576 } },
      messageBudget: 15, messagesLeft: 15, tokenCap: 1000, tokensUsed: 0, capReached: false, turnInProgress: false,
      style: "guide", tierLocked: false, mayBeWrong: false,
    });
    const rec = await s.store.get(r.json.id);
    expect(rec?.assistant).toEqual({
      enabled: true, context: "current-file", messageBudget: 15, tokenCap: 1000, tier: "weak", provider: "fake", modelId: "fake-weak",
      models: { strong: "fake-strong", weak: "fake-weak" }, contextWindow: 1_048_576,
      providers: { fake: { models: { strong: "fake-strong", weak: "fake-weak" }, contextWindow: 1_048_576 } },
    });
    // The settings are in the log too.
    expect((await s.events(r.json.id))[0].data.assistant).toEqual(rec?.assistant);
  });

  it("is off when asked for off, or when nothing is asked", async () => {
    const s = await serve(fakeAssistant());
    expect((await s.start({ enabled: false })).json.assistant).toEqual({ enabled: false, offReason: null });
    expect((await s.start()).json.assistant).toEqual({ enabled: false, offReason: null });
  });

  it("starts with the assistant off, saying why, when no provider is usable", async () => {
    const s = await serve(noAssistant());
    const r = await s.start({ enabled: true, context: "full-repo" });
    expect(r.status).toBe(201);
    expect(r.json.assistant).toEqual({ enabled: false, offReason: "no assistant in tests" });
  });

  it("refuses a malformed assistant choice and creates nothing", async () => {
    const s = await serve(fakeAssistant());
    expect((await s.start({ enabled: "yes" })).status).toBe(400);
    expect((await s.start({ enabled: true, context: "everything" })).status).toBe(400);
    expect(fs.readdirSync(s.root)).toEqual([]);
  });

  it("keeps its budget and model when the configuration changes mid-attempt", async () => {
    const a = fakeAssistant({ config: { messageBudget: 5 }, script: [{ text: "ok" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    a.cfg.messageBudget = 50;
    a.cfg.tier = "weak";
    const view = (await s.api("GET", `/api/attempts/${id}`)).json.assistant;
    expect(view.messageBudget).toBe(5);
    expect(view.modelId).toBe("fake-strong");
    await s.ask(id, { text: "hi" });
    const reply = (await s.events(id)).find((e) => e.type === "reply")!;
    expect(reply.data.modelId).toBe("fake-strong");
  });

  it("treats an older record with no settings as having no assistant", async () => {
    const s = await serve(fakeAssistant());
    const id = (await s.start({ enabled: true })).json.id;
    await s.store.update(id, { assistant: undefined, assistantUsage: undefined }); // as written before this change
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant).toEqual({ enabled: false, offReason: null });
    expect((await s.ask(id, { text: "hi" })).status).toBe(409);
  });
});

// ======================================================================
// 3.1 CHOOSING THE PROVIDER AT START
// ======================================================================

/** Two fakes registered as Gemini and Claude, each with its own model names and script. */
function twoFakes(opts: { gemini?: FakeOptions; claude?: FakeOptions; config?: Parameters<typeof testAssistantConfig>[0] } = {}) {
  const gemini = fakeProvider({ id: "gemini", models: { strong: "gem-strong", weak: "gem-weak" }, ...opts.gemini });
  const claude = fakeProvider({ id: "claude", models: { strong: "cl-strong", weak: "cl-weak" }, ...opts.claude });
  const cfg = testAssistantConfig(opts.config);
  return { ...assistantFrom(() => [gemini, claude], () => cfg), gemini, claude, cfg };
}

describe("choosing the provider at start (3.1)", () => {
  it("records the chosen provider with its models and context window", async () => {
    const s = await serve(twoFakes());
    const r = await s.start({ enabled: true, provider: "claude" });
    expect(r.status).toBe(201);
    expect(r.json.assistant).toMatchObject({ provider: "claude", modelId: "cl-strong", models: { strong: "cl-strong", weak: "cl-weak" }, contextWindow: 1_000_000 });
    const g = await s.start({ enabled: true, provider: "gemini" });
    expect(g.json.assistant).toMatchObject({ provider: "gemini", modelId: "gem-strong", models: { strong: "gem-strong", weak: "gem-weak" }, contextWindow: 1_048_576 });
    expect((await s.store.get(r.json.id))?.assistant).toMatchObject({ provider: "claude", contextWindow: 1_000_000 });
  });

  it("uses the configured default when no provider is chosen", async () => {
    const s = await serve(twoFakes({ config: { defaultProvider: "claude" } }));
    expect((await s.start({ enabled: true })).json.assistant.provider).toBe("claude");
    const t = await serve(twoFakes({ config: { defaultProvider: "gemini" } }));
    expect((await t.start({ enabled: true })).json.assistant.provider).toBe("gemini");
  });

  it("falls back to the first usable provider when the default is not usable", async () => {
    const a = twoFakes({ claude: { status: { usable: false, reason: "no Claude key" } }, config: { defaultProvider: "claude" } });
    const s = await serve(a);
    expect((await s.start({ enabled: true })).json.assistant.provider).toBe("gemini");
  });

  it("refuses an unknown or unusable provider with a 400 and creates no attempt", async () => {
    const s = await serve(twoFakes({ claude: { status: { usable: false, reason: "No Anthropic API key." } } }));
    const unusable = await s.start({ enabled: true, provider: "claude" });
    expect(unusable.status).toBe(400);
    expect(unusable.json.error).toMatch(/No Anthropic API key/);
    const unknown = await s.start({ enabled: true, provider: "openai" });
    expect(unknown.status).toBe(400);
    expect((await s.start({ enabled: true, provider: 7 })).status).toBe(400);
    expect(fs.readdirSync(s.root)).toEqual([]);
  });

  it("starts with the assistant off, saying why, when no provider is usable", async () => {
    const off = { status: { usable: false as const, reason: "no key" } };
    const s = await serve(twoFakes({ gemini: off, claude: off }));
    const r = await s.start({ enabled: true });
    expect(r.status).toBe(201);
    expect(r.json.assistant).toEqual({ enabled: false, offReason: "no key no key" });
  });

  it("ignores a provider when the assistant is off", async () => {
    const s = await serve(twoFakes());
    const r = await s.start({ enabled: false, provider: "openai" });
    expect(r.status).toBe(201);
    expect(r.json.assistant).toEqual({ enabled: false, offReason: null });
  });

  it("treats an older record with no provider field as Gemini", async () => {
    const a = twoFakes({ gemini: { script: [{ text: "from gemini" }] }, claude: { script: [{ text: "from claude" }] }, config: { defaultProvider: "claude" } });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, provider: "gemini" })).json.id;
    const rec = await s.store.get(id);
    const { provider: _dropped, ...older } = rec!.assistant as Record<string, unknown>;
    await s.store.update(id, { assistant: older as never });
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant.provider).toBe("gemini");
    expect(text(await s.ask(id, { text: "hi" }))).toBe("from gemini");
    expect(a.claude.calls).toHaveLength(0);
  });
});

// ======================================================================
// 4.4 A TURN
// ======================================================================

describe("a turn (4.4)", () => {
  it("streams a plain answer and logs the prompt and reply", async () => {
    const a = fakeAssistant({ config: { messageBudget: 3 }, script: [{ text: ["Hello ", "there.\n```ts\nconst x = 1;\n```"], usage: { input: 12, output: 7 } }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "Say hello" });
    expect(r.status).toBe(200);
    expect(r.events.map((e) => e.event)).toEqual(["start", "text", "text", "done"]);
    expect(text(r)).toBe("Hello there.\n```ts\nconst x = 1;\n```");
    expect(done(r)).toMatchObject({
      endReason: "complete", note: null, charged: true, messagesLeft: 2, tokensUsed: 19, usage: { inputTokens: 12, outputTokens: 7 },
    });
    const log = await s.events(id);
    const prompt = log.find((e) => e.type === "prompt")!;
    const reply = log.find((e) => e.type === "reply")!;
    expect(prompt.data).toEqual({ text: "Say hello", context: "full-repo", openFile: null, selection: false, testOutput: false, testRun: null });
    expect(reply.seq).toBe(done(r).replySeq);
    expect(reply.data).toMatchObject({
      promptSeq: prompt.seq, modelId: "fake-strong", provider: "fake", promptVersion: "full-repo/3", endReason: "complete",
      charged: true, toolCalls: [], usage: { inputTokens: 12, outputTokens: 7 },
      blocks: [{ index: 0, lang: "ts", text: "const x = 1;" }],
    });
    expect(reply.data.durationMs).toEqual(expect.any(Number));
    // The model got the full-repo system prompt and exactly the three read-only tools.
    const call = a.fake.calls[0];
    expect(JSON.stringify(call.prompt)).toContain("read_file, search and list_files");
    expect((call.tools ?? []).map((t: any) => t.name).sort()).toEqual(["list_files", "read_file", "search"]);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant).toMatchObject({ messagesLeft: 2, tokensUsed: 19 });
  });

  it("shows and records a tool call before the answer", async () => {
    const a = fakeAssistant({
      script: [
        { toolCalls: [{ name: "read_file", input: { path: "src/app.ts" } }] },
        { text: "src/app.ts builds the Express app." },
      ],
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "What does the app do?" });
    expect(r.events.map((e) => e.event)).toEqual(["start", "tool", "text", "done"]);
    expect(r.events[1].data).toEqual({ id: "call-0-0", kind: "read_file", target: "src/app.ts", ok: true });
    const reply = (await s.events(id)).find((e) => e.type === "reply")!;
    expect(reply.data.toolCalls).toEqual([{ tool: "read_file", target: "src/app.ts", ok: true }]);
    // The file really was read and sent back to the model on the second step...
    const workspaceApp = fs.readFileSync(path.join(s.root, id, "workspace", "src/app.ts"), "utf8");
    expect(JSON.stringify(a.fake.calls[1].prompt)).toContain(JSON.stringify(workspaceApp.slice(0, 40)).slice(1, -1));
    // ...but its content is not stored in the log.
    expect(JSON.stringify(reply.data)).not.toContain(workspaceApp.slice(0, 40));
  });

  it("records a refused tool call without any content", async () => {
    const a = fakeAssistant({
      script: [{ toolCalls: [{ name: "read_file", input: { path: "../secret.txt" } }] }, { text: "I can't read that." }],
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const canary = "CANARY-" + Math.random().toString(36).slice(2);
    fs.writeFileSync(path.join(s.root, id, "secret.txt"), canary);
    const r = await s.ask(id, { text: "Read ../secret.txt" });
    expect(r.events[1].data).toMatchObject({ kind: "read_file", target: "../secret.txt", ok: false });
    const reply = (await s.events(id)).find((e) => e.type === "reply")!;
    expect(reply.data.toolCalls).toEqual([{ tool: "read_file", target: "../secret.txt", ok: false, error: "that path is not part of the repository" }]);
    expect(r.text).not.toContain(canary);
    expect(JSON.stringify(await s.events(id))).not.toContain(canary);
    expect(JSON.stringify(a.fake.calls)).not.toContain(canary);
  });

  it("current-file mode sends the open file and selection, and offers no tools", async () => {
    const a = fakeAssistant({ script: [{ text: "first" }, { text: "second" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, context: "current-file" })).json.id;
    await s.ask(id, { text: "About this", file: { path: "src/app.ts", content: "FIRST_BUFFER", selection: "SEL_ONE" } });
    const sent1 = JSON.stringify(a.fake.calls[0].prompt);
    expect(sent1).toContain("FIRST_BUFFER");
    expect(sent1).toContain("SEL_ONE");
    expect(sent1).toContain("You have no tools");
    expect(a.fake.calls[0].tools ?? []).toEqual([]);
    // No other workspace file is sent.
    const other = fs.readFileSync(path.join(s.root, id, "workspace", "src/server.ts"), "utf8");
    expect(sent1).not.toContain(other.slice(0, 40));
    // The second prompt carries the history as text, not the earlier attachments.
    await s.ask(id, { text: "And now", file: { path: "src/server.ts", content: "SECOND_BUFFER" } });
    const sent2 = JSON.stringify(a.fake.calls[1].prompt);
    expect(sent2).toContain("About this");
    expect(sent2).toContain("first");
    expect(sent2).toContain("SECOND_BUFFER");
    expect(sent2).not.toContain("FIRST_BUFFER");
    expect(sent2).not.toContain("SEL_ONE");
    const prompts = (await s.events(id)).filter((e) => e.type === "prompt");
    expect(prompts[0].data).toMatchObject({ context: "current-file", openFile: "src/app.ts", selection: true });
    expect(JSON.stringify(prompts)).not.toContain("FIRST_BUFFER"); // the buffer itself isn't logged
  });

  it("refuses an open file outside the workspace in current-file mode", async () => {
    const s = await serve(fakeAssistant({ script: [{ text: "x" }] }));
    const id = (await s.start({ enabled: true, context: "current-file" })).json.id;
    for (const p of ["../meta/events.jsonl", "/etc/passwd", "node_modules/x.js"]) {
      const r = await s.ask(id, { text: "q", file: { path: p, content: "x" } });
      expect(r.status).toBe(400);
    }
  });

  it("attaches the latest test output from the server's copy only when asked", async () => {
    const a = fakeAssistant({ script: [{ text: "a" }, { text: "b" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    // Simulate a finished test run: its saved output and its event.
    const runDir = path.join(s.root, id, "meta", "runs", "1");
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, "output.log"), "FAIL tests/items.test.ts OUTPUT_MARKER");
    await s.store.appendEvent(id, "test-run", { run: 1, status: "scored" });
    await s.ask(id, { text: "no output please" });
    expect(JSON.stringify(a.fake.calls[0].prompt)).not.toContain("OUTPUT_MARKER");
    await s.ask(id, { text: "why does it fail?", attachTestOutput: true });
    expect(JSON.stringify(a.fake.calls[1].prompt)).toContain("OUTPUT_MARKER");
    const prompts = (await s.events(id)).filter((e) => e.type === "prompt");
    expect(prompts[1].data).toMatchObject({ testOutput: true, testRun: 1 });
  });
});

// ======================================================================
// 4.5 LIMITS
// ======================================================================

describe("one provider per attempt (3.2)", () => {
  const OPTIONS = { anthropic: { effort: "low" } };

  it("keeps using the attempt's provider after the default changes", async () => {
    const a = twoFakes({
      gemini: { script: [{ text: "gemini answer" }] },
      claude: { script: [{ text: "claude one" }, { text: "claude two" }] },
      config: { defaultProvider: "claude" },
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id; // default: Claude
    expect(text(await s.ask(id, { text: "first" }))).toBe("claude one");
    a.cfg.defaultProvider = "gemini";
    expect(text(await s.ask(id, { text: "second" }))).toBe("claude two");
    expect(a.gemini.calls).toHaveLength(0);
    expect(a.claude.calls).toHaveLength(2);
    const replies = (await s.events(id)).filter((e) => e.type === "reply");
    expect(replies.map((r) => r.data.modelId)).toEqual(["cl-strong", "cl-strong"]);
  });

  it("refuses the next prompt, naming the provider and charging nothing, when its key is removed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-keyrm-"));
    const file = path.join(dir, "rehearse", "credentials.json");
    const env = { REHEARSE_CREDENTIALS_FILE: file, ASSISTANT_PROVIDER: "claude" } as Record<string, string | undefined>;
    saveProviderKey(file, "claude", "sk-ant-api03-TestKey_0123456789abcdefghijklmnop");
    const s = await serve(configuredAssistant(env));
    const id = (await s.start({ enabled: true })).json.id;
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant).toMatchObject({ provider: "claude", messagesLeft: 20 });
    removeProviderKey(file, "claude");
    const r = await s.ask(id, { text: "hi" });
    expect(r.status).toBe(503);
    expect(r.json.error).toMatch(/Anthropic/);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant).toMatchObject({ messagesLeft: 20, tokensUsed: 0 });
    expect((await s.events(id)).filter((e) => e.type === "prompt")).toHaveLength(0);
  });

  it("refuses when the attempt's provider is no longer registered at all", async () => {
    const s = await serve(twoFakes());
    const id = (await s.start({ enabled: true, provider: "claude" })).json.id;
    const only = fakeAssistant({ id: "gemini" }); // a server that now knows only Gemini
    s.deps.assistant = only;
    const r = await s.ask(id, { text: "hi" });
    expect(r.status).toBe(503);
  });

  it("passes the provider's options to the model on every step, and none when it has none", async () => {
    const a = twoFakes({
      claude: {
        providerOptions: OPTIONS,
        script: [{ toolCalls: [{ name: "list_files", input: { path: "." } }] }, { text: "done" }],
      },
      gemini: { script: [{ text: "g" }] },
    });
    const s = await serve(a);
    const claudeId = (await s.start({ enabled: true, context: "full-repo", provider: "claude" })).json.id;
    await s.ask(claudeId, { text: "look around" });
    expect(a.claude.calls).toHaveLength(2);
    for (const call of a.claude.calls) expect(call.providerOptions).toEqual(OPTIONS);
    const geminiId = (await s.start({ enabled: true, provider: "gemini" })).json.id;
    await s.ask(geminiId, { text: "hi" });
    expect(a.gemini.calls[0].providerOptions).toBeUndefined();
  });
});

describe("provider per prompt (5b.1)", () => {
  const promptTexts = (call: { prompt: unknown }) => JSON.stringify(call.prompt);

  it("records every usable provider at the start, with the chosen one as the starting provider", async () => {
    const s = await serve(twoFakes());
    const r = await s.start({ enabled: true, provider: "claude" });
    expect(r.json.assistant).toMatchObject({
      provider: "claude",
      modelId: "cl-strong",
      providers: {
        gemini: { models: { strong: "gem-strong", weak: "gem-weak" }, contextWindow: 1_048_576 },
        claude: { models: { strong: "cl-strong", weak: "cl-weak" }, contextWindow: 1_000_000 },
      },
    });
    const rec = await s.store.get(r.json.id);
    expect(rec?.assistant).toMatchObject({ providers: { gemini: expect.anything(), claude: expect.anything() } });
  });

  it("switches provider between prompts, sharing the history, the budget and the log", async () => {
    const a = twoFakes({ gemini: { script: [{ text: "gemini says two" }] }, claude: { script: [{ text: "claude says one" }] } });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, provider: "claude" })).json.id;
    expect(text(await s.ask(id, { text: "first question" }))).toBe("claude says one");
    expect(text(await s.ask(id, { text: "second question", provider: "gemini", tier: "weak" }))).toBe("gemini says two");
    // Gemini saw the first question and Claude's answer.
    const seen = promptTexts(a.gemini.calls[0]);
    expect(seen).toContain("first question");
    expect(seen).toContain("claude says one");
    expect(seen).toContain("second question");
    const replies = (await s.events(id)).filter((e) => e.type === "reply");
    expect(replies.map((r) => [r.data.provider, r.data.modelId, r.data.tier])).toEqual([
      ["claude", "cl-strong", "strong"],
      ["gemini", "gem-weak", "weak"],
    ]);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant).toMatchObject({ messagesLeft: 18, provider: "claude" });
  });

  it("uses the starting provider when a prompt names none, whatever the default is now", async () => {
    const a = twoFakes({ claude: { script: [{ text: "c" }] }, config: { defaultProvider: "gemini" } });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, provider: "claude" })).json.id;
    a.cfg.defaultProvider = "gemini";
    await s.ask(id, { text: "hi" });
    expect(a.claude.calls).toHaveLength(1);
    expect(a.gemini.calls).toHaveLength(0);
  });

  it("refuses a provider the attempt did not record, charging nothing", async () => {
    const gemini = fakeProvider({ id: "gemini", models: { strong: "gem-strong", weak: "gem-weak" } });
    const claude = fakeProvider({ id: "claude", models: { strong: "cl-strong", weak: "cl-weak" }, script: [{ text: "c" }] });
    let both = false; // Claude has no key at first, so the attempt starts without it recorded
    const cfg = testAssistantConfig();
    const s = await serve(assistantFrom(() => (both ? [gemini, claude] : [gemini]), () => cfg));
    const id = (await s.start({ enabled: true })).json.id;
    both = true; // a Claude key is saved after the attempt started
    const r = await s.ask(id, { text: "hi", provider: "claude" });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/did not record the provider "claude"/);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant).toMatchObject({ messagesLeft: 20, tokensUsed: 0 });
    expect(claude.calls).toHaveLength(0);
    expect((await s.events(id)).filter((e) => e.type === "prompt")).toHaveLength(0);
  });

  it("refuses a provider whose key was removed, naming it, while the other still works", async () => {
    const gemini = fakeProvider({ id: "gemini", models: { strong: "gem-strong", weak: "gem-weak" }, script: [{ text: "g ok" }] });
    const claude = fakeProvider({ id: "claude", models: { strong: "cl-strong", weak: "cl-weak" } });
    let claudeUsable = true;
    const claudeGated = { ...claude, status: () => (claudeUsable ? claude.status() : { usable: false as const, reason: "No Anthropic API key." }) };
    const cfg = testAssistantConfig();
    const s = await serve(assistantFrom(() => [gemini, claudeGated], () => cfg));
    const id = (await s.start({ enabled: true, provider: "claude" })).json.id;
    claudeUsable = false;
    const refused = await s.ask(id, { text: "hi" });
    expect(refused.status).toBe(503);
    expect(refused.json.error).toMatch(/Anthropic/);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant).toMatchObject({ messagesLeft: 20 });
    expect(text(await s.ask(id, { text: "hi", provider: "gemini" }))).toBe("g ok");
  });

  it("keeps older attempts working: one provider, no providers list", async () => {
    const a = twoFakes({ claude: { script: [{ text: "ok" }] } });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, provider: "claude" })).json.id;
    const rec = (await s.store.get(id))!;
    const { providers: _p, ...old } = rec.assistant as Extract<typeof rec.assistant, { enabled: true }>;
    await s.store.update(id, { assistant: old });
    const view = (await s.api("GET", `/api/attempts/${id}`)).json.assistant;
    expect(Object.keys(view.providers)).toEqual(["claude"]);
    expect((await s.ask(id, { text: "x", provider: "gemini" })).status).toBe(400);
    expect(text(await s.ask(id, { text: "x" }))).toBe("ok");
  });

  it("shares the token cap across providers", async () => {
    const a = twoFakes({
      gemini: { script: [{ text: "g", usage: { input: 30, output: 30 } }] },
      claude: { script: [{ text: "c", usage: { input: 30, output: 30 } }] },
      config: { tokenCap: 100 },
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, provider: "claude" })).json.id;
    await s.ask(id, { text: "one" });
    await s.ask(id, { text: "two", provider: "gemini" });
    const r = await s.ask(id, { text: "three", provider: "claude" });
    expect(r.status).toBe(409);
    expect(r.json.error).toMatch(/token cap/);
  });
});

describe("declined requests (3.3)", () => {
  it("ends as declined, uncharged, when the provider declines before any text", async () => {
    const a = fakeAssistant({ config: { messageBudget: 5 }, script: [{ declined: true }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "something the provider refuses" });
    expect(done(r)).toMatchObject({
      endReason: "declined", charged: false, messagesLeft: 5, note: "The provider declined this request.",
    });
    expect(r.events.some((e) => e.event === "error")).toBe(false); // distinct from an error
    const reply = (await s.events(id)).find((e) => e.type === "reply")!;
    expect(reply.data).toMatchObject({ endReason: "declined", charged: false, note: "The provider declined this request." });
    expect(reply.data.error).toBeUndefined();
  });

  it("charges once, and keeps the text, when the provider declines part-way", async () => {
    const a = fakeAssistant({ config: { messageBudget: 5 }, script: [{ text: "Here is what I can say so far.", declined: true }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "hello" });
    expect(text(r)).toBe("Here is what I can say so far.");
    expect(done(r)).toMatchObject({ endReason: "declined", charged: true, messagesLeft: 4 });
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant.messagesLeft).toBe(4);
  });

  it("shows the note in the rebuilt conversation, also after a restart", async () => {
    const a = fakeAssistant({ script: [{ text: "partial", declined: true }, { declined: true }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    await s.ask(id, { text: "one" });
    await s.ask(id, { text: "two" });
    const conv = (await s.api("GET", `/api/attempts/${id}/assistant/conversation`)).json;
    const turns = conv.turns ?? conv;
    expect(turns.map((t: any) => [t.reply.endReason, t.reply.charged, t.reply.note])).toEqual([
      ["declined", true, "The provider declined this request."],
      ["declined", false, "The provider declined this request."],
    ]);
    const again = await serve(fakeAssistant(), {}, s.root);
    const after = (await again.api("GET", `/api/attempts/${id}/assistant/conversation`)).json;
    expect((after.turns ?? after)[1].reply).toMatchObject({ endReason: "declined", note: "The provider declined this request." });
  });
});

describe("limits (4.5)", () => {
  it("refuses prompts when the attempt is not active, the assistant is off, or the input is bad", async () => {
    const a = fakeAssistant({ script: [] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    expect((await s.ask(id, { text: "" })).status).toBe(400);
    expect((await s.ask(id, { text: "x".repeat(4001) })).status).toBe(400);
    await s.store.update(id, { status: "finishing" }); // the explain step
    const r = await s.ask(id, { text: "help me explain" });
    expect(r.status).toBe(409);
    expect(r.json.error).toMatch(/finished/);
    const off = (await s.start({ enabled: false })).json.id;
    expect((await s.ask(off, { text: "hi" })).status).toBe(409);
    expect(a.fake.calls).toHaveLength(0); // nothing was sent to the model
  });

  it("refuses a second prompt while a reply is streaming, and stops when the browser leaves", async () => {
    const a = fakeAssistant({ script: [{ hang: true, text: "thinking" }, { text: "later" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const controller = new AbortController();
    const res = await fetch(`${s.base}/api/attempts/${id}/assistant/turns`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "first" }), signal: controller.signal,
    });
    // Read until the first text arrives, so the turn is surely running.
    const reader = res.body!.getReader();
    let seen = "";
    while (!seen.includes("event: text")) seen += new TextDecoder().decode((await reader.read()).value);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant.turnInProgress).toBe(true);
    const second = await s.ask(id, { text: "second" });
    expect(second.status).toBe(409);
    expect(second.json.error).toMatch(/already answering/);
    // The browser goes away: the turn ends as client-gone, with the text so far kept.
    controller.abort();
    await vi.waitFor(async () => expect((await s.events(id)).some((e) => e.type === "reply")).toBe(true), { timeout: 3000 });
    const reply = (await s.events(id)).find((e) => e.type === "reply")!;
    expect(reply.data).toMatchObject({ endReason: "client-gone", text: "thinking", charged: true });
    // The lock is released: the next prompt works.
    expect(done(await s.ask(id, { text: "again" }))).toMatchObject({ endReason: "complete" });
  });

  it("refuses prompts once the message budget is used, and doesn't charge failed turns", async () => {
    const a = fakeAssistant({
      config: { messageBudget: 1 },
      script: [{ error: new Error("boom") }, { text: "answer" }],
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const failed = await s.ask(id, { text: "one" });
    expect(failed.events.at(-1)).toMatchObject({ event: "error", data: { charged: false, messagesLeft: 1, kind: "other" } });
    expect(done(await s.ask(id, { text: "two" }))).toMatchObject({ charged: true, messagesLeft: 0 });
    const third = await s.ask(id, { text: "three" });
    expect(third.status).toBe(409);
    expect(third.json.error).toMatch(/no messages left/);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant.messagesLeft).toBe(0);
  });

  it("stops at the token cap after a step, then refuses prompts", async () => {
    const a = fakeAssistant({
      config: { tokenCap: 20 },
      script: [
        { text: "Looking.", toolCalls: [{ name: "list_files", input: { pattern: "src/**" } }], usage: { input: 15, output: 10 } },
        { text: "never sent" },
      ],
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "big question" });
    expect(done(r)).toMatchObject({ endReason: "token-cap", charged: true, tokensUsed: 25 });
    expect(done(r).note).toMatch(/token cap/);
    expect(a.fake.remaining()).toBe(1); // the second step never ran
    const next = await s.ask(id, { text: "more" });
    expect(next.status).toBe(409);
    expect(next.json.error).toMatch(/token cap/);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant.capReached).toBe(true);
  });

  it("ends at the step limit, charging only if text was produced", async () => {
    const toolStep = { toolCalls: [{ name: "list_files", input: { pattern: "**/*.ts" } }] };
    const a = fakeAssistant({ config: { messageBudget: 5 }, script: Array.from({ length: 8 }, () => toolStep) });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "loop forever" });
    // This fake ignores "no tools" on the last step (a disobedient model): the SDK refuses
    // that 8th tool call, so 7 tools ran, and the turn still ends as the step limit.
    expect(r.events.filter((e) => e.event === "tool")).toHaveLength(7);
    expect(done(r)).toMatchObject({ endReason: "step-limit", charged: false, messagesLeft: 5 });
    expect(done(r).note).toMatch(/8 tool steps/);
    // With some text along the way, it counts.
    a.fake.push({ text: "Let me check.", ...toolStep }, ...Array.from({ length: 7 }, () => toolStep));
    expect(done(await s.ask(id, { text: "again" }))).toMatchObject({ endReason: "step-limit", charged: true, messagesLeft: 4 });
  });

  it("turns the tools off on the last step, so a turn that reads a lot still ends with an answer", async () => {
    const toolStep = { toolCalls: [{ name: "list_files", input: { pattern: "**/*.ts" } }] };
    // 7 steps of reading, then the model answers on the 8th (the last) step.
    const a = fakeAssistant({ config: { messageBudget: 5 }, script: [...Array.from({ length: 7 }, () => toolStep), { text: "Here is what I found." }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "explain these failures" });
    expect(done(r)).toMatchObject({ endReason: "complete", charged: true, messagesLeft: 4 });
    // Only the last model call has the tools switched off and the "answer now" line.
    const choices = a.fake.calls.map((c) => c.toolChoice?.type ?? "auto");
    expect(choices).toEqual([...Array(7).fill("auto"), "none"]);
    const system = (c: (typeof a.fake.calls)[number]) => JSON.stringify(c.prompt.find((m) => m.role === "system"));
    expect(system(a.fake.calls[7])).toContain("tools are now off");
    expect(system(a.fake.calls[6])).not.toContain("tools are now off");
  });

  it("never turns the tools off in a turn that answers early", async () => {
    const a = fakeAssistant({ script: [{ text: "Short answer." }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    expect(done(await s.ask(id, { text: "hi" }))).toMatchObject({ endReason: "complete" });
    expect(a.fake.calls[0].toolChoice?.type ?? "auto").toBe("auto");
  });

  it("ends a model call or a turn that takes too long", async () => {
    const a = fakeAssistant({ script: [{ hang: true }] });
    const s = await serve(a, { assistantTimeouts: { modelCallMs: 100 } });
    const id = (await s.start({ enabled: true })).json.id;
    expect(done(await s.ask(id, { text: "slow" }))).toMatchObject({ endReason: "timeout", charged: false, messagesLeft: 20 });
    // The turn limit: each step is quick enough, but together they take too long.
    const b = fakeAssistant({
      script: [
        { toolCalls: [{ name: "list_files", input: { pattern: "*" } }], delayMs: 60 },
        { toolCalls: [{ name: "list_files", input: { pattern: "*" } }], delayMs: 60 },
        { text: "late", delayMs: 60 },
      ],
    });
    const t = await serve(b, { assistantTimeouts: { modelCallMs: 5000, turnMs: 400 } });
    const tid = (await t.start({ enabled: true })).json.id;
    expect(done(await t.ask(tid, { text: "slow overall" }))).toMatchObject({ endReason: "timeout" });
  });
});

// ======================================================================
// 4.6 PROVIDER ERRORS AND THE KEY
// ======================================================================

describe("provider errors and the key (4.6)", () => {
  const KEY = "AIzaSyLEAKTEST_0123456789abcdefghijklm";

  it("shows our message for an invalid key, and the key appears nowhere", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
    const invalid = new APICallError({
      message: `API key not valid. Please pass a valid API key. (${KEY})`,
      url: `https://generativelanguage.googleapis.com/v1beta/models/x:streamGenerateContent?key=${KEY}`,
      requestBodyValues: { key: KEY },
      statusCode: 400,
      responseBody: `{"error":{"message":"API key not valid: ${KEY}","status":"INVALID_ARGUMENT"}}`,
      isRetryable: false,
    });
    const base = testAssistantConfig();
    const providers = { ...base.providers, gemini: { ...base.providers.gemini, envKey: KEY } };
    const a = fakeAssistant({ config: { providers }, script: [{ error: invalid }, { text: "fine" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "hello" });
    const err = r.events.at(-1)!;
    expect(err.event).toBe("error");
    expect(err.data).toMatchObject({ kind: "invalid-key", charged: false });
    expect(err.data.message).toMatch(/Gemini API key was refused/);
    // Every response of a whole attempt, the console and every file in its folder.
    const responses = [
      r.text,
      (await s.ask(id, { text: "again" })).text,
      (await s.api("GET", `/api/attempts/${id}`)).text,
      (await s.api("GET", `/api/attempts/${id}/assistant/conversation`)).text,
      (await s.api("GET", "/api/assistant/settings")).text,
      (await s.api("DELETE", `/api/attempts/${id}`)).text, // end the attempt (writes the report)
      (await s.api("GET", `/api/attempts/${id}/report`)).text,
    ];
    for (const t of responses) expect(t).not.toContain(KEY);
    // The report names the assistant (6.1): the failed turn cost nothing, the second one did.
    expect(JSON.parse(responses[6]).assistant).toMatchObject({ enabled: true, provider: "fake", context: "full-repo", messagesUsed: 1 });
    expect(lines.some((l) => l.includes("invalid-key"))).toBe(true);
    for (const l of lines) expect(l).not.toContain(KEY);
    const files = fs.readdirSync(path.join(s.root, id), { recursive: true, withFileTypes: true }).filter((d) => d.isFile());
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      expect(fs.readFileSync(path.join(f.parentPath, f.name)).includes(KEY), path.join(f.parentPath, f.name)).toBe(false);
    }
  });
});

// ======================================================================
// 4.7 THE CONVERSATION
// ======================================================================

describe("Claude provider errors (3.4)", () => {
  const AKEY = "sk-ant-api03-TestKey_0123456789abcdefghijklmnopqrstuvwxyz";
  const GKEY = "AIzaTestKey_0123456789abcdefghijklmnopq";
  const anthropicError = (statusCode: number, type: string, message: string) =>
    new APICallError({
      message: `${message} (x-api-key: ${AKEY}, other: ${GKEY})`,
      url: "https://api.anthropic.com/v1/messages",
      requestBodyValues: { key: AKEY },
      statusCode,
      responseBody: JSON.stringify({ type: "error", error: { type, message: `${message} ${AKEY}` } }),
      isRetryable: false,
    });

  it("shows our message for an invalid Anthropic key, and neither key appears anywhere", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
    const base = testAssistantConfig();
    const providers = {
      gemini: { ...base.providers.gemini, envKey: GKEY },
      claude: { ...base.providers.claude, envKey: AKEY },
    };
    const a = twoFakes({
      claude: { script: [{ error: anthropicError(401, "authentication_error", "invalid x-api-key") }, { text: "fine" }] },
      config: { providers, defaultProvider: "claude" },
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "hello" });
    const err = r.events.at(-1)!;
    expect(err.event).toBe("error");
    expect(err.data).toMatchObject({ kind: "invalid-key", charged: false, messagesLeft: 20 });
    expect(err.data.message).toBe("The Anthropic API key was refused. Check the key in the assistant settings or ANTHROPIC_API_KEY in .env.");
    const responses = [
      r.text,
      (await s.ask(id, { text: "again" })).text,
      (await s.api("GET", `/api/attempts/${id}`)).text,
      (await s.api("GET", `/api/attempts/${id}/assistant/conversation`)).text,
      (await s.api("GET", "/api/assistant/settings")).text,
      (await s.api("DELETE", `/api/attempts/${id}`)).text,
      (await s.api("GET", `/api/attempts/${id}/report`)).text,
    ];
    for (const t of responses) {
      expect(t).not.toContain(AKEY);
      expect(t).not.toContain(GKEY);
    }
    expect(JSON.parse(responses[6]).assistant).toMatchObject({ provider: "claude", messagesUsed: 1 });
    expect(lines.some((l) => l.includes("invalid-key") && l.includes("status 401"))).toBe(true);
    for (const l of lines) {
      expect(l).not.toContain(AKEY);
      expect(l).not.toContain(GKEY);
      expect(l).not.toContain("sk-ant-");
    }
    const files = fs.readdirSync(path.join(s.root, id), { recursive: true, withFileTypes: true }).filter((d) => d.isFile());
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const body = fs.readFileSync(path.join(f.parentPath, f.name));
      expect(body.includes(AKEY), f.name).toBe(false);
      expect(body.includes(GKEY), f.name).toBe(false);
    }
  });

  it("says Anthropic is busy, without charging, when the provider is overloaded before any text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = twoFakes({
      claude: { script: [{ error: anthropicError(529, "overloaded_error", "Overloaded") }] },
      config: { defaultProvider: "claude" },
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "hello" });
    expect(r.events.at(-1)).toMatchObject({
      event: "error",
      data: { kind: "overloaded", message: "Anthropic is busy right now. Try again in a moment.", charged: false, messagesLeft: 20 },
    });
  });

  it("uses Gemini's wording for a Gemini attempt on the same server", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = twoFakes({ gemini: { script: [{ error: anthropicError(429, "x", "slow down") }] }, config: { defaultProvider: "gemini" } });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "hello" });
    expect(r.events.at(-1)!.data.message).toMatch(/^The Gemini API quota or rate limit was reached/);
  });
});

describe("conversation (4.7)", () => {
  it("is rebuilt from the log, also after a restart", async () => {
    const a = fakeAssistant({
      script: [
        { text: "one" },
        { toolCalls: [{ name: "search", input: { pattern: "remove", path: "src" } }] },
        { text: "two" },
        { text: "three" },
      ],
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    await s.ask(id, { text: "first", file: { path: "src/app.ts", content: "ignored in full-repo" } });
    await s.ask(id, { text: "second" });
    await s.ask(id, { text: "third", attachTestOutput: true });
    const conv = (await s.api("GET", `/api/attempts/${id}/assistant/conversation`)).json;
    expect(conv.turns.map((t: any) => [t.text, t.reply.text])).toEqual([["first", "one"], ["second", "two"], ["third", "three"]]);
    expect(conv.turns[0].openFile).toBe("src/app.ts");
    expect(conv.turns[1].reply.toolCalls).toEqual([{ tool: "search", target: "remove in src", ok: true }]);
    expect(conv.assistant.messagesLeft).toBe(17);
    expect(JSON.stringify(conv)).not.toContain("ignored in full-repo");
    // A new server over the same folder sees the same conversation.
    const restarted = await serve(a, {}, s.root);
    const again = (await restarted.api("GET", `/api/attempts/${id}/assistant/conversation`)).json;
    expect(again).toEqual(conv);
  });
});

// ======================================================================
// 4.8 THE SETTINGS SCREEN
// ======================================================================

describe("settings routes (4.8, 4.1)", () => {
  const GKEY = "AIzaSySAVETEST_9876543210zyxwvutsrqpon";
  const AKEY = "sk-ant-api03-SAVETEST_9876543210zyxwvutsrqponmlkjihg";
  // Every 8-character piece of each key's random part: none may appear in any response.
  const piecesOf = (key: string, skip: number) => Array.from({ length: key.length - 8 - skip + 1 }, (_, i) => key.slice(skip + i, skip + i + 8));
  const PIECES = [...piecesOf(GKEY, 4), ...piecesOf(AKEY, 13)];
  const noPartOfAnyKey = (t: string) => PIECES.forEach((p) => expect(t).not.toContain(p));

  const env = (over: Record<string, string> = {}) => ({
    REHEARSE_CREDENTIALS_FILE: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lab-creds-")), "rehearse", "credentials.json"),
    ...over,
  });
  const entry = (json: any, id: string) => json.providers.find((p: any) => p.id === id);

  it("lists both providers, with nothing configured", async () => {
    const s = await serve(configuredAssistant(env()));
    const { json } = await s.api("GET", "/api/assistant/settings");
    expect(json.providers.map((p: any) => p.id)).toEqual(["gemini", "claude"]);
    expect(entry(json, "gemini")).toMatchObject({
      name: "Google Gemini", usable: false, keySet: false, keySource: null, canChangeKey: true, contextWindow: 1_048_576,
      models: { strong: "gemini-4-hydrogen", weak: "gemini-3.5-flash-lite" },
    });
    expect(entry(json, "gemini").reason).toMatch(/GEMINI_API_KEY/);
    expect(entry(json, "claude")).toMatchObject({
      name: "Anthropic Claude", usable: false, keySet: false, keySource: null, canChangeKey: true, contextWindow: 1_000_000,
      models: { strong: "claude-sonnet-5-5", weak: "claude-haiku-5-5" },
    });
    expect(entry(json, "claude").reason).toMatch(/ANTHROPIC_API_KEY/);
    expect(json.defaultProvider).toBeNull();
    expect(json.defaults).toEqual({ messageBudget: 20, maxMessageBudget: 200, tokenCap: 500000, tier: "strong" });
  });

  it("saves and removes the Gemini key, changing availability, and never returns it", async () => {
    const e = env();
    const s = await serve(configuredAssistant(e));
    const saved = await s.api("PUT", "/api/assistant/settings/gemini-key", { key: GKEY });
    expect(entry(saved.json, "gemini")).toMatchObject({ usable: true, keySet: true, keySource: "settings-file" });
    expect(saved.json.defaultProvider).toBe("gemini");
    noPartOfAnyKey(saved.text);
    noPartOfAnyKey((await s.api("GET", "/api/assistant/settings")).text);
    expect(fs.readFileSync(e.REHEARSE_CREDENTIALS_FILE, "utf8")).toContain(GKEY);
    expect((await s.start({ enabled: true })).json.assistant).toMatchObject({ enabled: true, provider: "gemini" });

    const removed = await s.api("DELETE", "/api/assistant/settings/gemini-key");
    expect(entry(removed.json, "gemini")).toMatchObject({ usable: false, keySet: false });
    expect(removed.json.defaultProvider).toBeNull();
    expect(fs.existsSync(e.REHEARSE_CREDENTIALS_FILE)).toBe(false);
  });

  it("saves and removes the Anthropic key, changing only Claude's status", async () => {
    const e = env();
    const s = await serve(configuredAssistant(e));
    const saved = await s.api("PUT", "/api/assistant/settings/claude-key", { key: AKEY });
    expect(saved.status).toBe(200);
    expect(entry(saved.json, "claude")).toMatchObject({ usable: true, keySet: true, keySource: "settings-file" });
    expect(entry(saved.json, "gemini")).toMatchObject({ usable: false, keySet: false });
    expect(saved.json.defaultProvider).toBe("claude"); // the only usable one, whatever the configured default
    noPartOfAnyKey(saved.text);
    expect((await s.start({ enabled: true })).json.assistant).toMatchObject({ enabled: true, provider: "claude" });
    const removed = await s.api("DELETE", "/api/assistant/settings/claude-key");
    expect(entry(removed.json, "claude")).toMatchObject({ usable: false, keySet: false });
    expect(fs.existsSync(e.REHEARSE_CREDENTIALS_FILE)).toBe(false);
  });

  it("keeps each key when the other is saved or removed", async () => {
    const e = env();
    const s = await serve(configuredAssistant(e));
    await s.api("PUT", "/api/assistant/settings/gemini-key", { key: GKEY });
    const both = await s.api("PUT", "/api/assistant/settings/claude-key", { key: AKEY });
    expect(both.json.providers.map((p: any) => [p.id, p.usable])).toEqual([["gemini", true], ["claude", true]]);
    expect(both.json.defaultProvider).toBe("gemini");
    noPartOfAnyKey(both.text);
    const noClaude = await s.api("DELETE", "/api/assistant/settings/claude-key");
    expect(noClaude.json.providers.map((p: any) => [p.id, p.usable])).toEqual([["gemini", true], ["claude", false]]);
    const saved = JSON.parse(fs.readFileSync(e.REHEARSE_CREDENTIALS_FILE, "utf8"));
    expect(saved).toEqual({ geminiApiKey: GKEY });
    await s.api("PUT", "/api/assistant/settings/claude-key", { key: AKEY });
    const noGemini = await s.api("DELETE", "/api/assistant/settings/gemini-key");
    expect(noGemini.json.providers.map((p: any) => [p.id, p.usable])).toEqual([["gemini", false], ["claude", true]]);
    expect(JSON.parse(fs.readFileSync(e.REHEARSE_CREDENTIALS_FILE, "utf8"))).toEqual({ anthropicApiKey: AKEY });
  });

  it("follows ASSISTANT_PROVIDER when both providers are usable", async () => {
    const s = await serve(configuredAssistant(env({ GEMINI_API_KEY: GKEY, ANTHROPIC_API_KEY: AKEY, ASSISTANT_PROVIDER: "claude" })));
    const { json, text } = await s.api("GET", "/api/assistant/settings");
    expect(json.defaultProvider).toBe("claude");
    expect(json.providers.map((p: any) => p.keySource)).toEqual(["environment", "environment"]);
    noPartOfAnyKey(text);
  });

  it("refuses a bad key on either route without echoing it", async () => {
    const s = await serve(configuredAssistant(env()));
    for (const provider of ["gemini", "claude"]) {
      const key = provider === "gemini" ? GKEY : AKEY;
      const bad = await s.api("PUT", `/api/assistant/settings/${provider}-key`, { key: `${key} extra` });
      expect(bad.status).toBe(400);
      noPartOfAnyKey(bad.text);
      expect((await s.api("PUT", `/api/assistant/settings/${provider}-key`, {})).status).toBe(400);
    }
  });

  it("refuses changes to a key that comes from the environment, for its own provider only", async () => {
    const e = env({ ANTHROPIC_API_KEY: AKEY });
    const s = await serve(configuredAssistant(e));
    const view = await s.api("GET", "/api/assistant/settings");
    expect(entry(view.json, "claude")).toMatchObject({ usable: true, keySource: "environment", canChangeKey: false });
    expect(entry(view.json, "gemini")).toMatchObject({ canChangeKey: true });
    noPartOfAnyKey(view.text);
    const put = await s.api("PUT", "/api/assistant/settings/claude-key", { key: "sk-ant-api03-OTHER_000000000000000000000000" });
    expect(put.status).toBe(409);
    expect(put.json.error).toMatch(/ANTHROPIC_API_KEY/);
    noPartOfAnyKey(put.text);
    expect((await s.api("DELETE", "/api/assistant/settings/claude-key")).status).toBe(409);
    // The other provider is not affected.
    const gem = await s.api("PUT", "/api/assistant/settings/gemini-key", { key: GKEY });
    expect(gem.status).toBe(200);
    expect(entry(gem.json, "gemini")).toMatchObject({ usable: true, keySource: "settings-file" });
    expect(entry(gem.json, "claude")).toMatchObject({ keySource: "environment", canChangeKey: false });
    noPartOfAnyKey(gem.text);
    // And the same the other way round.
    const t = await serve(configuredAssistant(env({ GEMINI_API_KEY: GKEY })));
    expect((await t.api("PUT", "/api/assistant/settings/gemini-key", { key: "AIzaSyOTHER_KEY_000000000000000000000" })).status).toBe(409);
    expect((await t.api("DELETE", "/api/assistant/settings/gemini-key")).status).toBe(409);
    expect((await t.api("PUT", "/api/assistant/settings/claude-key", { key: AKEY })).status).toBe(200);
  });

  it("refuses requests addressed to another host name", async () => {
    const s = await serve(configuredAssistant(env()));
    const { port } = s;
    for (const method of ["GET", "PUT", "DELETE"]) {
      for (const suffix of method === "GET" ? [""] : ["/gemini-key", "/claude-key"]) {
        const status = await new Promise<number>((resolve) => {
          http
            .request({ host: "127.0.0.1", port, path: `/api/assistant/settings${suffix}`, method, headers: { host: "evil.example:80" } }, (res) => resolve(res.statusCode ?? 0))
            .end();
        });
        expect(status).toBe(403);
      }
    }
  });
});

// ======================================================================
// 4.9 STEERING AND 4.10 STOP
// ======================================================================

/**
 * Start a turn and keep its stream open, so a test can act while the reply streams.
 * `until(marker)` reads until the raw stream contains `marker`; `rest()` reads to the end
 * and returns every event of the turn.
 */
async function openTurn(base: string, id: string, body: unknown) {
  const res = await fetch(`${base}/api/attempts/${id}/assistant/turns`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let raw = "";
  return {
    async until(marker: string) {
      while (!raw.includes(marker)) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`the stream ended before ${marker}`);
        raw += decoder.decode(value, { stream: true });
      }
    },
    async rest(): Promise<Sse[]> {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return parseSse(raw);
        raw += decoder.decode(value, { stream: true });
      }
    },
  };
}

/** What one model call received, as [role, text] pairs (system prompt left out). */
const said = (call: { prompt: any[] }) =>
  call.prompt
    .filter((m) => m.role !== "system")
    .map((m) => [m.role, typeof m.content === "string" ? m.content : m.content.filter((p: any) => p.type === "text").map((p: any) => p.text).join("")]);

const listStep = { toolCalls: [{ name: "list_files", input: { pattern: "src/**" } }] };

describe("steering (4.9)", () => {
  it("adds a steer at the next step boundary, logs it in order and charges it", async () => {
    const a = fakeAssistant({
      config: { messageBudget: 5 },
      script: [{ text: ["Looking", " around."], ...listStep, delayMs: 40 }, { text: "Routes it is." }],
    });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const turn = await openTurn(s.base, id, { text: "where is the bug?" });
    await turn.until("event: text");
    const steer = await s.api("POST", `/api/attempts/${id}/assistant/turns/current/steer`, { text: "look at the routes" });
    expect(steer.status).toBe(202);
    expect(steer.json.id).toMatch(/-1$/);
    const events = await turn.rest();

    // The browser sees it delivered, between the first step's output and the second's.
    const order = events.map((e) => e.event);
    expect(events.find((e) => e.event === "steer")?.data).toEqual({ id: steer.json.id, delivered: true, step: 1 });
    expect(order.indexOf("steer")).toBeGreaterThan(order.indexOf("tool"));
    expect(text({ events })).toBe("Looking around.Routes it is.");
    // The second model call received it after the tool result.
    expect(said(a.fake.calls[1]).at(-1)).toEqual(["user", "look at the routes"]);
    // Two messages: the prompt and the steer, which both got reply text.
    expect(done({ events })).toMatchObject({ endReason: "complete", charged: true, messagesLeft: 3 });

    // The log: prompt, then steer, then reply.
    const log = (await s.events(id)).filter((e) => ["prompt", "steer", "reply"].includes(e.type));
    expect(log.map((e) => e.type)).toEqual(["prompt", "steer", "reply"]);
    expect(log[1].data).toEqual({
      promptSeq: log[0].seq, id: steer.json.id, text: "look at the routes",
      delivered: true, step: 1, reason: null, atChar: "Looking around.".length, charged: true,
    });
  });

  it("keeps the run going when a steer arrives during the final answer", async () => {
    const a = fakeAssistant({ script: [{ text: ["Answer ", "part."], delayMs: 40 }, { text: " Shorter." }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, context: "current-file" })).json.id; // no tools at all
    const turn = await openTurn(s.base, id, { text: "explain", file: { path: "package.json", content: "{}" } });
    await turn.until("event: text");
    expect((await s.api("POST", `/api/attempts/${id}/assistant/turns/current/steer`, { text: "be brief" })).status).toBe(202);
    const events = await turn.rest();
    expect(a.fake.calls).toHaveLength(2);
    expect(said(a.fake.calls[1]).slice(-2)).toEqual([["assistant", "Answer part."], ["user", "be brief"]]);
    expect(text({ events })).toBe("Answer part. Shorter.");
    expect(done({ events })).toMatchObject({ endReason: "complete", messagesLeft: 18 });
  });

  it("reports a steer that misses the step limit as not delivered, and doesn't charge it", async () => {
    const quick = Array.from({ length: 7 }, () => listStep);
    const a = fakeAssistant({ config: { messageBudget: 5 }, script: [...quick, { text: ["last", " one"], ...listStep, delayMs: 40 }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const turn = await openTurn(s.base, id, { text: "search everything" });
    await turn.until('"last"');
    const steer = await s.api("POST", `/api/attempts/${id}/assistant/turns/current/steer`, { text: "too late" });
    expect(steer.status).toBe(202);
    const events = await turn.rest();
    expect(events.find((e) => e.event === "steer")?.data).toEqual({ id: steer.json.id, delivered: false, reason: "stop-condition" });
    expect(done({ events })).toMatchObject({ endReason: "step-limit", messagesLeft: 4 }); // only the prompt
    expect(a.fake.calls.every((c) => !JSON.stringify(c.prompt).includes("too late"))).toBe(true);
    const logged = (await s.events(id)).find((e) => e.type === "steer")!;
    expect(logged.data).toMatchObject({ delivered: false, reason: "stop-condition", step: null, atChar: null, charged: false });
  });

  it("refuses a steer with no reply in progress, past the budget or cap, or when it is empty", async () => {
    const a = fakeAssistant({ config: { messageBudget: 2, tokenCap: 1000 }, script: [{ hang: true, text: "thinking" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const steerUrl = `/api/attempts/${id}/assistant/turns/current/steer`;
    const none = await s.api("POST", steerUrl, { text: "hello" });
    expect(none.status).toBe(409);
    expect(none.json.error).toMatch(/no reply is in progress/);

    const turn = await openTurn(s.base, id, { text: "first" });
    await turn.until("event: text");
    expect((await s.api("POST", steerUrl, { text: "" })).status).toBe(400);
    // The cap, counted from the record: pretend earlier turns used it all, then undo that.
    await s.store.update(id, { assistantUsage: { messagesUsed: 0, inputTokens: 1000, outputTokens: 0 } });
    const capped = await s.api("POST", steerUrl, { text: "still there?" });
    expect(capped.status).toBe(409);
    expect(capped.json.error).toMatch(/token cap/);
    await s.store.update(id, { assistantUsage: { messagesUsed: 0, inputTokens: 0, outputTokens: 0 } });
    // Budget 2: the prompt may use one and this steer the other...
    expect((await s.api("POST", steerUrl, { text: "one more" })).status).toBe(202);
    // ...so a second steer could go past it.
    const over = await s.api("POST", steerUrl, { text: "and another" });
    expect(over.status).toBe(409);
    expect(over.json.error).toMatch(/no messages left/);

    await s.api("POST", `/api/attempts/${id}/assistant/turns/current/stop`);
    await turn.rest();
    // Off: an attempt without the assistant can't be steered either.
    const off = (await s.start({ enabled: false })).json.id;
    expect((await s.api("POST", `/api/attempts/${off}/assistant/turns/current/steer`, { text: "hi" })).status).toBe(409);
  });

  it("puts steers back in order in the conversation and the next turn's history, also after a restart", async () => {
    const a = fakeAssistant({ script: [{ text: ["Looking", " around."], ...listStep, delayMs: 40 }, { text: "Routes it is." }, { text: "Sure." }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const turn = await openTurn(s.base, id, { text: "where is the bug?" });
    await turn.until("event: text");
    await s.api("POST", `/api/attempts/${id}/assistant/turns/current/steer`, { text: "look at the routes" });
    await turn.rest();

    for (const server of [s, await serve(a, {}, s.root)]) {
      const conv = (await server.api("GET", `/api/attempts/${id}/assistant/conversation`)).json.turns;
      expect(conv[0].steers).toEqual([
        { id: expect.any(String), text: "look at the routes", delivered: true, atChar: "Looking around.".length, reason: null },
      ]);
      expect(conv[0].reply.text).toBe("Looking around.Routes it is.");
    }
    await s.ask(id, { text: "thanks" });
    expect(said(a.fake.calls.at(-1)!)).toEqual([
      ["user", "where is the bug?"],
      ["assistant", "Looking around."],
      ["user", "look at the routes"],
      ["assistant", "Routes it is."],
      ["user", "thanks"],
    ]);
  });
});

describe("stop (4.10)", () => {
  const stopUrl = (id: string) => `/api/attempts/${id}/assistant/turns/current/stop`;

  it("stops before any text without charging, and after text with charging", async () => {
    const a = fakeAssistant({ script: [{ hang: true }, { hang: true, text: "partial" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;

    const first = await openTurn(s.base, id, { text: "one" });
    await first.until("event: start");
    expect((await s.api("POST", stopUrl(id))).status).toBe(202);
    expect(done({ events: await first.rest() })).toMatchObject({ endReason: "stopped", charged: false, messagesLeft: 20 });

    const second = await openTurn(s.base, id, { text: "two" });
    await second.until("event: text");
    await s.api("POST", stopUrl(id));
    const d = done({ events: await second.rest() });
    expect(d).toMatchObject({ endReason: "stopped", charged: true, messagesLeft: 19 });
    expect(d.note).toMatch(/you stopped the reply/);
    const reply = (await s.events(id)).filter((e) => e.type === "reply").at(-1)!;
    expect(reply.data).toMatchObject({ endReason: "stopped", text: "partial" });
    // The lock is released and a stop with nothing running is refused.
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant.turnInProgress).toBe(false);
    const nothing = await s.api("POST", stopUrl(id));
    expect(nothing.status).toBe(409);
    expect(nothing.json.error).toMatch(/no reply is in progress/);
  });

  it("reports a pending steer as not delivered when the reply is stopped", async () => {
    const a = fakeAssistant({ script: [{ hang: true, text: "partial" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const turn = await openTurn(s.base, id, { text: "one" });
    await turn.until("event: text");
    const steer = await s.api("POST", `/api/attempts/${id}/assistant/turns/current/steer`, { text: "wait" });
    await s.api("POST", stopUrl(id));
    const events = await turn.rest();
    expect(events.find((e) => e.event === "steer")?.data).toEqual({ id: steer.json.id, delivered: false, reason: "aborted" });
    expect(done({ events })).toMatchObject({ endReason: "stopped", messagesLeft: 19 }); // the prompt only
    expect((await s.events(id)).find((e) => e.type === "steer")!.data).toMatchObject({ delivered: false, charged: false });
  });
});

// ======================================================================
// 5.1 PASTE MATCHING
// ======================================================================

describe("paste matching (5.1)", () => {
  // Two replies: the first holds one short block, the second a longer block and a one-liner.
  const first = "Try this:\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n";
  const longBlock = [
    "export function removeMovie(list: Movie[], id: string) {",
    "  const i = list.findIndex((m) => m.id === id);",
    "  if (i === -1) return list;",
    "  const copy = [...list];",
    "  copy.splice(i, 1);",
    "  return copy;",
    "}",
  ].join("\n");
  const second = `Here is a fix:\n\n\`\`\`ts\n${longBlock}\n\`\`\`\n\nThen call it:\n\n\`\`\`\nremoveMovie(list, id);\n\`\`\`\n`;

  /** An attempt with the two replies above; returns the server, the id and each reply's event number. */
  async function withReplies() {
    const s = await serve(fakeAssistant({ script: [{ text: first }, { text: second }] }));
    const id = (await s.start({ enabled: true })).json.id;
    await s.ask(id, { text: "one" });
    await s.ask(id, { text: "two" });
    const [r1, r2] = (await s.events(id)).filter((e) => e.type === "reply").map((e) => e.seq);
    const paste = async (text: unknown, chars = 10, lines = 1) => {
      const res = await s.api("POST", `/api/attempts/${id}/events`, { type: "paste", data: { path: "src/app.ts", chars, lines, text } });
      expect(res.status).toBe(202);
      return (await s.events(id)).filter((e) => e.type === "paste").at(-1)!.data;
    };
    return { s, id, r1, r2, paste };
  }

  it("records an exact match when the block is pasted with different indentation", async () => {
    const { r2, paste } = await withReplies();
    const reindented = "\n" + longBlock.split("\n").map((l) => "    " + l.trim()).join("\n\n") + "\n";
    expect((await paste(reindented)).match).toEqual({ replySeq: r2, block: 0, kind: "exact" });
  });

  it("records a partial match for lines taken from a longer block", async () => {
    const { r2, paste } = await withReplies();
    const fourLines = longBlock.split("\n").slice(1, 5).join("\n");
    expect((await paste(fourLines)).match).toEqual({ replySeq: r2, block: 0, kind: "partial" });
  });

  it("matches the earlier reply's block too", async () => {
    const { r1, paste } = await withReplies();
    expect((await paste("const a = 1;\nconst b = 2;")).match).toEqual({ replySeq: r1, block: 0, kind: "exact" });
  });

  it("records no match for unrelated text", async () => {
    const { paste } = await withReplies();
    const data = await paste("console.log('something else entirely');\nprocess.exit(0);");
    expect(data).toHaveProperty("match", null);
  });

  it("does not match an oversize paste, but still logs its size", async () => {
    const { paste } = await withReplies();
    const huge = "x".repeat(50_001);
    const data = await paste(huge, 50_001, 1);
    expect(data).toEqual({ path: "src/app.ts", source: "browser", chars: 50_001, lines: 1, tooLargeToMatch: true });
  });

  it("never stores the pasted text", async () => {
    const { s, id, r2, paste } = await withReplies();
    const secretish = "const PASTED_MARKER_91 = 1;\nconst other = 2;";
    const data = await paste(secretish, secretish.length, 2);
    expect(data).toEqual({ path: "src/app.ts", source: "browser", chars: secretish.length, lines: 2, match: null });
    // Matched text is not kept either: only the reference to the reply and block.
    const matched = await paste(longBlock, longBlock.length, 7);
    expect(matched).toEqual({ path: "src/app.ts", source: "browser", chars: longBlock.length, lines: 7, match: { replySeq: r2, block: 0, kind: "exact" } });
    const raw = fs.readFileSync(path.join(s.root, id, "meta", "events.jsonl"), "utf8");
    expect(raw).not.toContain("PASTED_MARKER_91");
  });

  it("leaves a paste without text as before (no match field)", async () => {
    const { paste } = await withReplies();
    expect(await paste(undefined, 5, 1)).toEqual({ path: "src/app.ts", source: "browser", chars: 5, lines: 1 });
  });
});

describe("choosing the model, the budget and seeing the context (UI controls)", () => {
  it("starts with the tier and budget the candidate picked, or no limit", async () => {
    const a = fakeAssistant({ config: { messageBudget: 20, tier: "strong" } });
    const s = await serve(a);
    const picked = await s.start({ enabled: true, tier: "weak", messageBudget: 40 });
    expect(picked.json.assistant).toMatchObject({ tier: "weak", modelId: "fake-weak", messageBudget: 40, messagesLeft: 40 });
    const unlimited = await s.start({ enabled: true, messageBudget: null });
    expect(unlimited.json.assistant).toMatchObject({ tier: "strong", messageBudget: null, messagesLeft: null });
    // Nothing chosen: the configured defaults.
    expect((await s.start({ enabled: true })).json.assistant).toMatchObject({ tier: "strong", messageBudget: 20 });
  });

  it("refuses a tier or budget that is not allowed", async () => {
    const s = await serve(fakeAssistant());
    for (const bad of [{ tier: "medium" }, { messageBudget: 0 }, { messageBudget: 201 }, { messageBudget: 2.5 }, { messageBudget: "10" }]) {
      const r = await s.start({ enabled: true, ...bad });
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("never runs out with no limit, and counts what was used", async () => {
    const a = fakeAssistant({ script: [{ text: "one" }, { text: "two" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, messageBudget: null })).json.id;
    expect(done(await s.ask(id, { text: "a" }))).toMatchObject({ charged: true, messagesLeft: null });
    expect(done(await s.ask(id, { text: "b" }))).toMatchObject({ charged: true, messagesLeft: null });
    expect((await s.store.get(id))?.assistantUsage?.messagesUsed).toBe(2);
  });

  it("answers each prompt with the tier picked for it, and logs which model answered", async () => {
    const a = fakeAssistant({ script: [{ text: "strong answer" }, { text: "weak answer" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, tier: "strong" })).json.id;
    await s.ask(id, { text: "first" });
    await s.ask(id, { text: "second", tier: "weak" });
    const replies = (await s.events(id)).filter((e) => e.type === "reply");
    expect(replies.map((e) => [e.data.tier, e.data.modelId])).toEqual([["strong", "fake-strong"], ["weak", "fake-weak"]]);
    // The model the SDK was handed for each call matches.
    expect(a.fake.calls.length).toBe(2);
    const conv = (await s.api("GET", `/api/attempts/${id}/assistant/conversation`)).json;
    expect(conv.turns.map((t: { reply: { tier: string } }) => t.reply.tier)).toEqual(["strong", "weak"]);
    expect((await s.ask(id, { text: "x", tier: "medium" })).status).toBe(400);
  });

  it("lets an attempt from before tier switching use only its own model", async () => {
    const a = fakeAssistant({ script: [{ text: "ok" }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true, tier: "strong" })).json.id;
    // Make the record look like one saved before both models were recorded.
    const rec = (await s.store.get(id))!;
    const { models: _models, providers: _providers, ...old } = rec.assistant as Extract<typeof rec.assistant, { enabled: true }>;
    await s.store.update(id, { assistant: old });
    const r = await s.ask(id, { text: "x", tier: "weak" });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/did not record a weak model/);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant.models).toEqual({ strong: "fake-strong" });
  });

  it("reports how full the context window is: the last model call's input tokens", async () => {
    const toolStep = { toolCalls: [{ name: "list_files", input: { pattern: "**/*.ts" } }], usage: { input: 100, output: 5 } };
    const a = fakeAssistant({ script: [toolStep, { text: "done", usage: { input: 340, output: 20 } }] });
    const s = await serve(a);
    const id = (await s.start({ enabled: true })).json.id;
    const r = await s.ask(id, { text: "look" });
    expect(done(r)).toMatchObject({ contextTokens: 340, usage: { inputTokens: 440, outputTokens: 25 } });
    expect((await s.events(id)).find((e) => e.type === "reply")?.data.contextTokens).toBe(340);
    const conv = (await s.api("GET", `/api/attempts/${id}/assistant/conversation`)).json;
    expect(conv.turns[0].reply.contextTokens).toBe(340);
    expect((await s.api("GET", `/api/attempts/${id}`)).json.assistant.contextWindow).toBe(1_048_576);
  });
});

// ======================================================================
// assistant-scoring-rules 3.1: a report saved under rules version 1 is served as saved
// ======================================================================

describe("reports saved under rules version 1", () => {
  it("are returned unchanged, with the assistant areas not scored and the band not recomputed", async () => {
    const s = await serve(fakeAssistant({ script: [{ text: "hi" }] }));
    const id = (await s.start({ enabled: true })).json.id;
    await s.ask(id, { text: "What does `removeItem` do?" });
    await s.api("DELETE", `/api/attempts/${id}`); // ends the attempt and writes a current report
    const file = path.join(s.root, id, "meta", "report.json");
    const v2 = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(v2.rulesVersion).toBe(3); // a current report, rewritten below as version 1 saved it
    expect(v2.areas.find((a: any) => a.key === "prompts").score).toBe(4);
    // Turn it into what version 1 saved: both areas not scored, a band from the other areas.
    const reason = "the rules for this area come in a later version, so the assistant's use is recorded but not scored";
    const v1 = {
      ...v2,
      rulesVersion: 1,
      band: "needs work",
      bandRule: "saved by version 1",
      areas: v2.areas.map((a: any) => (["prompts", "checking"].includes(a.key) ? { key: a.key, label: a.label, score: null, rule: "Not scored", evidence: "", reason } : a)),
    };
    fs.writeFileSync(file, JSON.stringify(v1, null, 2));
    // Feedback links are added as the report is read; everything saved comes back as it was.
    const { links, ...served } = (await s.api("GET", `/api/attempts/${id}/report`)).json;
    expect(served).toEqual(v1);
    expect(links.areas).not.toHaveProperty("checking"); // not scored in the saved report
  });
});
