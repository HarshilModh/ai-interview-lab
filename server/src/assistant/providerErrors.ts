import { APICallError } from "ai";
import type { ProviderId } from "./AIProvider.js";
import type { KeySource } from "./credentials.js";

/**
 * WHEN THE AI PROVIDER FAILS: WHAT WE TELL THE CANDIDATE, AND WHAT WE LOG.
 *
 * Raw errors from the SDK are long, technical, and can contain things that must not
 * leave the server (the request URL, response bodies, in theory the key). So:
 *
 *   classifyProviderError(err, provider, model)
 *                               -> one of seven kinds, each with OUR OWN message, worded
 *                                  for the provider that failed (Gemini or Anthropic).
 *                                  Only this message reaches the browser and the log.
 *   logProviderError(err, ...)  -> the raw details go to the server console, with
 *                                  anything that looks like an API key replaced by ***.
 */

export type ProviderErrorKind = "invalid-key" | "quota" | "model-not-found" | "overloaded" | "network" | "timeout" | "other";

export interface ClassifiedError {
  kind: ProviderErrorKind;
  /** Written by us for the candidate. Never contains anything from the raw error. */
  message: string;
}

// Our messages, one per kind and provider. `modelId` is ours too (from the attempt's settings).
// Claude's wording names Anthropic and the Claude settings; everything else (Gemini, and the
// scripted fake in tests) gets Gemini's wording, which is unchanged from before Claude existed.
function messageFor(kind: ProviderErrorKind, provider: ProviderId, modelId: string): string {
  const claude = provider === "claude";
  switch (kind) {
    case "invalid-key":
      return claude
        ? "The Anthropic API key was refused. Check the key in the assistant settings or ANTHROPIC_API_KEY in .env."
        : "The Gemini API key was refused. Check the key in the assistant settings or GEMINI_API_KEY in .env.";
    case "quota":
      return claude
        ? "The Anthropic rate limit or credit was reached. Wait and try again, or check your plan and billing in the Claude Console."
        : "The Gemini API quota or rate limit was reached. Wait a moment and try again, or check your limits in Google AI Studio.";
    case "model-not-found":
      return claude
        ? `The model "${modelId}" is not available with this key. Check CLAUDE_MODEL_STRONG and CLAUDE_MODEL_WEAK in .env.`
        : `The model "${modelId}" is not available with this key. Check GEMINI_MODEL_STRONG and GEMINI_MODEL_WEAK in .env.`;
    case "overloaded":
      return claude ? "Anthropic is busy right now. Try again in a moment." : "The AI provider is busy right now. Try again in a moment.";
    case "network":
      return "Could not reach the AI provider. Check your internet connection and try again.";
    case "timeout":
      return "The AI provider did not answer in time. Try again.";
    default:
      return "The AI provider returned an error. Try again.";
  }
}

// The SDK sometimes wraps the real error (for example a RetryError holding `lastError`,
// or an error with a `cause`). Dig down to the innermost one that says what went wrong.
function innermost(err: unknown): unknown {
  let e = err;
  for (let depth = 0; depth < 5 && e && typeof e === "object"; depth++) {
    if (APICallError.isInstance(e)) return e; // the most useful kind: stop here
    const next = (e as { lastError?: unknown; cause?: unknown }).lastError ?? (e as { cause?: unknown }).cause;
    if (!next) break;
    e = next;
  }
  return e;
}

// Network failure codes from Node's networking layer (no connection, DNS failure, ...).
const NETWORK_CODES = new Set(["ENOTFOUND", "ECONNREFUSED", "ECONNRESET", "EAI_AGAIN", "ETIMEDOUT", "ENETUNREACH", "EHOSTUNREACH"]);

/** The `type` Anthropic puts in its error bodies ("permission_error", "overloaded_error", ...), if the body has one. */
function anthropicErrorType(body: string): string | undefined {
  return /"type"\s*:\s*"([a-z_]+_error)"/.exec(body)?.[1];
}

/** Which of the seven kinds an (already unwrapped) error is. */
function kindOf(e: unknown, provider: ProviderId): ProviderErrorKind {
  if (APICallError.isInstance(e)) {
    const body = `${e.message} ${e.responseBody ?? ""}`;
    if (provider === "claude") {
      // An HTTP answer from Anthropic: the status and the error type in the body say what went wrong.
      const type = anthropicErrorType(body);
      if (e.statusCode === 401 || (e.statusCode === 403 && type === "permission_error")) return "invalid-key";
      if (e.statusCode === 429 || /credit balance is too low/i.test(body)) return "quota";
      if (e.statusCode === 404 && (type === undefined || type === "not_found_error")) return "model-not-found";
      if (e.statusCode === 529 || type === "overloaded_error") return "overloaded";
      if (e.statusCode === 408 || e.statusCode === 504) return "timeout";
      if (e.statusCode === undefined) return "network"; // the request never got an answer
      return "other";
    }
    // An HTTP answer from Google: the status code says what went wrong.
    if (e.statusCode === 401 || e.statusCode === 403 || /API[_ ]KEY[_ ]INVALID|API key not valid/i.test(body)) return "invalid-key";
    if (e.statusCode === 429 || /RESOURCE_EXHAUSTED|quota/i.test(body)) return "quota";
    if (e.statusCode === 404) return "model-not-found";
    if (e.statusCode === 408 || e.statusCode === 504) return "timeout";
    if (e.statusCode === undefined) return "network"; // the request never got an answer
    return "other";
  }
  if (e && typeof e === "object") {
    const { name, code, message, error } = e as { name?: string; code?: string; message?: string; error?: { type?: string } };
    if (name === "TimeoutError") return "timeout";
    if (code && NETWORK_CODES.has(code)) return "network";
    if (name === "TypeError" && /fetch failed/i.test(message ?? "")) return "network"; // how Node's fetch reports it
    // Anthropic can also fail a reply that already started streaming, as an error event
    // with no HTTP status of its own.
    if (provider === "claude" && error?.type === "overloaded_error") return "overloaded";
  }
  return "other";
}

/** Sort an error into one of seven kinds and attach our message for it, worded for the provider and for where its key came from. */
export function classifyProviderError(err: unknown, provider: ProviderId, modelId: string, source?: KeySource): ClassifiedError {
  const kind = kindOf(innermost(err), provider);
  const message = messageFor(kind, provider, modelId);
  // A person who plays in hosted mode has no .env.
  return { kind, message: source === "account" ? message.replace(/ or \w+ in \.env| Check \w+ and \w+ in \.env\./, "") : message };
}

// Anything shaped like an API key, whatever the source: Google's ("AIza" + 35 characters)
// and Anthropic's ("sk-ant-" followed by at least 20 key characters).
const KEY_SHAPES = [/AIza[0-9A-Za-z_-]{20,}/g, /sk-ant-[0-9A-Za-z_-]{20,}/g];

/** Replace every given secret, and anything shaped like a Google or Anthropic key, with ***. */
export function redact(text: string, secrets: (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) {
    // Skip empty and very short values: replacing "a" everywhere would mangle the text.
    if (s && s.length >= 8) out = out.split(s).join("***");
  }
  for (const shape of KEY_SHAPES) out = out.replace(shape, "***");
  return out;
}

/**
 * Write a provider error to the server console for debugging, redacted. Only chosen
 * fields are printed (never the whole error object, which holds the request).
 */
export function logProviderError(err: unknown, kind: ProviderErrorKind, attemptId: string, secrets: (string | undefined)[]): void {
  const e = innermost(err);
  const fields: string[] = [];
  if (e && typeof e === "object") {
    const { name, message } = e as { name?: string; message?: string };
    if (name) fields.push(name);
    if (message) fields.push(message);
    if (APICallError.isInstance(e)) {
      if (e.statusCode !== undefined) fields.push(`status ${e.statusCode}`);
      if (e.responseBody) fields.push(`body ${e.responseBody.slice(0, 500)}`);
    }
  } else {
    fields.push(String(e));
  }
  console.error(redact(`[assistant] provider error (${kind}) in attempt ${attemptId}: ${fields.join(" | ")}`, secrets));
}
