import type { Attempt, RunResult, TemplateInfo } from "../api";

/**
 * Pure helpers for round templates and the countdown, kept out of the components so
 * they can be tested without a browser.
 */

/** "45:07", or "1:02:03" past an hour. Never negative. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** The last 5 minutes are a warning; zero is time up. */
export const WARN_SECONDS = 5 * 60;
export function countdownState(seconds: number): "normal" | "warn" | "up" {
  if (seconds <= 0) return "up";
  return seconds <= WARN_SECONDS ? "warn" : "normal";
}

/** Seconds left now, from the server's count and the moment it was received. */
export function secondsLeftAt(serverSeconds: number, receivedAt: number, now: number): number {
  return Math.max(0, serverSeconds - Math.floor((now - receivedAt) / 1000));
}

/** What a guiding assistant keeps out of its replies, in the words of the round. */
export const neverWrites = (mode: TemplateInfo["mode"]) => (mode === "staged" ? "never writes the solution" : "never writes the fix");

/**
 * A template's rules in plain words, one short line each: time, what the assistant sees,
 * its message budget, its model and whether it proposes changes. `defaultBudget` is the
 * server's configured budget, for a template that leaves it to the configuration.
 */
export function templateRules(t: TemplateInfo, defaultBudget: number | null = null): string[] {
  const out = [t.timeLimitMin === null ? "No time limit" : `${t.timeLimitMin} minutes, then it finishes by itself`];
  const a = t.assistant;
  if (!a.locked) {
    out.push(a.enabled ? "Assistant on by default; you choose its settings" : "You choose whether to have an assistant, and its settings");
    return out;
  }
  if (!a.enabled) {
    out.push("No assistant");
    return out;
  }
  out.push(a.context === "current-file" ? "Assistant sees only the open file" : "Assistant can read the whole repository");
  const budget = a.messageBudget === "default" ? defaultBudget : a.messageBudget;
  out.push(budget === null ? "No message limit" : `${budget} messages`);
  out.push(a.tier === "weak" ? "Weak model" : "Strong model");
  out.push(a.style === "proposes" ? "Proposes changes as short code snippets" : `Gives hints; ${neverWrites(t.mode)}`);
  return out;
}

/** One rule of a template at a glance: an icon kind, an optional number (set in mono) and a few words. */
export interface TemplateSpec {
  kind: "time" | "context" | "budget" | "tier" | "assistant" | "choose";
  num?: string;
  text: string;
}

/**
 * The same rules as templateRules, cut to a few words each so the round cards can be
 * scanned: time, then what the assistant sees, its budget and its model.
 */
export function templateSpecs(t: TemplateInfo, defaultBudget: number | null = null): TemplateSpec[] {
  const out: TemplateSpec[] = [t.timeLimitMin === null ? { kind: "time", text: "No timer" } : { kind: "time", num: String(t.timeLimitMin), text: "min" }];
  const a = t.assistant;
  if (!a.locked) return [...out, { kind: "choose", text: "You set the assistant" }];
  if (!a.enabled) return [...out, { kind: "assistant", text: "No assistant" }];
  out.push({ kind: "context", text: a.context === "current-file" ? "Open file" : "Whole repo" });
  const budget = a.messageBudget === "default" ? defaultBudget : a.messageBudget;
  out.push(budget === null ? { kind: "budget", text: "No limit" } : { kind: "budget", num: String(budget), text: "messages" });
  out.push({ kind: "tier", text: a.tier === "weak" ? "Weak model" : "Strong model" });
  return out;
}

/** Two letters for a challenge's mark: the first letters of its first two words. */
export function initials(title: string): string {
  const words = title.split(/[^A-Za-z0-9]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

/** Which syntax hue a stack item takes, the way file glyphs do in the tree. */
export function stackKind(item: string): "ts" | "js" | "test" | "data" | "other" {
  if (/typescript/i.test(item)) return "ts";
  if (/jest|vitest|mocha|pytest/i.test(item)) return "test";
  if (/sql|postgres|mongo|redis/i.test(item)) return "data";
  if (/express|node|javascript|fastify|koa/i.test(item)) return "js";
  return "other";
}

/** The template a picker starts on: the first available one in the server's order. */
export function defaultTemplate(list: TemplateInfo[]): TemplateInfo | undefined {
  return list.find((t) => t.available);
}

/** Whether a template can start on a challenge of this mode. */
export const fitsChallenge = (t: TemplateInfo, mode: string) => t.mode === "any" || t.mode === mode;

/** Why a challenge cannot start with the chosen round, and what would fit; null when it can. */
export const misfit = (t: TemplateInfo, mode: string): string | null =>
  fitsChallenge(t, mode) ? null : `This round does not fit. Pick a ${mode === "staged" ? "staged" : "bug-fix"} round or free practice.`;

/** The live score in words: what is counted, and out of how many. */
export function scoreWords(a: Pick<Attempt, "score" | "stages" | "bugCount">): { passed: number | null; total: number; unit: "stages" | ""; spoken: string } {
  const total = a.score?.total ?? a.stages?.total ?? a.bugCount;
  const passed = a.score?.passed ?? null;
  const spoken = passed === null ? "not scored yet" : a.stages ? `${passed} of ${total} stages passed` : `${passed} of ${total} fixed`;
  return { passed, total, unit: a.stages ? "stages" : "", spoken };
}

/** What a finished run changed for the candidate: a stage that unlocked, or the last one passed. Null when nothing did. */
export function stageNews(result: Pick<RunResult, "score" | "unlocked">, before: Pick<Attempt, "stages" | "score">): { stage: number | null; text: string } | null {
  if (!before.stages) return null;
  const { unlocked, score } = result;
  if (unlocked) {
    return { stage: unlocked.number, text: `Stage ${unlocked.number - 1} passed. Stage ${unlocked.number} is unlocked: ${unlocked.title}. Its tests are in the file tree.` };
  }
  const all = before.stages.total;
  const finishedNow = score?.passed === all && before.score?.passed !== all;
  return finishedNow ? { stage: null, text: `All ${all} stages passed. Finish when you are ready for your report.` } : null;
}

/**
 * The standing note in the chat. The same two sentences as the server's mayBeWrongText()
 * (templates.ts); the attempt view says only which one applies, never how often.
 */
export const mayBeWrongNote = (mayBeWrong: boolean) =>
  mayBeWrong
    ? "In this round the assistant may sometimes give a plausible but wrong answer. It will not say when."
    : "The assistant is not made to give wrong answers in this round, but any AI can be wrong.";
