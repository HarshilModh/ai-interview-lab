import { HttpError } from "./errors.js";

export const RESTARTING = "The service is being restarted. Try again in a minute.";
export const INTERRUPTED = "The service was restarted, so this test run was interrupted. It does not count. Run the tests again in a minute.";

/** What the server is doing at the moment, so that it can stop without losing any of it (see stop.ts). */
export class Work {
  private running = 0;
  private readonly end = new AbortController();
  /** No new work is accepted any more. */
  stopping = false;
  /** Fires when what is still running has to end. */
  readonly interrupted = this.end.signal;

  /** Something begins. Call the result, once or more, when it is over. */
  begin(): () => void {
    let over = false;
    this.running++;
    return () => {
      if (!over) this.running--;
      over = true;
    };
  }

  /** Count work until it settles. The caller still deals with its result. */
  track(work: Promise<unknown>): void {
    const done = this.begin();
    work.then(done, done);
  }

  /** The result of a test run, or an error as soon as the server cannot wait for it any longer. */
  async unlessInterrupted<T>(work: Promise<T>): Promise<T> {
    let stop!: () => void;
    const interrupted = new Promise<never>((_, reject) => { stop = () => reject(new HttpError(503, INTERRUPTED)); });
    if (this.interrupted.aborted) stop();
    this.interrupted.addEventListener("abort", stop);
    try {
      return await Promise.race([work, interrupted]);
    } finally {
      this.interrupted.removeEventListener("abort", stop);
    }
  }

  interrupt(): void {
    this.end.abort();
  }

  /** Wait until nothing is running, at most until a time. False: something still is. */
  async idle(until: number): Promise<boolean> {
    while (this.running > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    return this.running === 0;
  }
}
