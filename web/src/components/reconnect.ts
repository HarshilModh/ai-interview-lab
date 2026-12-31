/** How long the terminal tries by itself. A new version of the service is there long before that. */
export const GIVE_UP_MS = 5 * 60_000;
const DELAYS_MS = [1000, 2000, 4000];

/**
 * When a terminal's connection has ended: how long to wait before connecting again, or null when
 * that is up to the person. A shell that ended (1000) and a refusal (4001) are final. Everything
 * else means that the service was restarted (1012) or that the connection broke.
 */
export function reconnectDelay(code: number, tries: number, lostForMs: number): number | null {
  if (code === 1000 || code === 4001 || lostForMs > GIVE_UP_MS) return null;
  return DELAYS_MS[tries] ?? 5000;
}

/** Whether asking again may help: no answer (0), or the server or what is in front of it is not ready. */
const notNow = (e: unknown) => [0, 502, 503, 504].includes((e as { status?: number })?.status ?? -1);

/** Ask for something that a restart of the service may delay, until it is there or it is refused. */
export async function whenBack<T>(ask: () => Promise<T>, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T> {
  for (let tries = 0, lost = 0; ; tries++) {
    try {
      return await ask();
    } catch (e) {
      const ms = notNow(e) ? reconnectDelay(1006, tries, lost) : null;
      if (ms === null) throw e;
      lost += ms;
      await wait(ms);
    }
  }
}
