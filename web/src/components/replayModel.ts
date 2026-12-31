import type { ReplayRun, ReplayStep, Timeline } from "../api";
import type { Shown } from "./chatModel";

/**
 * THE REPLAY'S DATA, WITHOUT ANY SCREEN CODE: the URL of a replay, which step a requested
 * event number means, and what the chat, tests and terminal hold at a step. All plain
 * functions over the server's timeline, so they are tested without a browser.
 */

export interface Route {
  attemptId: string | null;
  /** Set on the replay screen; `at` is null when the URL names no step. */
  replay: { at: number | null } | null;
  /** "My rounds" of hosted mode. */
  rounds?: true;
}

/** `#/attempt/<id>`, `#/attempt/<id>/replay[/<seq>]` or `#/rounds`. Anything else is the picker. */
export function parseRoute(hash: string): Route {
  const m = /^#\/attempt\/([a-z0-9]+)(\/replay(?:\/(\d{1,9}))?)?$/.exec(hash);
  if (hash === ROUNDS_HASH) return { attemptId: null, replay: null, rounds: true };
  if (!m) return { attemptId: null, replay: null };
  return { attemptId: m[1], replay: m[2] ? { at: m[3] === undefined ? null : Number(m[3]) } : null };
}

export const ROUNDS_HASH = "#/rounds";
export const reportHash = (attemptId: string) => `#/attempt/${attemptId}`;
export const replayHash = (attemptId: string, seq?: number) => `#/attempt/${attemptId}/replay${seq === undefined ? "" : `/${seq}`}`;

/**
 * The step to show for a requested event number: that step, or else the nearest earlier
 * one (the first when there is none earlier). `missed` says the number was not in the log.
 * No number: the first step.
 */
export function resolveStep(steps: Pick<ReplayStep, "seq">[], seq: number | null): { index: number; missed: boolean } {
  if (seq === null) return { index: 0, missed: false };
  let index = -1;
  for (let i = 0; i < steps.length && steps[i].seq <= seq; i++) index = i;
  return { index: Math.max(0, index), missed: index === -1 || steps[index].seq !== seq };
}

export interface ReplayTurn {
  turn: Shown;
  /** The reply had not arrived at this step. */
  awaiting: boolean;
}

/** The prompts, steers and replies up to and including step `index`. */
export function chatAt(steps: ReplayStep[], index: number): ReplayTurn[] {
  const turns: ReplayTurn[] = [];
  const bySeq = new Map<number, ReplayTurn>();
  for (const step of steps.slice(0, index + 1)) {
    if (step.kind === "prompt") {
      const entry: ReplayTurn = {
        awaiting: true,
        turn: {
          key: `p${step.seq}`, text: step.data.text, openFile: step.data.openFile, steers: [], reply: "", tools: [],
          live: false, endReason: null, note: null, error: null,
        },
      };
      bySeq.set(step.seq, entry);
      turns.push(entry);
    } else if (step.kind === "steer") {
      const entry = bySeq.get(step.data.promptSeq ?? -1);
      entry?.turn.steers.push({
        id: `s${step.seq}`, text: step.data.text, state: step.data.delivered ? "delivered" : "missed", atChar: step.data.atChar, reason: null,
      });
    } else if (step.kind === "reply") {
      const entry = bySeq.get(step.data.promptSeq ?? -1);
      if (!entry) continue;
      entry.awaiting = false;
      entry.turn = {
        ...entry.turn,
        reply: step.data.text,
        endReason: step.data.endReason,
        note: step.data.note,
        error: step.data.error ? { message: step.data.error, kind: "error" } : null,
      };
    }
  }
  return turns;
}

/** The most recent test run at or before step `index`, or null. */
export function latestRunAt(steps: ReplayStep[], index: number): { seq: number; minute: number; run: ReplayRun } | null {
  for (let i = Math.min(index, steps.length - 1); i >= 0; i--) {
    const s = steps[i];
    if (s.kind === "run") return { seq: s.seq, minute: s.minute, run: s.data };
  }
  return null;
}

/** The terminal commands run up to and including step `index`, oldest first. */
export function terminalAt(steps: ReplayStep[], index: number): { seq: number; command: string; exitStatus: number | null }[] {
  return steps.slice(0, index + 1).flatMap((s) => (s.kind === "terminal" ? [{ seq: s.seq, ...s.data }] : []));
}

/** The file a step is about, so the replay can show it: a save, a paste, an opened file or an unlocked stage's text. */
export function fileOfStep(step: ReplayStep | undefined): string | null {
  if (step?.kind === "stage") return step.data.files.find((f) => f.endsWith(".md")) ?? step.data.files[0] ?? null;
  return step && (step.kind === "save" || step.kind === "paste" || step.kind === "open") ? step.data.path : null;
}

/** What an explanation is about, from the id it was saved under: a ticket's own id, or S2 for stage 2. */
export const answerLabel = (key: string) => key.replace(/^S(\d+)$/, "Stage $1");

/** The rows of the scrubber. Each kind of event sits in one, so kinds are told apart by place, not only colour. */
export const LANES = [
  { key: "session", label: "Round", kinds: ["start", "stage", "finish", "abandon", "explain", "report", "end", "migrated", "other"] },
  { key: "editor", label: "Editor", kinds: ["save", "open", "paste"] },
  { key: "tests", label: "Tests", kinds: ["run"] },
  { key: "assistant", label: "Assistant", kinds: ["prompt", "steer", "reply", "flaw"] },
  { key: "terminal", label: "Terminal", kinds: ["terminal"] },
] as const;

/** The lanes this attempt has anything in. */
export const lanesFor = (timeline: Pick<Timeline, "steps">) =>
  LANES.filter((l) => timeline.steps.some((s) => (l.kinds as readonly string[]).includes(s.kind)));

/** A marker's extra class: a test run by how it went. */
export function markerTone(step: ReplayStep, staged = false): "pass" | "fail" | "" {
  if (step.kind !== "run") return "";
  const r = step.data;
  // Locked stages have no tests yet, so a staged run is good when everything it ran passed.
  const all = staged ? Boolean(r.passed) && !r.tests.some((t) => t.status === "failed") : r.passed === r.total;
  return r.status === "scored" && all && r.regressions.length === 0 ? "pass" : "fail";
}
