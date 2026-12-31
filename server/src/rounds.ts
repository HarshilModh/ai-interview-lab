import { type Challenge, loadChallenge } from "./challenges.js";
import { PAGE, type AttemptRecord, type Store } from "./store/Store.js";

/** "My rounds" in hosted mode: one account's rounds, newest first. */

/** One round in the list. Field by field, so nothing hidden from the candidate gets in with the record. */
export interface RoundEntry {
  id: string;
  title: string;
  stackName: string | null;
  template: string | null;
  startedAt: string;
  state: "open" | "explaining" | "finished" | "abandoned";
  /** Finished rounds only; null also when nothing was scored. */
  score: { passed: number; total: number; unit: "bugs" | "stages" } | null;
  /** False when the challenge is no longer installed: the round is listed but cannot be opened. */
  opens: boolean;
}

function entryOf(rec: AttemptRecord, challenge: Challenge | null): RoundEntry {
  const state = rec.status === "active" ? "open" : rec.status === "finishing" ? "explaining" : (rec.outcome ?? "finished");
  const { passed, total } = rec.lastScore ?? {};
  return {
    id: rec.id,
    title: rec.playedAs?.title ?? challenge?.title ?? rec.challengeId,
    stackName: rec.playedAs?.stackName ?? challenge?.stackName ?? null,
    template: rec.template?.name ?? null,
    startedAt: rec.createdAt,
    state,
    score: state === "finished" && passed !== undefined && total !== undefined ? { passed, total, unit: rec.stages ? "stages" : "bugs" } : null,
    opens: challenge !== null,
  };
}

/** `before`: the id of the last round shown. `more`: whether it is worth asking for older ones. */
export async function roundsOf(store: Store, owner: string, before?: string): Promise<{ rounds: RoundEntry[]; more: boolean }> {
  const records = await store.listFor(owner, before);
  const challenges = new Map(records.map((r) => [r.challengeId, null as Challenge | null]));
  for (const id of challenges.keys()) challenges.set(id, loadChallenge(id));
  return { rounds: records.map((r) => entryOf(r, challenges.get(r.challengeId)!)), more: records.length === PAGE };
}
