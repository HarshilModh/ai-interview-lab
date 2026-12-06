import { ASSISTANT_LIMITS, type AssistantConfig, type Tier } from "../config.js";
import { HttpError } from "../errors.js";
import type { AssistantContext, AssistantSettings, AssistantStyle, AssistantUsage, AttemptRecord } from "../store/Store.js";
import type { Template } from "../templates.js";
import { noProviderReason, type AssistantService, type ProviderId } from "./AIProvider.js";

/**
 * THE ASSISTANT'S SETTINGS FOR ONE ATTEMPT.
 *
 * When an attempt starts, the candidate chooses "assistant on or off", a context mode,
 * a provider, a model tier and a message budget. This file turns that choice plus the configuration of that moment into the
 * settings stored on the attempt record, and turns the record back into what the
 * browser may see (messages left, tokens used; never a key).
 *
 *   POST /api/attempts { assistant: { enabled, context, provider?, tier?, messageBudget? } }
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
  /** The provider to use ("gemini" or "claude"); the default provider when not given. */
  provider?: ProviderId;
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
  const { enabled, context, provider, tier, messageBudget } = body as Record<string, unknown>;
  if (typeof enabled !== "boolean") throw new HttpError(400, "assistant.enabled must be true or false");
  // The context mode is optional and defaults to the whole repository.
  if (context !== undefined && context !== "full-repo" && context !== "current-file") {
    throw new HttpError(400, 'assistant.context must be "full-repo" or "current-file"');
  }
  // The provider is optional. Whether it exists and is usable is checked when the settings
  // are resolved, because that needs the registry; here we only check it is a name.
  if (provider !== undefined && (typeof provider !== "string" || provider === "")) {
    throw new HttpError(400, "assistant.provider must be the name of a provider");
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
    ...(provider !== undefined ? { provider: provider as ProviderId } : {}),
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
  // The provider: the one the candidate chose, which must exist and be usable (a 400 if not,
  // and no attempt is created), or the default one. With none usable the assistant starts off.
  let provider;
  if (req.provider !== undefined) {
    provider = service.provider(req.provider);
    if (!provider) throw new HttpError(400, `assistant.provider "${req.provider}" is not a provider this server has`);
    const status = provider.status();
    if (!status.usable) throw new HttpError(400, status.reason ?? `the provider "${req.provider}" is not available`);
  } else {
    provider = service.defaultProvider();
    if (!provider) return { enabled: false, offReason: noProviderReason(service) };
  }
  const cfg = service.config();
  const tier = req.tier ?? cfg.tier;
  // Ask the provider for each tier's model name (the fake has its own names).
  const models = { strong: provider.model("strong").modelId, weak: provider.model("weak").modelId };
  // Every usable provider (the starting one included) is recorded with its models and
  // window, so each prompt can name any of them without .env edits changing what answers.
  const providers: NonNullable<Extract<AssistantSettings, { enabled: true }>["providers"]> = {};
  for (const p of service.providers()) {
    if (!p.status().usable) continue;
    providers[p.id] = {
      models: { strong: p.model("strong").modelId, weak: p.model("weak").modelId },
      contextWindow: contextWindowFor(cfg, p.id),
    };
  }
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
    contextWindow: contextWindowFor(cfg, provider.id),
    providers,
  };
}

/**
 * The settings for an attempt started with a round template.
 *
 *   locked template:   its on/off, context, budget and tier apply. The request may name the
 *                      provider; any other field it sends must equal the template's value,
 *                      or it is a 400. With an assistant and no usable provider: 409, because
 *                      starting without one would silently change the round.
 *   unlocked template: its values are defaults; the request's own choices win.
 *
 * Then the template's style, the tier lock and (only for a rate above 0) the hidden fallible
 * settings are added. Nothing is created here, so a refusal leaves nothing behind.
 */
export function resolveTemplateSettings(service: AssistantService, t: Template, body: unknown): AssistantSettings {
  const a = t.assistant;
  if (body !== undefined && body !== null && typeof body !== "object") throw new HttpError(400, "assistant must be an object");
  const raw = (body ?? {}) as Record<string, unknown>;
  let req: AssistantRequest;
  if (a.locked) {
    // Check the shape first (a 400 for a malformed field), then that nothing differs.
    if (body !== undefined && body !== null) parseAssistantRequest({ enabled: a.enabled, ...raw });
    const fixed: Record<string, unknown> = { enabled: a.enabled, context: a.context, tier: a.modelTier, messageBudget: a.messageBudget };
    for (const [field, value] of Object.entries(fixed)) {
      if (raw[field] !== undefined && value !== undefined && raw[field] !== value) {
        throw new HttpError(400, `the template "${t.name}" fixes assistant.${field}; it cannot be changed`);
      }
    }
    if (!a.enabled) return { enabled: false };
    req = {
      enabled: true,
      context: a.context ?? "full-repo",
      tier: a.modelTier,
      messageBudget: a.messageBudget,
      ...(typeof raw.provider === "string" && raw.provider ? { provider: raw.provider as ProviderId } : {}),
    };
    if (req.provider === undefined && !service.defaultProvider()) {
      throw new HttpError(409, `this round needs an assistant, and none is available: ${noProviderReason(service)}`);
    }
  } else {
    // Unlocked: the template's values fill what the request leaves out.
    const merged = {
      enabled: a.enabled,
      ...(a.context !== undefined ? { context: a.context } : {}),
      ...(a.modelTier !== undefined ? { tier: a.modelTier } : {}),
      ...(a.messageBudget !== undefined ? { messageBudget: a.messageBudget } : {}),
      ...raw,
    };
    req = parseAssistantRequest(merged);
  }
  const settings = resolveAssistantSettings(service, req);
  if (!settings.enabled) return settings;
  const style: AssistantStyle = a.style;
  return {
    ...settings,
    style,
    tierLocked: a.locked,
    ...(a.fallibleRate > 0 ? { fallible: { rate: a.fallibleRate, maxPlanted: a.maxPlantedFlaws ?? 1 } } : {}),
  };
}

/** The settings as the session log may hold them: without the hidden fallible settings. */
export function loggableSettings(s: AssistantSettings): AssistantSettings {
  if (!s.enabled || !s.fallible) return s;
  const { fallible: _hidden, ...rest } = s;
  return rest;
}

/** True when this attempt's assistant may plant flaws. The only thing the browser learns. */
export const mayBeWrong = (rec: AttemptRecord) => !!(rec.assistant?.enabled && rec.assistant.fallible && rec.assistant.fallible.rate > 0);

/**
 * The context window of the provider's models, copied from its configuration block.
 * The scripted fake (id "fake") has no block of its own and borrows Gemini's.
 */
export function contextWindowFor(cfg: AssistantConfig, id: ProviderId): number {
  return (id === "claude" ? cfg.providers.claude : cfg.providers.gemini).contextWindow;
}

/**
 * The provider an attempt uses. Records written before providers could be chosen may have
 * no provider field; they were all started with Gemini.
 */
export const providerOf = (s: Extract<AssistantSettings, { enabled: true }>): ProviderId => s.provider ?? "gemini";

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

type EnabledSettings = Extract<AssistantSettings, { enabled: true }>;

/** Per provider: the models and context window an attempt recorded for it. */
export type RecordedProviders = Partial<
  Record<ProviderId, { models: Partial<Record<Tier, string>>; contextWindow: number | null }>
>;

/**
 * The models and context window recorded for one provider, or undefined when the attempt
 * did not record it. Older attempts have no `providers` list: they recorded only their
 * starting provider, in the fields at the top of the settings (and maybe only one tier).
 */
export function recordedProvider(
  s: EnabledSettings,
  id: ProviderId,
): { models: Partial<Record<Tier, string>>; contextWindow: number | null } | undefined {
  const found = s.providers?.[id];
  if (found) return found;
  if (id !== providerOf(s)) return undefined;
  return { models: s.models ?? { [s.tier]: s.modelId }, contextWindow: s.contextWindow ?? null };
}

/** The model for a tier of a provider in this attempt: the one recorded at the start. */
export function modelFor(s: EnabledSettings, tier: Tier, id: ProviderId = providerOf(s)): string | undefined {
  return recordedProvider(s, id)?.models[tier];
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
      /**
       * Every provider a prompt can name, with its models and context window. Has one
       * entry for an attempt that can only use its starting provider.
       */
      providers: RecordedProviders;
      messageBudget: number | null;
      messagesLeft: number | null;
      tokenCap: number;
      tokensUsed: number;
      capReached: boolean;
      turnInProgress: boolean;
      /** guide or proposes (from the round template). */
      style: AssistantStyle;
      /** The template fixes the tier: the menu is hidden and other tiers are refused. */
      tierLocked: boolean;
      /** The assistant may give a plausible but wrong answer. Never how often. */
      mayBeWrong: boolean;
    };

function recordedProviders(s: EnabledSettings): RecordedProviders {
  const ids = new Set<ProviderId>([providerOf(s), ...(Object.keys(s.providers ?? {}) as ProviderId[])]);
  const out: RecordedProviders = {};
  for (const id of ids) {
    const r = recordedProvider(s, id);
    if (r) out[id] = r;
  }
  return out;
}

export function assistantView(rec: AttemptRecord): AssistantView {
  const s = rec.assistant;
  // Older attempts (no settings at all) and attempts started with it off look the same.
  if (!s || !s.enabled) return { enabled: false, offReason: s?.offReason ?? null };
  const used = tokensUsed(rec);
  return {
    enabled: true,
    context: s.context,
    tier: s.tier,
    provider: providerOf(s),
    modelId: s.modelId,
    models: s.models ?? { [s.tier]: s.modelId },
    contextWindow: s.contextWindow ?? null,
    providers: recordedProviders(s),
    messageBudget: s.messageBudget,
    messagesLeft: messagesLeft(rec),
    tokenCap: s.tokenCap,
    tokensUsed: used,
    capReached: used >= s.tokenCap,
    turnInProgress: turnInProgress(rec.id),
    style: s.style ?? "guide",
    tierLocked: s.tierLocked === true,
    mayBeWrong: mayBeWrong(rec),
  };
}
