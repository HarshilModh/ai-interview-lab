import { HttpError } from "../errors.js";
import { SandboxError, type Sandbox, type WorkspaceChange } from "./Sandbox.js";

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
 */
function outOfStep(e: unknown): HttpError {
  if (!(e instanceof SandboxError)) console.error("[sandbox] could not bring the files in step:", e instanceof Error ? e.message : e);
  const reason = e instanceof SandboxError ? e.message : "The sandbox could not be reached. Try again in a moment.";
  return new HttpError(503, `The files could not be brought in step with the sandbox. ${reason}`);
}

export async function pullFiles(sandbox: Sandbox, attemptId: string): Promise<void> {
  try {
    await sandbox.pull(attemptId);
  } catch (e) {
    throw outOfStep(e);
  }
}

export async function pushFiles(sandbox: Sandbox, attemptId: string, changes: WorkspaceChange[]): Promise<void> {
  if (changes.length === 0) return;
  try {
    await sandbox.push(attemptId, changes);
  } catch (e) {
    throw outOfStep(e);
  }
}
