import { describe, expect, it } from "vitest";
import type { ConversationTurn } from "../api";
import { fromServer, inlinePieces, joinQueued, layoutTurn, paragraphs, parseReply, type Steer } from "./chatModel";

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
