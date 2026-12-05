import { ASSISTANT_LIMITS, type Tier } from "../config.js";
import { HttpError } from "../errors.js";
import type { AssistantContext, AssistantSettings, AssistantUsage, AttemptRecord } from "../store/Store.js";
import type { AssistantService, ProviderId } from "./AIProvider.js";

/**
 * THE ASSISTANT'S SETTINGS FOR ONE ATTEMPT.
 *
 * When an attempt starts, the candidate chooses "assistant on or off", a context mode,
 * a model tier and a message budget. This file turns that choice plus the configuration of that moment into the
 * settings stored on the attempt record, and turns the record back into what the
 * browser may see (messages left, tokens used; never a key).
 *
 *   POST /api/attempts { assistant: { enabled, context, tier?, messageBudget? } }
 *        -> parseAssistantRequest()   check the browser's input
 *        -> resolveAssistantSettings() fill in what wasn't chosen from the config, and
 *                                      record both tiers' models
 *        -> stored on the record (attempts.ts)
 *   GET /api/attempts/:id
 *        -> assistantView()           what the browser shows
 */

/** What the browser may ask for. A missing `assistant` means "off". */
export interface AssistantRequest {
  enabled: boolean;
  context: AssistantContext;
  /** The starting tier; the configured one when not given. It can be switched per prompt later. */
  tier?: Tier;
  /** Messages for this attempt: a number, null for no limit, or undefined for the configured default. */
  messageBudget?: number | null;
}

/** "strong" or "weak"; anything else is a 400. Used here and for each prompt (turn.ts). */
export function parseTier(value: unknown, field: string): Tier | undefined {
  if (value === undefined) return undefined;
  if (value !== "strong" && value !== "weak") throw new HttpError(400, `${field} must be "strong" or "weak"`);
  return value;
}

// The attempts whose assistant is answering right now. Kept in memory (like the test
// runner's `running` set): after a restart no turn can be running anyway.
const activeTurns = new Set<string>();

export const turnInProgress = (attemptId: string) => activeTurns.has(attemptId);

/**
 * Mark a turn as running. Returns false when one already runs for this attempt, so the
 * check and the marking happen in one step and two prompts can't both slip through.
 */
export function claimTurn(attemptId: string): boolean {
  if (activeTurns.has(attemptId)) return false;
  activeTurns.add(attemptId);
  return true;
}

export const releaseTurn = (attemptId: string) => void activeTurns.delete(attemptId);

/** Check the `assistant` field of the start request. Anything malformed is a 400. */
export function parseAssistantRequest(body: unknown): AssistantRequest {
  // Nothing sent: the candidate didn't ask for an assistant.
  if (body === undefined || body === null) return { enabled: false, context: "full-repo" };
  if (typeof body !== "object") throw new HttpError(400, "assistant must be an object");
  const { enabled, context, tier, messageBudget } = body as Record<string, unknown>;
  if (typeof enabled !== "boolean") throw new HttpError(400, "assistant.enabled must be true or false");
  // The context mode is optional and defaults to the whole repository.
  if (context !== undefined && context !== "full-repo" && context !== "current-file") {
    throw new HttpError(400, 'assistant.context must be "full-repo" or "current-file"');
  }
  // The budget is optional: a whole number from 1 to the maximum, or null for no limit.
  if (messageBudget !== undefined && messageBudget !== null) {
    if (typeof messageBudget !== "number" || !Number.isInteger(messageBudget) || messageBudget < 1 || messageBudget > ASSISTANT_LIMITS.maxMessageBudget) {
      throw new HttpError(400, `assistant.messageBudget must be a whole number from 1 to ${ASSISTANT_LIMITS.maxMessageBudget}, or null for no limit`);
    }
  }
  return {
    enabled,
    context: context ?? "full-repo",
    tier: parseTier(tier, "assistant.tier"),
    messageBudget: messageBudget as number | null | undefined,
  };
}

/**
 * The settings recorded on a new attempt. With the assistant on, everything is copied
 * from the configuration NOW, so later edits to .env don't change this attempt. When
 * no provider is usable (no key), the attempt starts with the assistant off and says why.
 */
export function resolveAssistantSettings(service: AssistantService, req: AssistantRequest): AssistantSettings {
  if (!req.enabled) return { enabled: false };
  const provider = service.provider();
  const status = provider.status();
  if (!status.usable) return { enabled: false, offReason: status.reason ?? "the assistant is not available" };
  const cfg = service.config();
  const tier = req.tier ?? cfg.tier;
  // Ask the provider for each tier's model name (the fake has its own names).
  const models = { strong: provider.model("strong").modelId, weak: provider.model("weak").modelId };
  return {
    enabled: true,
    context: req.context,
    // undefined: the configured budget. null: no limit. A number: the candidate's choice.
    messageBudget: req.messageBudget === undefined ? cfg.messageBudget : req.messageBudget,
    tokenCap: cfg.tokenCap,
    tier,
    provider: provider.id,
    modelId: models[tier],
    models,
    contextWindow: cfg.contextWindow,
  };
}

/** Usage so far; zero for an attempt that has none recorded yet. */
export const usageOf = (rec: AttemptRecord): AssistantUsage =>
  rec.assistantUsage ?? { messagesUsed: 0, inputTokens: 0, outputTokens: 0 };

/** Input plus output tokens: the number compared with the token cap. */
export const tokensUsed = (rec: AttemptRecord) => {
  const u = usageOf(rec);
  return u.inputTokens + u.outputTokens;
};

/** Messages still available: never below zero, and null when the attempt has no limit. */
export function messagesLeft(rec: AttemptRecord): number | null {
  const s = rec.assistant;
  if (!s?.enabled) return 0;
  if (s.messageBudget === null) return null;
  return Math.max(0, s.messageBudget - usageOf(rec).messagesUsed);
}

/** True when the budget is used up (never, with no limit). */
export const budgetUsedUp = (rec: AttemptRecord) => messagesLeft(rec) === 0;

/**
 * The model for a tier in this attempt: the one recorded at the start. Older attempts
 * recorded only their starting model, so they can only use that tier.
 */
export function modelFor(s: Extract<AssistantSettings, { enabled: true }>, tier: Tier): string | undefined {
  return s.models?.[tier] ?? (tier === s.tier ? s.modelId : undefined);
}

/** What the browser sees about the assistant. Built field by field; no credential exists here. */
export type AssistantView =
  | { enabled: false; offReason: string | null }
  | {
      enabled: true;
      context: AssistantContext;
      tier: Tier;
      provider: ProviderId;
      modelId: string;
      /** Both tiers' models, for the model menu; a tier missing here can't be chosen. */
      models: Partial<Record<Tier, string>>;
      /** The model's context window in tokens, or null if this attempt did not record it. */
      contextWindow: number | null;
      messageBudget: number | null;
      messagesLeft: number | null;
      tokenCap: number;
      tokensUsed: number;
      capReached: boolean;
      turnInProgress: boolean;
    };

export function assistantView(rec: AttemptRecord): AssistantView {
  const s = rec.assistant;
  // Older attempts (no settings at all) and attempts started with it off look the same.
  if (!s || !s.enabled) return { enabled: false, offReason: s?.offReason ?? null };
  const used = tokensUsed(rec);
  return {
    enabled: true,
    context: s.context,
    tier: s.tier,
    provider: s.provider,
    modelId: s.modelId,
    models: s.models ?? { [s.tier]: s.modelId },
    contextWindow: s.contextWindow ?? null,
    messageBudget: s.messageBudget,
    messagesLeft: messagesLeft(rec),
    tokenCap: s.tokenCap,
    tokensUsed: used,
    capReached: used >= s.tokenCap,
    turnInProgress: turnInProgress(rec.id),
  };
}
