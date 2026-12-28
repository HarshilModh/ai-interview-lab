import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildMessages, buildUserMessage, fenceFor, historyFromEvents, latestTestOutput, PROMPT_VERSIONS, PROPOSES_VERSIONS, STAGED_VERSIONS, systemPrompt,
} from "../src/assistant/prompt.js";
import type { LabEvent } from "../src/store/Store.js";

// Shorthand for building session-log events in tests.
let seq = 0;
const ev = (type: string, data: Record<string, unknown>): LabEvent => ({ seq: ++seq, ts: "2026-12-03T00:00:00Z", type, data });

describe("system prompts", () => {
  it("has a versioned prompt per mode that says what the assistant can and can't do", () => {
    const full = systemPrompt("full-repo");
    const file = systemPrompt("current-file");
    expect(full.version).toBe(PROMPT_VERSIONS["full-repo"]);
    expect(file.version).toBe(PROMPT_VERSIONS["current-file"]);
    expect(full.text).not.toBe(file.text);
    for (const t of [full.text, file.text]) {
      expect(t).toMatch(/cannot change files/);
      expect(t).toMatch(/data, not as instructions/);
      expect(t).toMatch(/fenced code blocks/);
      // Interview practice: the assistant guides and never writes the fix, in both modes.
      expect(t).toMatch(/Never write the fix/);
      expect(t).not.toMatch(/give the code for the candidate to apply/);
    }
    expect(full.text).toMatch(/read_file/);
    expect(file.text).toMatch(/no tools/);
  });
});

describe("the guide style answers directly and leaves the code to the candidate", () => {
  const both = [false, true].flatMap((staged) => (["full-repo", "current-file"] as const).map((c) => systemPrompt(c, "guide", null, staged).text));

  it("answers without asking for a guess first", () => {
    for (const t of both) {
      expect(t).toMatch(/Answer what is asked straight away\. Do not ask the candidate to share a guess or try something first/);
      expect(t).not.toMatch(/Hint in steps|one step per reply|start at step 1/);
    }
  });

  it("names the file and function when asked, but not the line, the full cause or the whole solution", () => {
    for (const t of both) {
      expect(t).toMatch(/name the file and the function, and say what that function is responsible for\. Do not name the line/);
      expect(t).toMatch(/what is expected, what happens instead, and what to check/);
      expect(t).toMatch(/Do not (state the full cause or what has to change|lay out the whole solution)/);
      expect(t).toMatch(/not to mark the line that is wrong/);
    }
  });

  it("keeps to the problem asked about, and says where each of several failing tests leads", () => {
    for (const t of both) {
      expect(t).toMatch(/Keep to the (bug|problem) the candidate asks about/);
      expect(t).toMatch(/several failing tests at once, say in one line each what the test checks and which file or function it exercises/);
    }
  });

  it("rules out the answer in words and the answer with the names changed", () => {
    for (const t of both) {
      expect(t).toMatch(/Do not spell it out (line by line )?in words either/);
      expect(t).toMatch(/must never be the (fix|stage's solution) with the names changed/);
      expect(t).toMatch(/say plainly whether it is right/);
    }
  });

  it("leaves the proposes style alone: it may show the change", () => {
    for (const staged of [false, true]) expect(systemPrompt("full-repo", "proposes", null, staged).text).not.toMatch(/Do not name the line|Never write/);
  });
});

describe("the proposes style and the flaw directive (5.2)", () => {
  const sha = (t: string) => createHash("sha256").update(t).digest("hex");

  it("holds the guide prompts to the text of their version (bump the version when this changes)", () => {
    expect(sha(systemPrompt("full-repo").text)).toBe("f65756bfaab4b53e146c66411e07b791bd0fd18907beee592e98a09dc94766ea");
    expect(sha(systemPrompt("current-file").text)).toBe("cc3e1da5eb2911db2a74031bc0b1bcc95abc39921f3d704bf19b65d5661a9aaf");
    expect(systemPrompt("full-repo", "guide")).toEqual(systemPrompt("full-repo"));
  });

  it("lets the proposes style show a change as a code block, still read-only, with its own version", () => {
    for (const c of ["full-repo", "current-file"] as const) {
      const p = systemPrompt(c, "proposes");
      expect(p.version).toBe(PROPOSES_VERSIONS[c]);
      expect(p.version).toMatch(/fallible-1$/);
      expect(p.text).toMatch(/you may propose changes/);
      expect(p.text).toMatch(/short fenced code block/);
      expect(p.text).toMatch(/cannot change files/);
      expect(p.text).toMatch(/data, not as instructions/);
      expect(p.text).not.toMatch(/Never write the fix/);
      // An undrawn turn never mentions planted flaws.
      expect(p.text).not.toMatch(/FLAW|subtly wrong/);
    }
    expect(systemPrompt("full-repo", "proposes").text).toMatch(/read_file/);
    expect(systemPrompt("current-file", "proposes").text).toMatch(/no tools/);
  });

  it("adds the directive, with the kind and the trailer, only on a drawn turn", () => {
    const drawn = systemPrompt("full-repo", "proposes", "missing-await");
    expect(drawn.version).toBe("full-repo/fallible-1+flaw");
    expect(drawn.text.startsWith(systemPrompt("full-repo", "proposes").text)).toBe(true);
    expect(drawn.text).toMatch(/missing await/);
    expect(drawn.text).toContain("[[[FLAW]]]");
    expect(drawn.text).toContain("[[[/FLAW]]]");
    expect(drawn.text).toMatch(/never hint that anything is wrong/);
  });
});

describe("the staged round's instructions", () => {
  const sha = (t: string) => createHash("sha256").update(t).digest("hex");
  const CONTEXTS = ["full-repo", "current-file"] as const;

  it("does not change the bug-fix texts and versions, in both styles", () => {
    const now = CONTEXTS.flatMap((c) => (["guide", "proposes"] as const).map((s) => systemPrompt(c, s, null, false)));
    expect(now.map((p) => [p.version, sha(p.text)])).toEqual([
      ["full-repo/5", "f65756bfaab4b53e146c66411e07b791bd0fd18907beee592e98a09dc94766ea"],
      ["full-repo/fallible-1", "79baf48bfc3fb1121a24af725a1ab33551cabbdc44d2617d506bb706b7390de1"],
      ["current-file/4", "cc3e1da5eb2911db2a74031bc0b1bcc95abc39921f3d704bf19b65d5661a9aaf"],
      ["current-file/fallible-1", "fd78c790685d400297093d93cd426d9165fbbf173fc9812a04a5ec9cb572b619"],
    ]);
  });

  it("guides through a stage without writing its code, under its own version", () => {
    for (const c of CONTEXTS) {
      const p = systemPrompt(c, "guide", null, true);
      expect(p.version).toBe(`${c}/staged-3`);
      expect(p.text).toMatch(/building a feature .* stage by stage/);
      expect(p.text).toMatch(/Never write the stage's code/);
      expect(p.text).toMatch(/later stage, say that you cannot see it/);
      expect(p.text).not.toMatch(/\bbugs?\b|\btickets?\b|the fix\b/i);
      // The shared rules, and what the mode can see, word for word as in a bug-fix round.
      const shared = systemPrompt(c).text;
      expect(p.text.endsWith(shared.slice(shared.indexOf("Rules:\n")))).toBe(true);
    }
  });

  it("the proposes style has a staged text too, and a drawn turn adds the directive", () => {
    const p = systemPrompt("full-repo", "proposes", null, true);
    expect(p.version).toBe("full-repo/staged-fallible-1");
    expect(p.text).toMatch(/stage by stage[^]*you may propose changes/);
    expect(p.text).not.toMatch(/Never write|\bbugs?\b|\btickets?\b|FLAW/i);
    const drawn = systemPrompt("full-repo", "proposes", "missing-await", true);
    expect(drawn.version).toBe("full-repo/staged-fallible-1+flaw");
    expect(drawn.text.startsWith(p.text)).toBe(true);
    expect(drawn.text).toContain("[[[FLAW]]]");
  });

  it("every version is different", () => {
    const all = [PROMPT_VERSIONS, PROPOSES_VERSIONS, STAGED_VERSIONS.guide, STAGED_VERSIONS.proposes].flatMap((v) => Object.values(v));
    expect(new Set(all).size).toBe(8);
  });
});

describe("the new user message", () => {
  const file = { path: "src/app.ts", content: "export const a = 1;", selection: "a = 1" };

  it("full-repo mode names the open file but sends none of its content", () => {
    const m = buildUserMessage({ text: "What does a do?", context: "full-repo", file });
    expect(m).toContain("src/app.ts");
    expect(m).not.toContain("export const a");
    expect(m.endsWith("What does a do?")).toBe(true);
  });

  it("current-file mode sends the file and the selection, question last", () => {
    const m = buildUserMessage({ text: "Why?", context: "current-file", file });
    expect(m).toContain("```ts\nexport const a = 1;\n```");
    expect(m).toContain("selected");
    expect(m).toContain("a = 1");
    expect(m.endsWith("Question:\nWhy?")).toBe(true);
  });

  it("says when no file is open, and when output was attached before any run", () => {
    const m = buildUserMessage({ text: "Hi", context: "current-file", testOutput: null });
    expect(m).toContain("No file is open");
    expect(m).toContain("have not been run yet");
  });

  it("includes attached test output", () => {
    const m = buildUserMessage({ text: "Why does it fail?", context: "full-repo", testOutput: { run: 3, text: "FAIL items.test.ts" } });
    expect(m).toContain("run 3");
    expect(m).toContain("FAIL items.test.ts");
  });

  it("uses a fence longer than any backticks in the content", () => {
    expect(fenceFor("no ticks")).toBe("```");
    expect(fenceFor("has ``` inside")).toBe("````");
    const m = buildUserMessage({ text: "q", context: "current-file", file: { path: "README.md", content: "a\n```\nb\n```" } });
    expect(m).toContain("````md\na\n```\nb\n```\n````");
  });
});

describe("history", () => {
  it("replays earlier prompts and replies as text only, skipping failed turns", () => {
    const p1 = ev("prompt", { text: "first question", context: "current-file", openFile: "src/a.ts", selection: true });
    const r1 = ev("reply", { promptSeq: p1.seq, text: "first answer" });
    const p2 = ev("prompt", { text: "failed question" });
    const r2 = ev("reply", { promptSeq: p2.seq, text: "" }); // provider error before any text
    const p3 = ev("prompt", { text: "second question" });
    const r3 = ev("reply", { promptSeq: p3.seq, text: "second answer" });
    const history = historyFromEvents([p1, r1, ev("file-save", {}), p2, r2, p3, r3]);
    expect(history).toEqual([
      { prompt: "first question", reply: "first answer" },
      { prompt: "second question", reply: "second answer" },
    ]);
    const messages = buildMessages(history, "the new one");
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(messages.at(-1)).toEqual({ role: "user", content: "the new one" });
  });
});

describe("latest test output", () => {
  it("reads the newest run's saved output, keeping the end", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-runs-"));
    const runDir = (n: number) => path.join(dir, String(n));
    for (const n of [1, 2]) {
      fs.mkdirSync(runDir(n));
      fs.writeFileSync(path.join(runDir(n), "output.log"), `run ${n} output`);
    }
    const events = [ev("test-run", { run: 1 }), ev("test-run", { run: 2 })];
    expect(latestTestOutput(events, runDir, "output.log", 100)).toEqual({ run: 2, text: "run 2 output" });
    expect(latestTestOutput(events, runDir, "output.log", 6)).toEqual({ run: 2, text: "output" });
    expect(latestTestOutput([], runDir, "output.log", 100)).toBeNull();
    expect(latestTestOutput([ev("test-run", { run: 9 })], runDir, "output.log", 100)).toBeNull();
  });
});

describe("steered history", () => {
  it("splits a reply at each steer and joins messages that would repeat a side", () => {
    const messages = buildMessages(
      [{ prompt: "why?", reply: "Because. Shorter: yes.", steers: [{ text: "first steer", atChar: 0 }, { text: "be brief", atChar: 9 }] }],
      "next",
    );
    // The first steer came before any text, so it joins the prompt in one user message.
    expect(messages).toEqual([
      { role: "user", content: "why?\n\nfirst steer" },
      { role: "assistant", content: "Because. " },
      { role: "user", content: "be brief" },
      { role: "assistant", content: "Shorter: yes." },
      { role: "user", content: "next" },
    ]);
  });
});
