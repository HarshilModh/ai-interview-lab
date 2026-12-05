import type { LanguageModel } from "ai";
import type { AssistantConfig, Tier } from "../config.js";
import type { KeySource } from "./credentials.js";

/**
 * THE SEAM BETWEEN OUR CODE AND ANY AI COMPANY.
 *
 * The rest of the server never talks to Gemini (or Claude, later) directly. It asks
 * for an `AIProvider` and gets back "a model I can stream text from". Swapping
 * providers, or using the scripted fake in tests, then changes nothing else.
 *
 *   turn loop (group 4)  ->  AIProvider  ->  providers/gemini.ts  ->  Gemini API
 *                                        ->  providers/fake.ts    ->  a script (tests)
 *
 * Everything else the assistant does (the three tools, the limits, the log events)
 * lives in our code and is identical whichever provider is behind this interface.
 */

// Names the providers we have. "fake" is for tests only. Stored on the attempt so a
// report can say which provider answered.
export type ProviderId = "gemini" | "fake";

// The answer to "can I use this provider right now, and if not, why?".
export interface ProviderStatus {
  usable: boolean;
  /** Why the provider cannot be used, written for the candidate. Set when `usable` is false. */
  reason?: string;
  /** Where the Gemini key came from. Never the key itself. */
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
   * Returns two things: `model` (the object the AI SDK streams from) and `modelId`
   * (its name as text, e.g. "gemini-3.8-flash"), which is written on every reply so a
   * report can say exactly which model answered.
   *
   * `modelId` overrides the configured name. A running attempt passes the model it
   * recorded at its start, so editing .env mid-attempt never switches its model.
   */
  model(tier: Tier, modelId?: string): { modelId: string; model: LanguageModel };
}

/**
 * What the server asks for on each request, so a saved key takes effect without a restart.
 * Note they are functions: "give me the provider/configuration right now", not values
 * fixed at startup. Tests pass in a fake one through `Deps.assistant`.
 */
export interface AssistantService {
  provider(): AIProvider;
  /** The current settings from .env (budget, token cap, tier, models, credentials file). */
  config(): AssistantConfig;
}

// Thrown by `model()` when there is no key. Its own class, so later code can tell
// "the assistant isn't set up" apart from a network or Google error.
export class ProviderUnavailableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "ProviderUnavailableError";
  }
}
