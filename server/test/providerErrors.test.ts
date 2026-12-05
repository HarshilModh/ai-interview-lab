import { APICallError } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyProviderError, logProviderError, redact } from "../src/assistant/providerErrors.js";

const KEY = "AIzaSyTEST-0123456789abcdefghijklmnopq";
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
    expect(classifyProviderError(err, "m-1").kind).toBe(kind);
  });

  it("finds the real error inside a wrapper", () => {
    const wrapped = { name: "RetryError", lastError: apiError(429) };
    expect(classifyProviderError(wrapped, "m").kind).toBe("quota");
  });

  it("uses our own messages, never the raw one", () => {
    const c = classifyProviderError(apiError(400, `API key not valid ${KEY}`), "gemini-x");
    expect(c.message).toMatch(/Gemini API key was refused/);
    expect(c.message).not.toContain(KEY);
    expect(classifyProviderError(apiError(404), "gemini-x").message).toContain("gemini-x");
  });
});

describe("redaction", () => {
  afterEach(() => vi.restoreAllMocks());

  it("masks the configured key and anything shaped like a Google key", () => {
    expect(redact(`a ${KEY} b`, [KEY])).toBe("a *** b");
    expect(redact("other AIzaSyOTHER_0123456789abcdefghij x", [])).toBe("other *** x");
    expect(redact("short secrets are ignored: abc", ["abc"])).toContain("abc");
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
