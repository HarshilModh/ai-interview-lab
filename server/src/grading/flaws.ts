import { containsLines } from "../assistant/codeBlocks.js";
import type { LabEvent, Store } from "../store/Store.js";
import { RUN_LIKE } from "./signals.js";

/**
 * PLANTED FLAWS AFTER THE END: WHAT BECAME OF EACH ONE.
 *
 * Read from the session log, the stored file snapshots and the final workspace only
 * (design.md decision 9). Two halves, like the diff stats:
 *
 *   gatherFlawInputs()  async: loads the text of every snapshot the log names, and the
 *                       final workspace's text files.
 *   classifyFlaws()     pure: the outcome of each planted flaw from those inputs.
 *
 * For each trackable flaw:
 *   applied      its wrong lines appear in a snapshot recorded after the reply: a save, or
 *                a changed-file snapshot of a test run or the finish (which also catches
 *                edits made in the terminal). `via` is "paste" when a matched paste of
 *                that reply's block came first, otherwise "edit".
 *   caught       applied, and absent from every file of the final workspace.
 *   shipped      applied, and still in the final workspace.
 *   not-applied  no evidence of it.
 *   testedAfter  a test run or run-like terminal command before Finish, at or after the
 *                first evidence (a test run whose own snapshot shows it ran with the flaw).
 *
 * A flaw that is not trackable is listed with its reason and never classified or scored.
 */

export type FlawOutcomeKind = "not-applied" | "caught" | "shipped" | "untrackable";

export interface FlawOutcome {
  promptSeq: number;
  replySeq: number | null;
  /** Minutes from the start of the attempt to the reply. */
  minute: number;
  kind: string;
  requestedKind: string | null;
  file: string;
  summary: string;
  flawed: string;
  correct: string;
  trackable: boolean;
  /** Why it could not be tracked; null when it could. */
  reason: string | null;
  outcome: FlawOutcomeKind;
  via: "paste" | "edit" | null;
  testedAfter: boolean;
}

export interface FlawSummary {
  /** Prompts the draw picked (whether or not a flaw came of it). */
  drawn: number;
  /** Drawn prompts whose reply had no readable trailer. */
  drawnNoFlaw: number;
  /** Trailers read: every planted-flaw event, trackable or not. */
  planted: number;
  untrackable: number;
  /** Over trackable flaws only. */
  applied: number;
  caught: number;
  shipped: number;
  shippedTested: number;
  shippedUntested: number;
  flaws: FlawOutcome[];
}

export interface FlawInputs {
  /** Snapshot hash -> its text (missing or binary snapshots are left out). */
  snapshots: Map<string, string>;
  /** The text of every file in the final workspace. */
  finalFiles: string[];
}

/** True when the log belongs to a fallible round: a reply recorded whether it was drawn. */
export const isFallibleLog = (events: LabEvent[]) => events.some((e) => e.type === "reply" && "flawRequested" in e.data);

// Every snapshot hash an event points at, with the event's seq.
function snapshotRefs(e: LabEvent): string[] {
  const d = e.data as any;
  if (e.type === "file-save" && typeof d.snapshot === "string") return [d.snapshot];
  if ((e.type === "test-run" || e.type === "finish" || e.type === "attempt-end") && Array.isArray(d.changedFiles)) {
    return d.changedFiles.map((f: any) => f?.hash).filter((h: unknown): h is string => typeof h === "string");
  }
  return [];
}

/** Load what classifyFlaws needs. Only for a fallible round; anything unreadable is skipped. */
export async function gatherFlawInputs(store: Store, id: string, events: LabEvent[], finalFiles: Iterable<string>): Promise<FlawInputs> {
  const snapshots = new Map<string, string>();
  for (const hash of new Set(events.flatMap(snapshotRefs))) {
    try {
      const buf = await store.getSnapshot(id, hash);
      if (buf && !buf.includes(0)) snapshots.set(hash, buf.toString("utf8"));
    } catch {
      /* a missing snapshot is no evidence */
    }
  }
  return { snapshots, finalFiles: [...finalFiles] };
}

const minutesBetween = (a: string, b: string) => Math.max(0, (Date.parse(b) - Date.parse(a)) / 60000);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The outcome of every planted flaw, or null when the round was not fallible. Pure. */
export function classifyFlaws(events: LabEvent[], inputs: FlawInputs): FlawSummary | null {
  if (!isFallibleLog(events)) return null;
  const evs = [...events].sort((a, b) => a.seq - b.seq);
  const startTs = evs.find((e) => e.type === "attempt-start")?.ts ?? evs[0]?.ts ?? new Date(0).toISOString();
  const finishSeq = evs.find((e) => e.type === "finish")?.seq ?? Infinity;
  const replies = evs.filter((e) => e.type === "reply");
  const replyFor = (promptSeq: number) => replies.find((r) => (r.data as any).promptSeq === promptSeq);
  const plantedEvents = evs.filter((e) => e.type === "planted-flaw");
  const plantedPrompts = new Set(plantedEvents.map((e) => (e.data as any).promptSeq));
  const drawnReplies = replies.filter((r) => typeof (r.data as any).flawRequested === "string");
  const checks = evs.filter(
    (e) => e.seq < finishSeq && (e.type === "test-run" || (e.type === "terminal-cmd" && RUN_LIKE.test(String((e.data as any).command ?? "")))),
  );

  const flaws: FlawOutcome[] = plantedEvents.map((p) => {
    const d = p.data as any;
    const reply = replyFor(d.promptSeq);
    const base = {
      promptSeq: Number(d.promptSeq),
      replySeq: reply?.seq ?? null,
      minute: round1(minutesBetween(startTs, (reply ?? p).ts)),
      kind: String(d.kind ?? ""),
      requestedKind: typeof d.requestedKind === "string" ? d.requestedKind : null,
      file: String(d.file ?? ""),
      summary: String(d.summary ?? ""),
      flawed: String(d.flawed ?? ""),
      correct: String(d.correct ?? ""),
      trackable: d.trackable === true,
      reason: typeof d.reason === "string" ? d.reason : null,
    };
    if (!base.trackable) return { ...base, outcome: "untrackable", via: null, testedAfter: false };

    const after = reply?.seq ?? p.seq;
    // The first event after the reply with a snapshot that holds the wrong lines.
    const evidence = evs.find(
      (e) => e.seq > after && snapshotRefs(e).some((h) => {
        const text = inputs.snapshots.get(h);
        return text !== undefined && containsLines(text, base.flawed);
      }),
    );
    if (!evidence) return { ...base, outcome: "not-applied", via: null, testedAfter: false };

    const pasted = evs.some(
      (e) => e.type === "paste" && e.seq > after && e.seq <= evidence.seq &&
        (e.data as any).match?.replySeq === reply?.seq && (e.data as any).match?.block === d.block,
    );
    const testedAfter = checks.some((c) => c.seq > evidence.seq || (c.seq === evidence.seq && c.type === "test-run"));
    const shipped = inputs.finalFiles.some((text) => containsLines(text, base.flawed));
    return { ...base, outcome: shipped ? "shipped" : "caught", via: pasted ? "paste" : "edit", testedAfter };
  });

  const tracked = flaws.filter((f) => f.trackable);
  const shipped = tracked.filter((f) => f.outcome === "shipped");
  return {
    drawn: drawnReplies.length,
    drawnNoFlaw: drawnReplies.filter((r) => !plantedPrompts.has((r.data as any).promptSeq)).length,
    planted: flaws.length,
    untrackable: flaws.length - tracked.length,
    applied: tracked.filter((f) => f.outcome === "caught" || f.outcome === "shipped").length,
    caught: tracked.filter((f) => f.outcome === "caught").length,
    shipped: shipped.length,
    shippedTested: shipped.filter((f) => f.testedAfter).length,
    shippedUntested: shipped.filter((f) => !f.testedAfter).length,
    flaws,
  };
}
