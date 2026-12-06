import { MockLanguageModelV4 } from "ai/test";
import type { Tier } from "../../config.js";
import type { AIProvider, ProviderId, ProviderOptions, ProviderStatus } from "../AIProvider.js";

// Two TypeScript types borrowed from the SDK's own mock model, so this file doesn't need
// another package just for type names. You can read them as:
//   LanguageModelV4CallOptions = "what the SDK sends the model" (the conversation, the tools, ...)
//   LanguageModelV4StreamPart  = "one piece of the model's streamed reply" (a bit of text, a tool call, ...)
type LanguageModelV4CallOptions = Parameters<MockLanguageModelV4["doStream"]>[0];
type LanguageModelV4StreamPart =
  Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer P> ? P : never;

/**
 * A SCRIPTED STAND-IN FOR A REAL AI MODEL, USED ONLY BY TESTS.
 *
 * Real models are slow, cost money and answer differently each time, so tests can't
 * depend on them. Instead a test writes a script, for example:
 *
 *   fakeProvider({ script: [
 *     { text: "Let me look.", toolCalls: [{ name: "read_file", input: { path: "src/a.ts" } }] },
 *     { text: "It exports x." },
 *   ]})
 *
 * and the "model" replays it. Each script entry is ONE STEP of a turn: one trip to the
 * model. A step that makes tool calls ends with "tool-calls", so the SDK runs the
 * tools and asks the model again, which consumes the next script entry. Steps are used
 * in order across turns and tiers; no network is involved.
 *
 * Besides plain text and tool calls, a step can be scripted to fail before any text,
 * fail part-way through, or hang until aborted (to test timeouts and disconnects).
 */

// Token counts for one step: tokens read by the model (input) and written by it (output).
// Tests set these to check that usage is added up and the token cap works.
export interface FakeUsage {
  input: number;
  output: number;
}

// One script entry. It is one of three shapes (the `|` means "or"):
export type FakeStep =
  | {
      // SHAPE 1, the normal one: say something and/or call tools, then finish.
      /** Text sent as one delta per string. */
      text?: string | string[];
      /** Tool calls made after the text; the step then ends with finish reason `tool-calls`. */
      toolCalls?: { name: string; input: Record<string, unknown> }[];
      usage?: FakeUsage;
      /** End the step as a provider's safety stop would: finish reason `content-filter`. */
      declined?: true;
      /** Wait before each part, in milliseconds. */
      delayMs?: number;
    }
  | {
      // SHAPE 2: fail. Used to test provider errors (bad key, no quota, network down).
      /** Fail the model call. `before`: the call itself throws. `during`: after `text`, an error part. */
      error: unknown;
      when?: "before" | "during";
      text?: string | string[];
    }
  | {
      // SHAPE 3: start answering, then never finish. Used to test timeouts and the browser disconnecting.
      /** Never finish: the step waits until the call is aborted (for timeouts and disconnects). */
      hang: true;
      text?: string | string[];
    };

// What a test can pass to fakeProvider(). Everything is optional.
export interface FakeOptions {
  /** The id it registers under: "fake" by default, or "gemini"/"claude" to stand in for one. */
  id?: ProviderId;
  script?: FakeStep[]; // the steps to replay, in order
  status?: ProviderStatus; // pretend to be unusable, to test the "no assistant" paths
  models?: Record<Tier, string>; // names for the strong and weak "models"
  providerOptions?: ProviderOptions; // returned from model(), like Claude's effort; tests check each step receives them
}

// The fake is a normal AIProvider plus three extras that only tests need.
export interface FakeProvider extends AIProvider {
  /** Every model call, in order: prompt, tools and settings as the SDK sent them. */
  calls: LanguageModelV4CallOptions[];
  /** Steps not used yet. */
  remaining(): number;
  /** Append steps to the script. */
  push(...steps: FakeStep[]): void;
}

// Used when a step doesn't say how many tokens it "cost".
const DEFAULT_USAGE: FakeUsage = { input: 10, output: 5 };

// Converts our simple { input, output } into the detailed shape the SDK expects
// (it also tracks cached tokens and "reasoning" tokens, which we don't need, so they are 0).
function usagePart(u: FakeUsage) {
  return {
    inputTokens: { total: u.input, noCache: u.input, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: u.output, text: u.output, reasoning: 0 },
  };
}

// Lets a step's `text` be either one string or a list of strings: always returns a list.
const asList = (t: string | string[] | undefined) => (t === undefined ? [] : Array.isArray(t) ? t : [t]);

// Waits `ms` milliseconds, but stops early (by throwing) if the call is aborted meanwhile.
// This is how the fake behaves like a real network call that gets cancelled.
function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason); // already cancelled: stop immediately
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer); // cancelled while waiting: cancel the wait and report why
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/**
 * Turns one script step into the list of "stream parts" a real model would send, in
 * order: start, text (as small deltas), then either tool calls or a finish part that
 * carries the token usage. The SDK reads these exactly as it would read Gemini's.
 * (`n` is the step's number, used to give each text block and tool call a unique id.)
 */
function partsFor(step: FakeStep, n: number): LanguageModelV4StreamPart[] {
  // Every reply begins with a "stream-start" marker.
  const parts: LanguageModelV4StreamPart[] = [{ type: "stream-start", warnings: [] }];
  // Text goes out as: text-start, then one text-delta per piece (like a model typing), then text-end.
  const texts = asList(step.text);
  if (texts.length) {
    const id = `text-${n}`;
    parts.push({ type: "text-start", id });
    for (const delta of texts) parts.push({ type: "text-delta", id, delta });
    parts.push({ type: "text-end", id });
  }
  // A scripted error: send the text so far, then an error marker, and stop.
  if ("error" in step) {
    parts.push({ type: "error", error: step.error });
    return parts;
  }
  // A scripted hang: send the text so far and nothing else; the stream is kept open elsewhere.
  if ("hang" in step) return parts;
  // Tool calls. Ids look like "call-<step>-<number>", which tests rely on to match results to calls.
  const calls = step.toolCalls ?? [];
  calls.forEach((c, i) => {
    parts.push({ type: "tool-call", toolCallId: `call-${n}-${i}`, toolName: c.name, input: JSON.stringify(c.input) });
  });
  // The step ends with a "finish" part carrying token usage. The reason is "tool-calls" when the
  // model wants tools run (the SDK then runs them and asks again) and "stop" when it is done.
  parts.push({
    type: "finish",
    usage: usagePart(step.usage ?? DEFAULT_USAGE),
    finishReason:
      "declined" in step && step.declined
        ? { unified: "content-filter", raw: "REFUSAL" }
        : calls.length
          ? { unified: "tool-calls", raw: "TOOL_CALLS" }
          : { unified: "stop", raw: "STOP" },
  });
  return parts;
}

// Builds the fake provider. Most of the work is the `doStream` function inside it.
export function fakeProvider(opts: FakeOptions = {}): FakeProvider {
  const script = [...(opts.script ?? [])]; // our own copy, so the test's array isn't consumed
  const calls: LanguageModelV4CallOptions[] = []; // a log of every request the "model" received
  const models = opts.models ?? { strong: "fake-strong", weak: "fake-weak" };
  let stepNo = 0; // counts steps used, to number text blocks and tool calls

  // The SDK calls this once per step. We remember the call (so tests can inspect exactly
  // what was sent to the "model"), take the next script entry, and return its parts as a stream.
  async function doStream(options: LanguageModelV4CallOptions) {
    calls.push(options);
    const step = script.shift(); // take the next step off the front of the script
    const n = stepNo++;
    // The test asked for more model calls than it scripted: fail with a clear message.
    if (!step) throw new Error("fake provider: the script has no more steps");
    // An error "before" any text means the request itself fails, like a rejected API key.
    if ("error" in step && step.when !== "during") throw step.error;
    const parts = partsFor(step, n);
    const delay = "delayMs" in step ? (step.delayMs ?? 0) : 0;
    const signal = options.abortSignal; // fires if the turn is cancelled or times out
    let i = 0; // which part we will hand out next
    // A stream that hands out one part each time the reader asks for more. This lets us
    // pause between parts (delayMs) and stop at once if the call is aborted.
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async pull(controller) {
        try {
          if (i < parts.length) {
            // Hand out the next part (after the optional pause) and return.
            if (delay > 0) await sleep(delay, signal);
            controller.enqueue(parts[i++]);
            return;
          }
          // All parts have been handed out.
          if ("hang" in step) {
            // All parts sent but the stream never closes: wait here until aborted.
            await new Promise<never>((_, reject) => {
              if (signal?.aborted) return reject(signal.reason);
              signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
            });
          }
          controller.close(); // normal end of the reply
        } catch (err) {
          controller.error(err); // aborted (or similar): the reader sees an error
        }
      },
    });
    return { stream };
  }

  // Two "models" (strong and weak) that both read from the same script through doStream.
  const mocks: Record<Tier, MockLanguageModelV4> = {
    strong: new MockLanguageModelV4({ provider: "fake", modelId: models.strong, doStream }),
    weak: new MockLanguageModelV4({ provider: "fake", modelId: models.weak, doStream }),
  };
  const status = opts.status ?? { usable: true };

  // The finished provider: the normal AIProvider methods, plus the test-only extras.
  return {
    id: opts.id ?? "fake",
    status: () => status,
    // A recorded model name (from an attempt) is reported as given; the script is the same either way.
    model: (tier: Tier, modelId?: string) => ({
      modelId: modelId ?? models[tier],
      model: mocks[tier],
      ...(opts.providerOptions ? { providerOptions: opts.providerOptions } : {}),
    }),
    calls,
    remaining: () => script.length,
    push: (...steps) => void script.push(...steps),
  };
}
