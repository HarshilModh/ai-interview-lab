import { SandboxError } from "./Sandbox.js";

/**
 * HOW MANY CLOUD SANDBOXES MAY RUN AT ONCE
 *
 * Rounds and scored runs share the places. Rounds never take the last one, so a run always gets
 * its turn: a run ends within minutes, a round may go on for an hour. A paused sandbox needs none.
 */
export type GiveBack = () => void;

export class CloudPlaces {
  private rounds = 0;
  private runs = 0;
  /** Final runs that wait, the first one first. */
  private readonly line: (() => void)[] = [];

  constructor(private readonly max: number) {}

  /** `there`: it is running already, so it only has to be counted. */
  round(there = false): GiveBack {
    if (!there && (this.rounds >= this.max - 1 || this.full())) {
      throw new SandboxError("All cloud sandboxes for rounds are in use. One is free again when a round ends or is not used for 10 minutes. Try again later.");
    }
    this.rounds++;
    return this.once(() => this.rounds--);
  }

  /** `waits`: come back when there is a place, instead of being refused. */
  async run(waits = false): Promise<GiveBack> {
    if (this.full() || this.line.length > 0) {
      if (!waits) throw new SandboxError("All cloud sandboxes are in use. Try again in a minute.");
      // Whoever gives a place back counts this run before letting it go on.
      await new Promise<void>((resolve) => this.line.push(resolve));
    } else {
      this.runs++;
    }
    return this.once(() => this.runs--);
  }

  private full = () => this.rounds + this.runs >= this.max;

  private once(free: () => void): GiveBack {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      free();
      while (this.line.length > 0 && !this.full()) {
        this.runs++;
        this.line.shift()!();
      }
    };
  }
}
