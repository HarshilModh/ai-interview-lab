import type { LanguageModel, streamText } from "ai";
import type { AssistantConfig, ProviderName, Tier } from "../config.js";
import type { KeySource } from "./credentials.js";

/**
 * THE SEAM BETWEEN OUR CODE AND ANY AI COMPANY.
 *
 * The rest of the server never talks to Gemini or Claude directly. It asks
 * for an `AIProvider` and gets back "a model I can stream text from". Swapping
 * providers, or using the scripted fake in tests, then changes nothing else.
 *
 *   turn loop  ->  AIProvider  ->  providers/gemini.ts  ->  Gemini API
 *                              ->  providers/claude.ts  ->  Claude API (Anthropic)
 *                              ->  providers/fake.ts    ->  a script (tests)
 *
 * Everything else the assistant does (the three tools, the limits, the log events)
 * lives in our code and is identical whichever provider is behind this interface.
 */

// Names the providers we have. "fake" is for tests only. Stored on the attempt so a
// report can say which provider answered.
export type ProviderId = "gemini" | "claude" | "fake";

/**
 * Settings only one provider understands (for Claude: how hard to think), passed to
 * `streamText` unchanged. Keyed by the provider's name, e.g. `{ anthropic: {...} }`.
 */
export type ProviderOptions = NonNullable<Parameters<typeof streamText>[0]["providerOptions"]>;

// The answer to "can I use this provider right now, and if not, why?".
export interface ProviderStatus {
  usable: boolean;
  /** Why the provider cannot be used, written for the candidate. Set when `usable` is false. */
  reason?: string;
  /** Where the key came from. Never the key itself. */
  keySource?: KeySource;
}

/**
 * One model provider. Small on purpose: the turn loop, tools and limits are
 * ours and the same for every provider.
 */
export interface AIProvider {
  id: ProviderId;
  // Cheap question, no network call: used by the settings screen and before an attempt starts.
  status(): ProviderStatus;
  /**
   * The model for a tier. Throws when the provider is not usable.
   * Returns `model` (the object the AI SDK streams from), `modelId` (its name as text,
   * e.g. "gemini-4-hydrogen"), which is written on every reply so a report can say
   * exactly which model answered, and optionally `providerOptions`, which the turn loop
   * passes to `streamText` unchanged on every step.
   *
   * `modelId` overrides the configured name. A running attempt passes the model it
   * recorded at its start, so editing .env mid-attempt never switches its model.
   */
  model(tier: Tier, modelId?: string): { modelId: string; model: LanguageModel; providerOptions?: ProviderOptions };
}

/**
 * The provider registry the server asks on each request, so a saved key takes effect
 * without a restart. Note they are all functions: "tell me right now", not values fixed
 * at startup. Built by select.ts; tests pass in fakes through `Deps.assistant`.
 */
export interface AssistantService {
  /** Every known provider, usable or not, in a fixed order (Gemini, then Claude). */
  providers(): AIProvider[];
  /** One provider by id, usable or not; undefined if the server doesn't know it. */
  provider(id: ProviderId): AIProvider | undefined;
  /** The provider for a new attempt: the configured default if usable, else the first usable; undefined if none is. */
  defaultProvider(): AIProvider | undefined;
  /** The current settings from .env (budget, token cap, tier, models, credentials file). */
  config(): AssistantConfig;
  /** The keys people save on the settings screen. */
  keys: SavedKeys;
}

/** Where saved keys are kept: a file on this computer (local mode), or encrypted with the account (hosted mode). */
export interface SavedKeys {
  kept: "file" | "account";
  save(provider: ProviderName, key: string): Promise<void>;
  remove(provider: ProviderName): Promise<void>;
  /** Every key this service could use. To take them out of error messages, and for nothing else. */
  all(): string[];
}

/** Hosted mode: the assistant of one account, with that account's keys as they are now. */
export type AssistantOf = (owner: string) => Promise<AssistantService>;

/**
 * The assistant for a round or a person. In local mode there is one. In hosted mode there is none
 * without an owner, so a key can never be used for somebody else by leaving the owner out.
 */
export async function assistantFor(deps: { assistant: AssistantService | AssistantOf }, owner: string | undefined): Promise<AssistantService> {
  if (typeof deps.assistant !== "function") return deps.assistant;
  if (!owner) throw new Error("the assistant was asked for without an owner");
  return deps.assistant(owner);
}

/** Why no provider can be used: each provider's own reason, in the registry's order. */
export function noProviderReason(service: AssistantService): string {
  const reasons = service.providers().map((p) => p.status().reason).filter((r): r is string => !!r);
  return reasons.join(" ") || "the assistant is not available";
}

// Thrown by `model()` when there is no key. Its own class, so later code can tell
// "the assistant isn't set up" apart from a network or Google error.
export class ProviderUnavailableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "ProviderUnavailableError";
  }
}
