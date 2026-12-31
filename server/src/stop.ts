import type http from "node:http";
import type { Deps } from "./attempts.js";
import { disarmDeadlines } from "./finish.js";
import type { Terminals } from "./terminal.js";

/** How long the server takes to stop at most. Whoever stops it has to wait longer than this before ending it by force. */
export const STOP_WITHIN_MS = 40_000;

/**
 * Stop without losing anything, for example for a new version. Nothing new is begun, and the pages
 * are told, so that they connect again by themselves. What is running may finish. Test runs that
 * take too long are reported as interrupted. Then the entries still waiting for the database are
 * stored. Rounds go on afterwards: their sandboxes stay, and the next start looks after their time.
 */
export async function stopServer(server: http.Server, deps: Deps, terminals: Terminals, withinMs = STOP_WITHIN_MS): Promise<void> {
  const until = Date.now() + withinMs;
  const { work } = deps;
  if (work) work.stopping = true;
  disarmDeadlines();
  const closed = terminals.closeAll();
  // The last quarter is for storing what the interrupted work leaves behind.
  if (work && !(await work.idle(until - withinMs / 4))) {
    work.interrupt();
    await work.idle(until - withinMs / 8);
  }
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<"late">((r) => { timer = setTimeout(() => r("late"), Math.max(0, until - Date.now())); });
  const stored = closed.then(() => deps.flush?.());
  if ((await Promise.race([stored, late])) === "late") console.error("[stop] stopped before everything was stored: the database or a sandbox did not answer in time");
  clearTimeout(timer);
  server.close();
  server.closeAllConnections();
}
