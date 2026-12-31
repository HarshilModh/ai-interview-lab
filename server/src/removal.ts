import fs from "node:fs";
import { forgetOwner, NO_ROUND } from "./accounts/gate.js";
import { turnInProgress } from "./assistant/attemptSettings.js";
import { dropTurn } from "./assistant/turn.js";
import type { Deps } from "./attempts.js";
import { loadChallenge } from "./challenges.js";
import { HttpError } from "./errors.js";
import { busy, disarmDeadline, timeUpFinishing } from "./finish.js";
import { dropNarrative, isWriting } from "./narrative/service.js";
import { cancelRun } from "./runner.js";
import { stopSandbox } from "./sandbox/sync.js";
import type { AttemptRecord } from "./store/Store.js";

// ======================================================================
// DELETING, IN HOSTED MODE
// ======================================================================
//
// A round is shut first, so that nothing more is stored of it. Then whatever still runs for it is
// ended, its sandbox is removed, and its row in the database goes, which takes all that belongs to it.
// The working copy on this disk is last. An account is the same for all its rounds, and then the
// row of the person, with the keys and the sign-ins.
//
// A sandbox service that does not answer holds nothing up: E2BSandbox tries again by itself.

const DELETED = "This round was deleted, so its terminal is closed.";
/** The longest one step is waited for. Tests make it shorter. */
export const patience = { stepMs: 10_000 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const inTime = (work: Promise<unknown> | undefined) => Promise.race([Promise.resolve(work).catch(() => {}), sleep(patience.stepMs)]);

/** End everything that runs for a round that is shut. */
async function halt(deps: Deps, id: string): Promise<void> {
  disarmDeadline(id);
  // More than once: a reply that was only just asked for cannot be stopped before it begins.
  for (const end = Date.now() + patience.stepMs; Date.now() < end; await sleep(20)) {
    cancelRun(id);
    dropTurn(id);
    dropNarrative(id);
    if (!busy(id) && !timeUpFinishing(id) && !turnInProgress(id) && !isWriting(id)) break;
  }
}

async function haltWithSandbox(deps: Deps, id: string): Promise<void> {
  await inTime(deps.closeTerminals?.(id, DELETED));
  await halt(deps, id);
  await inTime(stopSandbox(deps.sandbox, id));
}

/** What the server itself keeps of a round. */
function clear(deps: Deps, id: string): void {
  forgetOwner(deps.store, id);
  fs.rmSync(deps.store.attemptDir(id), { recursive: true, force: true });
}

/** Its sandbox was removed when it ended. */
const needsSandbox = (rec: AttemptRecord) => rec.status !== "ended";

/** Delete a round that has ended. One whose challenge is no longer installed can only be deleted, so it need not have. */
export async function deleteRound(deps: Deps, id: string): Promise<void> {
  const rec = await deps.store.get(id);
  if (!rec) throw new HttpError(404, NO_ROUND);
  if (needsSandbox(rec) && loadChallenge(rec.challengeId)) throw new HttpError(409, "This round is still open. End it first, then delete it.");
  const goesOn = deps.store.shut(id);
  try {
    await (needsSandbox(rec) ? haltWithSandbox : halt)(deps, id);
    await deps.store.erase(id);
  } catch (e) {
    goesOn();
    throw e;
  }
  clear(deps, id);
}

/** Delete an account, whatever it is doing at the moment. */
export async function deleteAccount(deps: Deps, person: string): Promise<void> {
  const { store } = deps;
  const shut = new Map<string, () => void>();
  try {
    const all = await deps.accounts!.remove(person, async () => {
      const rounds: AttemptRecord[] = [];
      for (let page; !page || page.length > 0; rounds.push(...page)) page = await store.listFor(person, rounds.at(-1)?.id);
      for (const { id } of rounds) shut.set(id, store.shut(id));
      await Promise.all(rounds.map(async (rec) => {
        if (!needsSandbox(rec)) return halt(deps, rec.id);
        await haltWithSandbox(deps, rec.id);
        await store.erase(rec.id);
      }));
    });
    // Those that began while the account was being deleted. Whoever is starting one finds it shut.
    await Promise.all(all.filter((id) => !shut.has(id)).map((id) => {
      shut.set(id, store.shut(id));
      return haltWithSandbox(deps, id);
    }));
  } catch (e) {
    for (const goesOn of shut.values()) goesOn();
    throw e;
  }
  for (const id of shut.keys()) clear(deps, id);
}
