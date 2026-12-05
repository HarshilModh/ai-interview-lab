import { APICallError } from "ai";

/**
 * WHEN THE AI PROVIDER FAILS: WHAT WE TELL THE CANDIDATE, AND WHAT WE LOG.
 *
 * Raw errors from the SDK are long, technical, and can contain things that must not
 * leave the server (the request URL, response bodies, in theory the key). So:
 *
 *   classifyProviderError(err)  -> one of six kinds, each with OUR OWN message.
 *                                  Only this message reaches the browser and the log.
 *   logProviderError(err, ...)  -> the raw details go to the server console, with
 *                                  anything that looks like an API key replaced by ***.
 */

export type ProviderErrorKind = "invalid-key" | "quota" | "model-not-found" | "network" | "timeout" | "other";

export interface ClassifiedError {
  kind: ProviderErrorKind;
  /** Written by us for the candidate. Never contains anything from the raw error. */
  message: string;
}

// Our messages, one per kind. `modelId` is ours too (from the attempt's settings).
function messageFor(kind: ProviderErrorKind, modelId: string): string {
  switch (kind) {
    case "invalid-key":
      return "The Gemini API key was refused. Check the key in the assistant settings or GEMINI_API_KEY in .env.";
    case "quota":
      return "The Gemini API quota or rate limit was reached. Wait a moment and try again, or check your limits in Google AI Studio.";
    case "model-not-found":
      return `The model "${modelId}" is not available with this key. Check ASSISTANT_MODEL_STRONG and ASSISTANT_MODEL_WEAK in .env.`;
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

/** Which of the six kinds an (already unwrapped) error is. */
function kindOf(e: unknown): ProviderErrorKind {
  if (APICallError.isInstance(e)) {
    // An HTTP answer from Google: the status code says what went wrong.
    const body = `${e.message} ${e.responseBody ?? ""}`;
    if (e.statusCode === 401 || e.statusCode === 403 || /API[_ ]KEY[_ ]INVALID|API key not valid/i.test(body)) return "invalid-key";
    if (e.statusCode === 429 || /RESOURCE_EXHAUSTED|quota/i.test(body)) return "quota";
    if (e.statusCode === 404) return "model-not-found";
    if (e.statusCode === 408 || e.statusCode === 504) return "timeout";
    if (e.statusCode === undefined) return "network"; // the request never got an answer
    return "other";
  }
  if (e && typeof e === "object") {
    const { name, code, message } = e as { name?: string; code?: string; message?: string };
    if (name === "TimeoutError") return "timeout";
    if (code && NETWORK_CODES.has(code)) return "network";
    if (name === "TypeError" && /fetch failed/i.test(message ?? "")) return "network"; // how Node's fetch reports it
  }
  return "other";
}

/** Sort an error into one of six kinds and attach our message for it. */
export function classifyProviderError(err: unknown, modelId: string): ClassifiedError {
  const kind = kindOf(innermost(err));
  return { kind, message: messageFor(kind, modelId) };
}

// Anything shaped like a Google API key ("AIza" + 35 characters), whatever the source.
const GOOGLE_KEY_SHAPE = /AIza[0-9A-Za-z_-]{20,}/g;

/** Replace every given secret, and anything shaped like a Google API key, with ***. */
export function redact(text: string, secrets: (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) {
    // Skip empty and very short values: replacing "a" everywhere would mangle the text.
    if (s && s.length >= 8) out = out.split(s).join("***");
  }
  return out.replace(GOOGLE_KEY_SHAPE, "***");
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
