import { HttpError } from "../errors.js";
import { SandboxError, type Sandbox, type SandboxSpec, type WorkspaceChange } from "./Sandbox.js";
import { UnusableFiles } from "./untrusted.js";

/**
 * KEEPING THE FILES IN STEP
 *
 * The server reads only its own copy of an attempt's workspace. Where the sandbox has files
 * of its own, they are brought in step at fixed moments:
 *
 *   pull   a terminal command ended; before the tree or a file is read, a save is checked,
 *          a scored run, an assistant's turn, and before the sandbox is removed
 *   push   a file was saved, or a stage unlocked
 *
 * A failure refuses the action (503) with the reason, so old files are never used silently.
 *
 * Everything that touches an attempt's files waits in one line, so a save and a pull never
 * overlap. A pull that has not begun serves everyone who asks for one meanwhile: it will see
 * all they could want to see. One that has begun does not, because it may have looked already.
 */
interface Line {
  /** Settles when everything in the line is done. Never rejects. */
  end: Promise<void>;
  waitingPull: Promise<boolean | void> | null;
}
const lines = new WeakMap<Sandbox, Map<string, Line>>();

function inLine<T>(sandbox: Sandbox, attemptId: string, work: (line: Line) => Promise<T>): { line: Line; result: Promise<T> } {
  let byId = lines.get(sandbox);
  if (!byId) lines.set(sandbox, (byId = new Map()));
  let line = byId.get(attemptId);
  if (!line) byId.set(attemptId, (line = { end: Promise.resolve(), waitingPull: null }));
  const own = line;
  const result = own.end.then(() => work(own));
  const end = result.then(() => {}, () => {}).then(() => {
    if (own.end === end) byId.delete(attemptId); // nobody came after
  });
  own.end = end;
  return { line: own, result };
}

function outOfStep(e: unknown): HttpError {
  if (!(e instanceof SandboxError)) console.error("[sandbox] could not bring the files in step:", e instanceof Error ? e.message : e);
  const reason = e instanceof SandboxError ? e.message : "The sandbox could not be reached. Try again in a moment.";
  return new HttpError(503, `The files could not be brought in step with the sandbox. ${reason}`);
}
const orRefuse = <T>(p: Promise<T>) => p.catch((e) => { throw outOfStep(e); });

/** False when it is known that there is no sandbox. */
export function pullFiles(sandbox: Sandbox, attemptId: string): Promise<boolean | void> {
  const waiting = lines.get(sandbox)?.get(attemptId)?.waitingPull;
  if (waiting) return waiting;
  const { line, result } = inLine(sandbox, attemptId, (own) => {
    own.waitingPull = null;
    return orRefuse(sandbox.pull(attemptId));
  });
  line.waitingPull = result;
  return result;
}

/** For the page looking by itself. A pull that waits already serves it too, but not the other way round. */
export const glanceAtFiles = (sandbox: Sandbox, attemptId: string): Promise<boolean | void> =>
  lines.get(sandbox)?.get(attemptId)?.waitingPull
  ?? inLine(sandbox, attemptId, () => orRefuse(sandbox.pull(attemptId, { glance: true }))).result;

/** Like pullFiles, for a round that is being finished: it waits when too many sandboxes are in use. */
export const pullLastFiles = (sandbox: Sandbox, attemptId: string): Promise<boolean | void> =>
  inLine(sandbox, attemptId, () => orRefuse(sandbox.pull(attemptId, { last: true }))).result;

export interface FilesInStep {
  pull(): Promise<boolean | void>;
  push(changes: WorkspaceChange[]): Promise<void>;
}

/**
 * Do several steps with nothing in between, for example check a save, send it and write it.
 * `work` must use the calls it is given: pullFiles would wait for `work` itself, for ever.
 */
export function withFiles<T>(sandbox: Sandbox, attemptId: string, work: (files: FilesInStep) => Promise<T>): Promise<T> {
  return inLine(sandbox, attemptId, () => work({
    pull: () => orRefuse(sandbox.pull(attemptId)),
    push: async (changes) => {
      if (changes.length > 0) await orRefuse(sandbox.push(attemptId, changes));
    },
  })).result;
}

/**
 * Start the sandbox if it is not running. A new one starts from the server's copy, so nothing may
 * be written there meanwhile: the old file would come back with the next pull. `check` throws when
 * there must be none any more. It runs once everything before it is done, a removal for example.
 */
export const ensureSandbox = (sandbox: Sandbox, spec: SandboxSpec, check: () => void = () => {}): Promise<void> =>
  inLine(sandbox, spec.attemptId, async () => {
    check();
    await sandbox.ensure(spec);
  }).result;

/** Remove the sandbox once nothing is using its files. */
export const stopSandbox = (sandbox: Sandbox, attemptId: string): Promise<void> =>
  inLine(sandbox, attemptId, () => sandbox.stop(attemptId)).result;

/**
 * Bring the last files here, then remove the sandbox: for a round that is over, where the
 * candidate can no longer do anything. Rejects, and keeps the sandbox, when it cannot be reached,
 * so that it can be tried again. When the files themselves cannot be taken, trying again would
 * never help: `leftBehind` is told why, and the copy stays as it was last brought in step.
 * `answered` is called before the sandbox is removed: with false when there was none.
 */
export function takeLastFiles(
  sandbox: Sandbox, attemptId: string, leftBehind: (reason: string) => Promise<void>, answered?: (there: boolean | void) => Promise<unknown>,
): Promise<void> {
  return inLine(sandbox, attemptId, async () => {
    let there: boolean | void = undefined;
    try {
      there = await sandbox.pull(attemptId, { last: true });
    } catch (e) {
      if (!(e instanceof UnusableFiles)) throw outOfStep(e);
      await leftBehind(e.message);
    }
    await answered?.(there);
    await sandbox.stop(attemptId).catch(() => {});
  }).result;
}
