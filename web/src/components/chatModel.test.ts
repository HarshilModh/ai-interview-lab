import { describe, expect, it } from "vitest";
import type { ConversationTurn } from "../api";
import {
  endTurn, errorOpensSettings, failTurn, fromServer, inlinePieces, joinQueued, layoutTurn, modelChoices, newLiveTurn, paragraphs, parseReply, providerLabel, startingChoice, turnNote, windowFor, type Steer,
} from "./chatModel";

const steer = (id: string, state: Steer["state"], atChar: number | null, text = id): Steer => ({ id, text, state, atChar, reason: null });

describe("layoutTurn", () => {
  it("puts a delivered steer where it was added, between two stretches of reply", () => {
    const parts = layoutTurn({ reply: "Reading the routes. Now the answer.", steers: [steer("a", "delivered", 19)] });
    expect(parts.map((p) => (p.kind === "reply" ? p.text : `[${p.steer.id}]`))).toEqual(["Reading the routes.", "[a]", " Now the answer."]);
  });

  it("starts with the steer when it came before any reply text (atChar 0)", () => {
    const parts = layoutTurn({ reply: "Answer.", steers: [steer("a", "delivered", 0)] });
    expect(parts.map((p) => p.kind)).toEqual(["steer", "reply"]);
  });

  it("keeps the order two steers at the same point were sent in, and clamps a point past the end", () => {
    const parts = layoutTurn({ reply: "Hi", steers: [steer("b", "delivered", 2), steer("a", "delivered", 99)] });
    expect(parts.map((p) => (p.kind === "reply" ? p.text : p.steer.id))).toEqual(["Hi", "b", "a"]);
  });

  it("leaves pending and missed steers out of the reading order", () => {
    const parts = layoutTurn({ reply: "Answer.", steers: [steer("a", "pending", null), steer("b", "missed", null)] });
    expect(parts).toEqual([{ kind: "reply", text: "Answer." }]);
  });

  it("returns one empty reply part for a turn with no text yet, so the typing indicator has a place", () => {
    expect(layoutTurn({ reply: "", steers: [] })).toEqual([{ kind: "reply", text: "" }]);
  });
});

describe("fromServer", () => {
  const saved: ConversationTurn = {
    promptSeq: 7,
    ts: "2026-01-01T00:00:00.000Z",
    text: "What does it do?",
    context: "full-repo",
    openFile: "src/app.ts",
    selection: false,
    testOutput: false,
    steers: [
      { id: "7-1", text: "look at ids.ts", delivered: true, atChar: 5, reason: null },
      { id: "7-2", text: "too late", delivered: false, atChar: null, reason: "finished" },
    ],
    reply: {
      replySeq: 9,
      text: "Hello world",
      blocks: [],
      toolCalls: [{ tool: "read_file", target: "src/app.ts", ok: true }],
      endReason: "complete",
      note: null,
      charged: true,
      modelId: "m",
      tier: "strong",
      provider: "gemini",
      contextTokens: 120,
    },
  };

  it("keeps the prompt, the steers with their outcome, the tools and the reply", () => {
    const s = fromServer(saved);
    expect(s).toMatchObject({ key: "p7", text: "What does it do?", openFile: "src/app.ts", reply: "Hello world", live: false, endReason: "complete" });
    expect(s.steers.map((x) => [x.id, x.state, x.atChar, x.reason])).toEqual([
      ["7-1", "delivered", 5, null],
      ["7-2", "missed", null, "finished"],
    ]);
    expect(s.tools).toEqual([{ tool: "read_file", target: "src/app.ts", ok: true }]);
  });

  it("copes with a prompt that never got a reply", () => {
    expect(fromServer({ ...saved, steers: [], reply: null })).toMatchObject({ reply: "", tools: [], endReason: null });
  });
});

describe("joinQueued", () => {
  it("queues a missed steer, or adds it after what was already queued", () => {
    expect(joinQueued(null, "check ids.ts")).toBe("check ids.ts");
    expect(joinQueued("first", "second")).toBe("first\n\nsecond");
  });
});

describe("parseReply", () => {
  it("separates prose from fenced code and keeps the language", () => {
    expect(parseReply("Try this:\n\n```ts\nconst a = 1;\n```\n\nThen run it.")).toEqual([
      { kind: "text", text: "Try this:\n" },
      { kind: "code", lang: "ts", text: "const a = 1;", closed: true },
      { kind: "text", text: "\nThen run it." },
    ]);
  });

  it("treats a block with no closing fence as open, running to the end (a reply still streaming)", () => {
    expect(parseReply("```js\nlet x")).toEqual([{ kind: "code", lang: "js", text: "let x", closed: false }]);
  });

  it("accepts tilde fences, longer fences and removes the fence's indentation", () => {
    expect(parseReply("  ~~~~\n  a\n    b\n  ~~~~")).toEqual([{ kind: "code", lang: null, text: "a\n  b", closed: true }]);
  });

  it("does not take inline triple backticks for a fence", () => {
    expect(parseReply("use ```x``` inline")).toEqual([{ kind: "text", text: "use ```x``` inline" }]);
  });

  it("never turns HTML into anything but text", () => {
    const [seg] = parseReply('<img src=x onerror="alert(1)">');
    expect(seg).toEqual({ kind: "text", text: '<img src=x onerror="alert(1)">' });
  });
});

describe("paragraphs and inline code", () => {
  it("splits on blank lines and keeps line breaks inside a paragraph", () => {
    expect(paragraphs("one\ntwo\n\n\nthree\n")).toEqual(["one\ntwo", "three"]);
  });

  it("marks inline code and nothing else", () => {
    expect(inlinePieces("call `remove(id)` then `x`")).toEqual([
      { code: false, text: "call " },
      { code: true, text: "remove(id)" },
      { code: false, text: " then " },
      { code: true, text: "x" },
    ]);
    expect(inlinePieces("a lone ` backtick")).toEqual([{ code: false, text: "a lone ` backtick" }]);
  });
});

describe("a declined reply", () => {
  const DECLINED = "The provider declined this request.";
  const saved = (text: string, charged: boolean): ConversationTurn => ({
    promptSeq: 3, ts: "2026-01-01T00:00:00.000Z", text: "hello", context: "full-repo", openFile: null, selection: false, testOutput: false, steers: [],
    reply: { replySeq: 4, text, blocks: [], toolCalls: [], endReason: "declined", note: DECLINED, charged, modelId: "claude-sonnet-5-5", tier: "strong", provider: null, contextTokens: null },
  });

  it("shows the note in place when it arrives live, keeping the text produced before it", () => {
    let t = newLiveTurn("live1", "hello", null);
    t = { ...t, reply: "Here is what I can say so far." };
    t = endTurn(t, { endReason: "declined", note: DECLINED });
    expect(t).toMatchObject({ live: false, endReason: "declined", reply: "Here is what I can say so far.", error: null });
    expect(turnNote(t)).toBe(DECLINED);
  });

  it("shows the note for a decline before any text, as a finished reply and not as an error", () => {
    const t = endTurn(newLiveTurn("live2", "hello", null), { endReason: "declined", note: DECLINED });
    expect(t.reply).toBe("");
    expect(t.error).toBeNull();
    expect(turnNote(t)).toBe(DECLINED);
  });

  it("still shows the note when the conversation is rebuilt from the server", () => {
    expect(turnNote(fromServer(saved("", false)))).toBe(DECLINED);
    const withText = fromServer(saved("Partial answer", true));
    expect(withText.reply).toBe("Partial answer");
    expect(turnNote(withText)).toBe(DECLINED);
  });

  it("shows no note for a normal end, or an ended reply that has no note", () => {
    expect(turnNote({ endReason: "complete", note: "ignored" })).toBeNull();
    expect(turnNote({ endReason: "stopped", note: null })).toBeNull();
    expect(turnNote({ endReason: null, note: null })).toBeNull();
  });
});

describe("a provider error", () => {
  it("shows the busy message in place and leaves the turn without a reply or a note", () => {
    const t = failTurn(newLiveTurn("live3", "hello", null), { message: "Anthropic is busy right now. Try again in a moment.", kind: "overloaded" });
    expect(t).toMatchObject({ live: false, reply: "", endReason: null, note: null });
    expect(t.error).toEqual({ message: "Anthropic is busy right now. Try again in a moment.", kind: "overloaded" });
    expect(turnNote(t)).toBeNull();
  });

  it("offers the settings shortcut for a refused key only", () => {
    expect(errorOpensSettings("invalid-key")).toBe(true);
    for (const kind of ["overloaded", "quota", "model-not-found", "network", "timeout", "other", "connection"]) {
      expect(errorOpensSettings(kind)).toBe(false);
    }
  });
});

describe("which provider and model answers the next prompt", () => {
  const view = (providers: Record<string, { models: Partial<Record<"strong" | "weak", string>>; contextWindow: number | null }>, start = "gemini") =>
    ({
      enabled: true, context: "full-repo", tier: "strong", provider: start, modelId: "x", models: {}, contextWindow: 1000, providers,
      messageBudget: 20, messagesLeft: 20, tokenCap: 1, tokensUsed: 0, capReached: false, turnInProgress: false,
    }) as Parameters<typeof modelChoices>[0];
  const both = view({
    gemini: { models: { strong: "g-s", weak: "g-w" }, contextWindow: 1000 },
    claude: { models: { strong: "c-s", weak: "c-w" }, contextWindow: 200 },
  });

  it("lists every provider's models, providers in order and strong before weak", () => {
    expect(modelChoices(both).map((c) => `${c.provider}/${c.tier}/${c.model}`)).toEqual([
      "gemini/strong/g-s", "gemini/weak/g-w", "claude/strong/c-s", "claude/weak/c-w",
    ]);
  });

  it("lists only the tiers an older attempt recorded", () => {
    const old = view({ gemini: { models: { strong: "g-s" }, contextWindow: null } });
    expect(modelChoices(old)).toEqual([{ provider: "gemini", tier: "strong", model: "g-s" }]);
  });

  it("starts at the attempt's own provider and tier, or the last reply's", () => {
    expect(startingChoice(both)).toEqual({ provider: "gemini", tier: "strong" });
    expect(startingChoice(both, { provider: "claude", tier: "weak" })).toEqual({ provider: "claude", tier: "weak" });
    expect(startingChoice(both, { provider: null, tier: null })).toEqual({ provider: "gemini", tier: "strong" });
  });

  it("ignores a reply from a provider or tier the attempt can't use", () => {
    expect(startingChoice(both, { provider: "openai", tier: "weak" })).toEqual({ provider: "gemini", tier: "weak" });
    const one = view({ gemini: { models: { strong: "g-s" }, contextWindow: null } });
    expect(startingChoice(one, { provider: "gemini", tier: "weak" })).toEqual({ provider: "gemini", tier: "strong" });
  });

  it("measures the context against the window of the provider that answered", () => {
    expect(windowFor(both, "claude")).toBe(200);
    expect(windowFor(both, "gemini")).toBe(1000);
    expect(windowFor(both, null)).toBe(1000);
    expect(windowFor(both, "unknown")).toBe(1000);
  });

  it("names providers, falling back to the id", () => {
    expect(providerLabel("claude")).toBe("Claude");
    expect(providerLabel("other")).toBe("other");
  });
});
