import type { TemplateInfo } from "../api";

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
  out.push(a.style === "proposes" ? "Proposes changes as short code snippets" : "Gives hints; never writes the fix");
  return out;
}

/** The template a picker starts on: the first available one in the server's order. */
export function defaultTemplate(list: TemplateInfo[]): TemplateInfo | undefined {
  return list.find((t) => t.available);
}

/** Whether a template can start on a challenge of this mode. */
export const fitsChallenge = (t: TemplateInfo, mode: string) => t.mode === "any" || t.mode === mode;

/**
 * The standing note in the chat. The same two sentences as the server's mayBeWrongText()
 * (templates.ts); the attempt view says only which one applies, never how often.
 */
export const mayBeWrongNote = (mayBeWrong: boolean) =>
  mayBeWrong
    ? "In this round the assistant may sometimes give a plausible but wrong answer. It will not say when."
    : "The assistant is not made to give wrong answers in this round, but any AI can be wrong.";
