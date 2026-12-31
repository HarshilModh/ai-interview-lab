import { APICallError } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyProviderError, logProviderError, redact } from "../src/assistant/providerErrors.js";

const KEY = "AIzaSyTEST-0123456789abcdefghijklmnopq";
const AKEY = "sk-ant-api03-TEST_0123456789abcdefghijklmnopqrstuvwxyz";
const apiError = (statusCode: number | undefined, responseBody = "") =>
  new APICallError({ message: `request failed ${KEY}`, url: `https://example.test/v1?key=${KEY}`, requestBodyValues: {}, statusCode, responseBody, isRetryable: false });

describe("classifyProviderError", () => {
  it.each([
    [apiError(400, '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}'), "invalid-key"],
    [apiError(403), "invalid-key"],
    [apiError(429, "RESOURCE_EXHAUSTED"), "quota"],
    [apiError(404), "model-not-found"],
    [apiError(504), "timeout"],
    [apiError(500), "other"],
    [apiError(undefined), "network"],
    [Object.assign(new Error("getaddrinfo"), { code: "ENOTFOUND" }), "network"],
    [new TypeError("fetch failed"), "network"],
    [Object.assign(new Error("slow"), { name: "TimeoutError" }), "timeout"],
    [new Error("something else"), "other"],
    ["a string", "other"],
  ])("classifies %#", (err, kind) => {
    expect(classifyProviderError(err, "gemini", "m-1").kind).toBe(kind);
  });

  it("finds the real error inside a wrapper", () => {
    const wrapped = { name: "RetryError", lastError: apiError(429) };
    expect(classifyProviderError(wrapped, "gemini", "m").kind).toBe("quota");
  });

  it("uses our own messages, never the raw one", () => {
    const c = classifyProviderError(apiError(400, `API key not valid ${KEY}`), "gemini", "gemini-x");
    expect(c.message).toMatch(/Gemini API key was refused/);
    expect(c.message).not.toContain(KEY);
    expect(classifyProviderError(apiError(404), "gemini", "gemini-x").message).toContain("gemini-x");
  });

  it("keeps Gemini's wording unchanged", () => {
    const msg = (e: unknown, m = "m") => classifyProviderError(e, "gemini", m).message;
    expect(msg(apiError(401))).toBe("The Gemini API key was refused. Check the key in the assistant settings or GEMINI_API_KEY in .env.");
    expect(msg(apiError(429))).toBe("The Gemini API quota or rate limit was reached. Wait a moment and try again, or check your limits in Google AI Studio.");
    expect(msg(apiError(404), "gemini-x")).toMatch(/^The model "gemini-x" is not available with this key\./);
    expect(msg(apiError(504))).toBe("The AI provider did not answer in time. Try again.");
  });
});

describe("classifyProviderError for Claude", () => {
  const body = (type: string, message = "x") => JSON.stringify({ type: "error", error: { type, message } });
  const claude = (e: unknown, m = "claude-sonnet-5-5") => classifyProviderError(e, "claude", m);

  it.each([
    ["401 authentication_error", apiError(401, body("authentication_error")), "invalid-key"],
    ["403 permission_error", apiError(403, body("permission_error")), "invalid-key"],
    ["403 of another kind", apiError(403, body("forbidden")), "other"],
    ["429 rate_limit_error", apiError(429, body("rate_limit_error")), "quota"],
    ["400 credit balance too low", apiError(400, body("invalid_request_error", "Your credit balance is too low to access the Anthropic API.")), "quota"],
    ["400 any other bad request", apiError(400, body("invalid_request_error", "messages: text content blocks must be non-empty")), "other"],
    ["404 not_found_error", apiError(404, body("not_found_error", "model: claude-x")), "model-not-found"],
    ["529 overloaded_error", apiError(529, body("overloaded_error", "Overloaded")), "overloaded"],
    ["overloaded_error with another status", apiError(200, body("overloaded_error")), "overloaded"],
    ["504", apiError(504), "timeout"],
    ["500 api_error", apiError(500, body("api_error")), "other"],
    ["no HTTP answer", apiError(undefined), "network"],
    ["fetch failed", new TypeError("fetch failed"), "network"],
    ["a timeout", Object.assign(new Error("slow"), { name: "TimeoutError" }), "timeout"],
    ["a streamed overloaded error", { error: { type: "overloaded_error", message: "Overloaded" } }, "overloaded"],
    ["a wrapped 401", { name: "RetryError", lastError: apiError(401, body("authentication_error")) }, "invalid-key"],
  ])("%s", (_name, err, kind) => {
    expect(claude(err).kind).toBe(kind);
  });

  it("names Anthropic and what to check, and never repeats the raw error", () => {
    const raw = apiError(401, `${body("authentication_error", `invalid x-api-key ${AKEY}`)}`);
    const c = claude(raw);
    expect(c.message).toBe("The Anthropic API key was refused. Check the key in the assistant settings or ANTHROPIC_API_KEY in .env.");
    expect(claude(apiError(429, body("rate_limit_error"))).message).toBe(
      "The Anthropic rate limit or credit was reached. Wait and try again, or check your plan and billing in the Claude Console.",
    );
    expect(claude(apiError(404, body("not_found_error")), "claude-nope").message).toBe(
      'The model "claude-nope" is not available with this key. Check CLAUDE_MODEL_STRONG and CLAUDE_MODEL_WEAK in .env.',
    );
    expect(claude(apiError(529, body("overloaded_error"))).message).toBe("Anthropic is busy right now. Try again in a moment.");
    for (const m of [c.message, claude(apiError(529, body("overloaded_error", AKEY))).message]) expect(m).not.toContain(AKEY);
  });

  it("the Gemini rules do not apply to Claude's answers", () => {
    // 403 and the word "quota" mean something else for Gemini.
    expect(claude(apiError(403, "quota")).kind).toBe("other");
    expect(classifyProviderError(apiError(403, "quota"), "gemini", "m").kind).toBe("invalid-key");
  });
});

describe("redaction", () => {
  afterEach(() => vi.restoreAllMocks());

  it("masks the configured key and anything shaped like a Google key", () => {
    expect(redact(`a ${KEY} b`, [KEY])).toBe("a *** b");
    expect(redact("other AIzaSyOTHER_0123456789abcdefghij x", [])).toBe("other *** x");
    expect(redact("short secrets are ignored: abc", ["abc"])).toContain("abc");
  });

  it("masks Anthropic keys, configured or just shaped like one", () => {
    expect(redact(`a ${AKEY} b`, [AKEY])).toBe("a *** b");
    expect(redact(`header x-api-key: ${AKEY}`, [])).toBe("header x-api-key: ***");
    expect(redact("sk-ant-short is not a key", [])).toBe("sk-ant-short is not a key");
    expect(redact(`both ${KEY} and ${AKEY}`, [])).toBe("both *** and ***");
  });

  it("logs an Anthropic error redacted, even when only the other key is configured", () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    logProviderError(apiError(401, `{"error":{"message":"invalid x-api-key ${AKEY}"}}`), "invalid-key", "att2", [KEY]);
    expect(lines[0]).toContain("status 401");
    expect(lines[0]).not.toContain(AKEY);
    expect(lines[0]).not.toContain("sk-ant");
  });

  it("logs a redacted line with the status and body", () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    logProviderError(apiError(400, `bad key ${KEY}`), "invalid-key", "att1", [KEY]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("invalid-key");
    expect(lines[0]).toContain("status 400");
    expect(lines[0]).not.toContain(KEY);
    expect(lines[0]).not.toContain("AIza");
  });
});

describe("a key saved by an account", () => {
  it("no message sends its owner to a file or a setting of the server", () => {
    for (const provider of ["gemini", "claude"] as const) {
      for (const e of [apiError(401), apiError(429), apiError(404), apiError(503), apiError(504), new TypeError("fetch failed"), new Error("x")]) {
        const message = classifyProviderError(e, provider, "m-1", "account").message;
        expect(message).not.toMatch(/\.env|[A-Z]+_[A-Z]+/);
        expect(message).toMatch(/\.$/);
      }
      expect(classifyProviderError(apiError(401), provider, "m-1", "settings-file").message).toContain(".env");
    }
  });
});
