import { clock } from "./clock.js";

/** How long the same trouble is not told again. */
const QUIET_MS = 6 * 3600_000;
const told = new Map<string, number>();

/**
 * Something only the owner can put right. The public service sends an email for every line of its log
 * that begins with [alert] (docs/hosting.md), so it names no person and no round, and comes once in six hours.
 */
export function alertOwner(kind: "e2b" | "hours" | "database", message: string): void {
  if (clock.now() < (told.get(kind) ?? -Infinity) + QUIET_MS) return;
  told.set(kind, clock.now());
  console.error(`[alert] ${message}`);
}

/** For tests: as after a start. */
export const forgetAlerts = (): void => told.clear();
