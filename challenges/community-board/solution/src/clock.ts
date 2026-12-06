/** Where the service reads the current time. Tests pass their own clock. */
export interface Clock {
  /** Milliseconds since the epoch. */
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

export function timestamp(clock: Clock): string {
  return new Date(clock.now()).toISOString();
}
