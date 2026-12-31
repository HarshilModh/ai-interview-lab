import { changedManifest, logEvent, requireAttempt, type Deps } from "./attempts.js";
import { clock } from "./clock.js";
import { HttpError } from "./errors.js";
import type { MachineUse } from "./sandbox/E2BSandbox.js";
import { stopSandbox, takeLastFiles } from "./sandbox/sync.js";
import type { AttemptRecord } from "./store/Store.js";
import { sandboxAnswered } from "./workingCopy.js";

// ======================================================================
// A ROUND THAT HAS USED ITS SANDBOX TIME
// ======================================================================
//
// Its files are brought here, a version of each goes into the log, and its sandbox is removed. The
// terminal and new test runs are refused from then on. Files can still be read and saved, in the
// server's copy, and the round is finished as usual: the final run has a sandbox of its own.

export const SANDBOX_TIME_UP = "This round has used all of its sandbox time, so the terminal and test runs have stopped. You can still edit files, and finish the round for your report.";

const usedSeconds = ({ cloudUsage }: AttemptRecord) => (cloudUsage?.round?.seconds ?? 0) + (cloudUsage?.runs?.seconds ?? 0);

export const isSandboxTimeUp = ({ limits }: Pick<Deps, "limits">, rec: AttemptRecord): boolean =>
  rec.sandboxTimeUp !== undefined || (!!limits && !rec.noLimits && usedSeconds(rec) >= limits.settings.roundHours * 3600);

/** Refuse what needs the round's sandbox once its time is used up. */
export function requireSandboxTime(deps: Pick<Deps, "limits">, rec: AttemptRecord): void {
  if (isSandboxTimeUp(deps, rec)) throw new HttpError(409, SANDBOX_TIME_UP, { sandboxTimeUp: true });
}

/** A sandbox ran: count it, and end the round's sandbox time when that was the last of it. */
export async function countSandboxUse(deps: Deps, { attemptId, kind, ...ran }: MachineUse): Promise<void> {
  await deps.store.addCloudUse(attemptId, kind, ran);
  const rec = await deps.store.get(attemptId);
  if (rec?.status === "active" && isSandboxTimeUp(deps, rec)) await endSandboxTime(deps, attemptId);
}

const underway = new Map<string, Promise<void>>();

/** Safe to call any number of times. Never fails: what could not be done is tried again with the next call. */
export function endSandboxTime(deps: Deps, id: string): Promise<void> {
  let ending = underway.get(id);
  if (!ending && !deps.work?.stopping) {
    ending = end(deps, id)
      .catch((e) => console.error(`[limits] could not end the sandbox time of ${id}:`, e instanceof Error ? e.message : e))
      .finally(() => underway.delete(id));
    underway.set(id, ending);
    deps.work?.track(ending);
  }
  return ending ?? Promise.resolve();
}

async function end(deps: Deps, id: string): Promise<void> {
  const { sandbox, store } = deps;
  await deps.closeTerminals?.(id, SANDBOX_TIME_UP);
  const { rec } = await requireAttempt(deps, id); // makes the folders again when they are missing
  if (rec.status !== "active") return;
  // A terminal that was being opened at that moment may have started another sandbox.
  if (rec.sandboxTimeUp) return stopSandbox(sandbox, id);
  await takeLastFiles(sandbox, id, (reason) => logEvent(store, id, "files-left", { reason }), async (there) => {
    await sandboxAnswered(store, id, there);
    if ((await store.get(id))?.status !== "active") return; // finished meanwhile
    // What was changed in the terminal is in the log from here on, so that it is not lost with this disk.
    await logEvent(store, id, "sandbox-time-up", { changedFiles: await changedManifest(store, id) });
    await store.update(id, { sandboxTimeUp: new Date(clock.now()).toISOString() });
  });
}
