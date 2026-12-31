import fs from "node:fs";
import path from "node:path";
import { baselineDir, logEvent, stagesOf, workspaceDir, type Deps } from "./attempts.js";
import { buildStartingRepo, type Challenge } from "./challenges.js";
import { clock } from "./clock.js";
import { HttpError } from "./errors.js";
import { finalRunMissing } from "./grading/outcome.js";
import { listFiles } from "./protected.js";
import { sourcesAt } from "./replay/files.js";
import type { SandboxSpec } from "./sandbox/Sandbox.js";
import { ensureSandbox, pullFiles, pullLastFiles } from "./sandbox/sync.js";
import { addStageFiles } from "./stages.js";
import { unpackInto } from "./startingFiles.js";
import { RoundGone, type AttemptRecord, type LabEvent, type Store } from "./store/Store.js";
import { lookInWorkspace, placeInWorkspace, removeFromWorkspace } from "./workspace.js";

// ======================================================================
// THE FOLDERS OF A ROUND
// ======================================================================
//
// Everything works on two folders on the server's disk: baseline/ (the starting files) and
// workspace/. In hosted mode the disk may be lost, and then both are made again:
//
//   baseline/    from the archive in the store. Not from the challenge, which may have changed.
//   workspace/   from the same archive and the latest saved versions in the log. For a round
//                that goes on, its sandbox's files are brought in after that.
//
// Until the sandbox was asked, the workspace may lack what was changed in the terminal, and
// a file beside it says so. Local rounds have no archive: their folders are the only copy.

type Uses = Pick<Deps, "sandbox" | "store">;

export const OUTDATED = "This attempt was made with an earlier version of the challenge and can no longer be used. Start a new attempt.";

const uncheckedFile = (store: Store, id: string) => path.join(store.attemptDir(id), "workspace.unchecked");
/** The workspace was made again, and its sandbox could not be asked yet for what it holds. */
export const isUnchecked = (store: Store, id: string): boolean => fs.existsSync(uncheckedFile(store, id));

/** Mark every file read-only. Folders stay writable so the tree can be deleted later. */
export function makeReadOnly(root: string): void {
  for (const rel of listFiles(root)) {
    try {
      const f = path.join(root, rel);
      const st = fs.lstatSync(f);
      if (!st.isSymbolicLink()) fs.chmodSync(f, st.mode & 0o555);
    } catch {
      /* best effort: the baseline is protected by never being exposed */
    }
  }
}

/** Those being made, by folder. */
const underway = new Map<string, Promise<boolean>>();

/** Make missing folders again. True when the attempt's record was changed by it. */
export function ensureFolders(deps: Uses, rec: AttemptRecord, c: Challenge): Promise<boolean> {
  const { store } = deps;
  const dir = store.attemptDir(rec.id);
  // The browser asks for the attempt and its file tree at the same moment; both must wait for
  // one rebuild rather than start two, or use a workspace that is not finished.
  const running = underway.get(dir);
  if (running) return running;
  if (fs.existsSync(baselineDir(store, rec.id)) && fs.existsSync(workspaceDir(store, rec.id)) && !isUnchecked(store, rec.id)) return Promise.resolve(false);
  const work = makeFolders(deps, rec, c).finally(() => underway.delete(dir));
  underway.set(dir, work);
  return work;
}

async function makeFolders(deps: Uses, rec: AttemptRecord, c: Challenge): Promise<boolean> {
  const { store } = deps;
  const [baseline, workspace] = [baselineDir(store, rec.id), workspaceDir(store, rec.id)];
  if (!fs.existsSync(baseline) || !fs.existsSync(workspace)) {
    const start = await store.getStart(rec.id);
    if (store.isShut(rec.id)) throw new RoundGone(); // or a deleted round would get its folder back
    if (!start) {
      if (!fs.existsSync(baseline)) await baselineFromChallenge(store, rec, c);
      return false;
    }
    fs.mkdirSync(store.attemptDir(rec.id), { recursive: true });
    if (!fs.existsSync(baseline)) {
      await buildBeside(baseline, (tmp) => {
        unpackStart(start, tmp, rec.id);
        makeReadOnly(tmp);
      });
    }
    if (!fs.existsSync(workspace)) {
      const events = await store.readEvents(rec.id);
      // Without a sandbox the saved versions are all there is.
      const goesOn = !rec.sandboxTimeUp && (rec.status === "active" || (rec.status === "finishing" && finalRunMissing(events)));
      let complete = true;
      await buildBeside(workspace, async (tmp) => {
        unpackStart(start, tmp, rec.id);
        complete = await addSavedVersions(store, rec.id, events, tmp);
        if (goesOn) fs.writeFileSync(uncheckedFile(store, rec.id), "");
      });
      if (!complete && rec.status === "active" && rec.sandboxTimeUp) return noteLoss(store, rec.id);
    }
  }
  return isUnchecked(store, rec.id) ? askSandbox(deps, rec) : false;
}

/** Make a folder under another name first, so that half of one is never taken for the whole. */
async function buildBeside(dir: string, build: (tmp: string) => Promise<void> | void): Promise<void> {
  const tmp = `${dir}.building`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp);
  try {
    await build(tmp);
    fs.renameSync(tmp, dir);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

function unpackStart(start: Buffer, dir: string, id: string): void {
  try {
    unpackInto(start, dir);
  } catch (e) {
    console.error(`[files] the stored starting files of ${id} cannot be used:`, e instanceof Error ? e.message : e);
    throw new HttpError(500, "The starting files of this round cannot be read.");
  }
}

/** Bring the starting files to where the log ends. What the log could not keep (over 1 MB, a link) stays as it was at the start. False when a version is missing. */
async function addSavedVersions(store: Store, id: string, events: LabEvent[], dir: string): Promise<boolean> {
  // At its end a round lists its files once more, like a test run does.
  const log = events.map((e) => (e.type === "attempt-end" ? { ...e, type: "test-run" } : e));
  const latest = [...sourcesAt(log, Infinity)];
  const contents = await Promise.all(latest.map(([, s]) => (s.kind === "content" ? store.getSnapshot(id, s.hash) : null)));
  const attempt = (p: string, change: () => void) => {
    try {
      change();
    } catch (e) {
      console.error(`[files] could not restore ${JSON.stringify(p)} of ${id}:`, e instanceof Error ? e.message : e);
    }
  };
  // Deleted ones first: a folder may have become a file, or a file a folder.
  for (const [p, s] of latest) if (s.kind === "deleted") attempt(p, () => removeFromWorkspace(dir, p));
  latest.forEach(([p], i) => {
    const content = contents[i];
    // The log does not say which files can be run, so one that could stays so.
    if (content) attempt(p, () => placeInWorkspace(dir, p, content, ((lookInWorkspace(dir, p)?.stat.mode ?? 0) & 0o100) !== 0));
  });
  return latest.every(([, s], i) => s.kind !== "content" || contents[i] !== null);
}

/**
 * Bring the sandbox's files into a workspace that was made again. When it cannot be reached or its
 * files cannot be taken, the workspace stays marked: this is tried again with the next request,
 * and whatever needs the files asks for them itself and is refused with the reason.
 */
async function askSandbox({ sandbox, store }: Uses, rec: AttemptRecord): Promise<boolean> {
  let there: boolean | void;
  try {
    there = await (rec.status === "active" ? pullFiles : pullLastFiles)(sandbox, rec.id);
  } catch {
    return false;
  }
  return sandboxAnswered(store, rec.id, there);
}

/**
 * The sandbox was asked for its files, and they are here, or there is none (`there` is false).
 * Must be called before a sandbox is removed on purpose, or its absence would be taken for a
 * loss later. True when the candidate's later work is lost, which is then noted.
 */
export async function sandboxAnswered(store: Store, id: string, there: boolean | void): Promise<boolean> {
  if (!isUnchecked(store, id)) return false;
  const lost = there === false;
  if (lost) await noteLoss(store, id);
  fs.rmSync(uncheckedFile(store, id), { force: true });
  return lost;
}

async function noteLoss(store: Store, id: string): Promise<true> {
  await store.update(id, { filesRestored: new Date(clock.now()).toISOString() });
  await logEvent(store, id, "files-restored", {});
  return true;
}

/**
 * Start the round's sandbox if there is none. Not while it is unknown what an earlier one held:
 * the new one would start from the older files, and nobody would learn that anything was lost.
 */
export async function ensureRoundSandbox({ sandbox, store }: Uses, spec: SandboxSpec): Promise<void> {
  if (isUnchecked(store, spec.attemptId) && (await sandbox.status(spec.attemptId)) === "missing") {
    throw new HttpError(503, "The sandbox could not be reached. Try again in a moment.");
  }
  await ensureSandbox(sandbox, spec, () => {
    if (store.isShut(spec.attemptId)) throw new RoundGone();
  });
}

/**
 * Attempts created before baselines existed get one rebuilt from the challenge
 * and the recorded bugs, which is deterministic.
 */
async function baselineFromChallenge(store: Store, rec: AttemptRecord, c: Challenge): Promise<void> {
  await buildBeside(baselineDir(store, rec.id), async (tmp) => {
    try {
      await buildStartingRepo(c, rec.bugIds, tmp);
      if (rec.stages) addStageFiles(stagesOf(rec, rec.stages, c), rec.stages.unlocked, tmp);
    } catch {
      throw new HttpError(409, OUTDATED);
    }
    makeReadOnly(tmp);
  });
  await logEvent(store, rec.id, "migrated", { note: "attempt upgraded from the earlier layout; no events before this point" });
}
