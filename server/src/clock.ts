/**
 * The server's clock for round deadlines. One object, so tests can move time forward
 * (`clock.now = () => ...`) without waiting, and every deadline check agrees.
 */
export const clock = {
  now: (): number => Date.now(),
};

/** True when the attempt has a deadline and it has passed. */
export const pastDeadline = (deadline: string | undefined, now = clock.now()): boolean =>
  deadline !== undefined && Date.parse(deadline) <= now;

/** Whole seconds until the deadline, never below zero. */
export const secondsUntil = (deadline: string, now = clock.now()): number =>
  Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));

export const TIME_UP = "time is up: this round has ended and is being finished";
