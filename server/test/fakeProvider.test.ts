import { isStepCount, streamText, tool } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { fakeProvider } from "../src/assistant/providers/fake.js";

const readFile = tool({
  description: "Read a file",
  inputSchema: z.object({ path: z.string() }),
  execute: async ({ path }) => ({ path, content: "export const x = 1;" }),
});

describe("fake provider", () => {
  it("streams a scripted tool call and two text steps in order, with the scripted usage", async () => {
    const fake = fakeProvider({
      script: [
        { text: ["Let me ", "look."], toolCalls: [{ name: "read_file", input: { path: "src/a.ts" } }], usage: { input: 100, output: 20 } },
        { text: ["It exports ", "x."], usage: { input: 150, output: 30 } },
      ],
    });
    const { model, modelId } = fake.model("weak");
    expect(modelId).toBe("fake-weak");

    const result = streamText({
      model,
      prompt: "What does a.ts do?",
      tools: { read_file: readFile },
      stopWhen: isStepCount(5),
    });

    const seen: string[] = [];
    for await (const part of result.stream) {
      if (part.type === "text-delta") seen.push(`text:${part.text}`);
      if (part.type === "tool-call") seen.push(`call:${part.toolName}:${JSON.stringify(part.input)}`);
      if (part.type === "tool-result") seen.push(`result:${part.toolName}`);
      if (part.type === "finish-step") seen.push("step");
    }

    expect(seen).toEqual([
      "text:Let me ",
      "text:look.",
      'call:read_file:{"path":"src/a.ts"}',
      "result:read_file",
      "step",
      "text:It exports ",
      "text:x.",
      "step",
    ]);
    const total = await result.totalUsage;
    expect(total.inputTokens).toBe(250);
    expect(total.outputTokens).toBe(50);
    expect(fake.calls).toHaveLength(2);
    expect(fake.remaining()).toBe(0);
  });

  it("fails a call before any text, or mid-stream after text", async () => {
    const fake = fakeProvider({ script: [{ error: new Error("boom") }, { error: new Error("late"), when: "during", text: "partial" }] });
    const errors: unknown[] = [];

    const first = streamText({ model: fake.model("strong").model, prompt: "hi", onError: ({ error }) => void errors.push(error) });
    await first.consumeStream();
    expect(String(errors[0])).toMatch(/boom/);

    const second = streamText({ model: fake.model("strong").model, prompt: "hi", onError: ({ error }) => void errors.push(error) });
    let text = "";
    for await (const part of second.stream) if (part.type === "text-delta") text += part.text;
    expect(text).toBe("partial");
    expect(errors.some((e) => String(e).includes("late"))).toBe(true);
  });

  it("hangs until the call is aborted", async () => {
    const fake = fakeProvider({ script: [{ hang: true, text: "thinking" }] });
    const controller = new AbortController();
    const result = streamText({ model: fake.model("strong").model, prompt: "hi", abortSignal: controller.signal });
    let text = "";
    setTimeout(() => controller.abort(), 50);
    for await (const part of result.stream) if (part.type === "text-delta") text += part.text;
    expect(text).toBe("thinking");
  });

  it("can report itself unusable", () => {
    const fake = fakeProvider({ status: { usable: false, reason: "off" } });
    expect(fake.status()).toEqual({ usable: false, reason: "off" });
  });
});
