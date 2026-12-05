import { describe, expect, it } from "vitest";
import { extractCodeBlocks, matchPaste, normalizeLines } from "../src/assistant/codeBlocks.js";

describe("extractCodeBlocks", () => {
  it("numbers backtick and tilde blocks in order with their language", () => {
    const reply = [
      "Try this:",
      "```ts title=fix",
      "const a = 1;",
      "```",
      "and then",
      "~~~~",
      "npm test",
      "~~~~",
    ].join("\n");
    expect(extractCodeBlocks(reply)).toEqual([
      { index: 0, lang: "ts", text: "const a = 1;" },
      { index: 1, lang: null, text: "npm test" },
    ]);
  });

  it("needs a closing fence of the same character, at least as long", () => {
    const reply = ["````js", "a", "```", "b", "````", "after"].join("\n");
    expect(extractCodeBlocks(reply)).toEqual([{ index: 0, lang: "js", text: "a\n```\nb" }]);
    const mixed = ["```", "x", "~~~", "y", "```"].join("\n");
    expect(extractCodeBlocks(mixed)[0].text).toBe("x\n~~~\ny");
  });

  it("removes the opening fence's indentation and runs an unclosed block to the end", () => {
    const reply = ["  ```py", "  def f():", "      return 1", "no close"].join("\n");
    expect(extractCodeBlocks(reply)).toEqual([{ index: 0, lang: "py", text: "def f():\n    return 1\nno close" }]);
  });

  it("ignores inline code and text without fences", () => {
    expect(extractCodeBlocks("use ```inline` here and `x`")).toEqual([]);
    expect(extractCodeBlocks("plain answer")).toEqual([]);
  });
});

describe("normalizeLines", () => {
  it("ignores indentation, spacing and blank lines", () => {
    expect(normalizeLines("  if (x)  {\n\n\treturn   1;\n  }\n")).toEqual(["if (x) {", "return 1;", "}"]);
  });
});

describe("matchPaste", () => {
  const block = ["function remove(id) {", "  const i = items.findIndex((x) => x.id === id);", "  if (i >= 0) items.splice(i, 1);", "  return i >= 0;", "}"].join("\n");
  const replies = [{ replySeq: 5, blocks: [{ index: 0, lang: "ts", text: "npm test" }, { index: 1, lang: "ts", text: block }] }];

  it("is exact despite different indentation and blank lines", () => {
    const pasted = block.split("\n").map((l) => "        " + l.trim()).join("\n\n");
    expect(matchPaste(pasted, replies)).toEqual({ replySeq: 5, block: 1, kind: "exact" });
  });

  it("is partial for a run of lines inside a block", () => {
    const pasted = block.split("\n").slice(1, 3).join("\n");
    expect(matchPaste(pasted, replies)).toEqual({ replySeq: 5, block: 1, kind: "partial" });
  });

  it("counts one long line as partial, but never a lone brace or a short line", () => {
    expect(matchPaste("const i = items.findIndex((x) => x.id === id);", replies)?.kind).toBe("partial");
    expect(matchPaste("}", replies)).toBeNull();
    expect(matchPaste("return i >= 0;", replies)).toBeNull();
  });

  it("finds nothing for unrelated text or whitespace", () => {
    expect(matchPaste("console.log('hello world, unrelated');\nfoo();", replies)).toBeNull();
    expect(matchPaste("  \n\n ", replies)).toBeNull();
  });

  it("prefers exact over partial, then the latest reply", () => {
    const two = [
      { replySeq: 3, blocks: [{ index: 0, lang: null, text: block }] },
      { replySeq: 9, blocks: [{ index: 0, lang: null, text: block }] },
    ];
    expect(matchPaste(block, two)).toEqual({ replySeq: 9, block: 0, kind: "exact" });
    // The newer reply only contains it as part of a bigger block: the older exact match wins.
    const exactOlder = [
      { replySeq: 3, blocks: [{ index: 0, lang: null, text: block }] },
      { replySeq: 9, blocks: [{ index: 2, lang: null, text: `// header\n${block}` }] },
    ];
    expect(matchPaste(block, exactOlder)).toEqual({ replySeq: 3, block: 0, kind: "exact" });
  });
});
