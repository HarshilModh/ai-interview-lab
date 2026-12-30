import { clock } from "../clock.js";
import type { CloudPlaces, GiveBack } from "./cloudPlaces.js";
import type { CloudShell } from "./cloudShell.js";

// ======================================================================
// THE LIFE OF A ROUND'S CLOUD SANDBOX
// ======================================================================
//
//   used       its time limit is moved on every few minutes
//   not used   paused after 10 minutes. The next use continues it, with its files and programs
//   an hour    the service lets none run longer without a pause, so it is paused and continued
//              after 50 minutes, at a moment when nothing is going on, or after 57 in any case
//
// The time limit is the service's own. When it passes, because this server has stopped, the
// service pauses the sandbox by itself. So a stopped server costs at most 15 minutes.
//
// What changes the sandbox's state waits in one line (`locked`), and whoever wants to use it
// waits for that line. Pausing waits for those who are using it.

const MIN = 60_000;
export const LIFE = {
  /** The time limit. */
  limitMs: 15 * MIN,
  extendEveryMs: 5 * MIN,
  /** Paused after this long without use. */
  idleMs: 10 * MIN,
  /** Paused and continued: from here on at a quiet moment, and from there on in any case. */
  refreshMs: 50 * MIN,
  refreshAtLatestMs: 57 * MIN,
  /** What the service allows without a pause, with something to spare. */
  mostMs: 59 * MIN,
  /** After something failed. */
  retryMs: MIN,
  /** Between holding back what is typed and pausing: keys that were sent have to arrive first. */
  settleMs: 300,
  /** The longest that pausing waits for those who use the sandbox. */
  calmMs: 90_000,
};
export type Life = typeof LIFE;

const notice = (text: string) => `\r\n\x1b[33m[${text}]\x1b[0m\r\n`;
const PAUSED = notice("The sandbox is paused, because it was not used. Press a key to continue.");
const REFRESHING = notice("Refreshing the sandbox. This takes a few seconds, and nothing has to be done...");
const REFRESHED = notice("The sandbox is back. If a program was printing, some of its output may be missing.");
const CONTINUED = notice("The sandbox continues.");
const STUCK = notice("The sandbox could not be continued yet. Press a key to try again.");

/** The sandbox is not there any more. */
export class MachineGone extends Error {}

export interface MachineInfo {
  running: boolean;
  /** When it started, or was continued last. */
  from: number;
  /** Its time limit. For a paused one: when it was paused. */
  until: number;
}

/** What a round needs from the cloud service. `M` is the connection to a machine. */
export interface MachineService<M> {
  /** Continues it when it is paused. */
  connect(id: string, limitMs: number): Promise<M>;
  /** Does nothing when it is paused already. */
  pause(id: string): Promise<void>;
  extend(id: string, limitMs: number): Promise<void>;
  remove(id: string): Promise<void>;
  /** Ask the service itself. Null: it does not exist. Throws when that is not known. */
  look(id: string): Promise<MachineInfo | null>;
  /** Ask the machine. A machine that is paused does not answer either. */
  answers(machine: M): Promise<boolean>;
  /** An error that says the machine is paused or gone. */
  isGone(e: unknown): boolean;
}

export interface CloudRoundOptions<M> {
  id: string;
  service: MachineService<M>;
  places: CloudPlaces;
  /** The first connection to a machine of an earlier server. */
  takeOver: (machine: M) => Promise<void>;
  /** It ran from one moment to the other. Told more than once, each time from the beginning. */
  ran: (from: number, to: number) => void;
  lost: () => void;
  log: (e: unknown) => void;
  life?: Partial<Life>;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class CloudRound<M> {
  readonly shells = new Set<CloudShell>();
  private machine: M | null = null;
  private running: boolean;
  private since: number;
  private until: number;
  private extendedAt = clock.now();
  private lastUse = clock.now();
  private notBefore = 0;
  /** How many are using it now. */
  private busy = 0;
  private ended = false;
  private place: GiveBack | null = null;
  private line: Promise<unknown> = Promise.resolve();
  private inLine = 0;
  /** What is done as soon as it goes on. */
  private readonly later: ((machine: M) => Promise<unknown>)[] = [];
  private readonly life: Life;

  /** `machine` is null for one that is not connected to yet: the first use does it. */
  constructor(private readonly o: CloudRoundOptions<M>, info: MachineInfo, machine: M | null, place: GiveBack | null) {
    this.life = { ...LIFE, ...o.life };
    this.machine = machine;
    this.running = info.running;
    this.since = info.from;
    this.until = info.until;
    this.place = place ?? (info.running ? o.places.round(true) : null);
  }

  /**
   * Do something in the machine, which is continued first when it is paused. `last`: the round is
   * over, so it waits for a place like a final run, and may have the one that rounds never take.
   */
  async use<T>(work: (machine: M) => Promise<T>, last = false): Promise<T> {
    const machine = await this.enter(last);
    try {
      return await work(machine);
    } finally {
      this.busy--;
      this.touch();
    }
  }

  /** Do something that is no use of the round, and only when the machine runs. */
  async glance<T>(work: (machine: M) => Promise<T>): Promise<T | undefined> {
    while (this.inLine > 0) await this.line;
    if (this.ended || !this.isUp()) return undefined;
    this.busy++;
    try {
      return await work(this.machine!);
    } finally {
      this.busy--;
    }
  }

  /** Do something that is not worth continuing a paused machine for: then it is done with the next use. */
  async tidy(work: (machine: M) => Promise<unknown>): Promise<void> {
    while (this.inLine > 0) await this.line;
    if (this.isUp()) await this.use(work);
    else if (!this.ended) this.later.push(work);
  }

  /** Something was typed or printed. */
  touch(): void {
    this.lastUse = clock.now();
  }

  private async enter(last: boolean): Promise<M> {
    for (;;) {
      while (this.inLine > 0) await this.line;
      if (this.ended) throw new MachineGone();
      if (this.isUp()) {
        // At once, so that pausing sees it.
        this.busy++;
        this.touch();
        return this.machine!;
      }
      await this.locked(() => this.wake(CONTINUED, last));
    }
  }

  private isUp = () => this.machine !== null && this.running && clock.now() < this.until;

  private locked<T>(work: () => Promise<T>): Promise<T> {
    this.inLine++;
    const result = this.line.then(work).finally(() => this.inLine--);
    this.line = result.catch(() => {});
    return result;
  }

  // ---- Is it there? ------------------------------------------------------

  /** For something that failed: the machine may have been paused or removed without this server. */
  async recheck(): Promise<"running" | "paused" | "gone"> {
    await this.locked(() => this.check());
    return this.ended ? "gone" : this.running ? "running" : "paused";
  }

  /** Does not continue a paused one. Throws when it is not known. */
  async exists(): Promise<boolean> {
    if (this.ended) return false;
    if (this.inLine > 0) return true; // being paused or continued
    if (this.isUp() && (await this.o.service.answers(this.machine!))) return true;
    return (await this.recheck()) !== "gone";
  }

  private async check(): Promise<void> {
    if (this.ended) return;
    const info = await this.o.service.look(this.o.id);
    if (!info) return this.lose();
    if (info.running) {
      this.since = info.from;
      this.until = info.until;
      this.running = true;
      this.place ??= this.o.places.round(true);
    } else if (this.running) {
      this.stopped(info.until);
      for (const s of this.shells) s.detach(PAUSED);
    }
  }

  private lose(): void {
    this.stopped(Math.min(clock.now(), this.until));
    this.ended = true;
    for (const s of this.shells) s.lost();
    this.o.lost();
  }

  private stopped(at: number, keepPlace = false): void {
    if (this.running) this.o.ran(this.since, at);
    this.running = false;
    if (keepPlace) return;
    this.place?.();
    this.place = null;
  }

  // ---- Continue ----------------------------------------------------------

  private async wake(shellNotice: string, last = false): Promise<void> {
    if (this.running && clock.now() >= this.until) await this.check(); // its limit passed: paused by the service
    if (this.ended) throw new MachineGone();
    if (this.isUp()) return;
    this.place ??= last ? await this.o.places.run(true) : this.o.places.round();
    const at = clock.now();
    let machine: M;
    try {
      machine = await this.o.service.connect(this.o.id, this.life.limitMs);
    } catch (e) {
      if (!this.running) {
        this.place?.();
        this.place = null;
      }
      throw e;
    }
    if (!this.running) this.since = at;
    this.running = true;
    this.extended(this.life.limitMs);
    if (!this.machine) {
      await this.o.takeOver(machine);
      this.machine = machine;
    }
    this.touch();
    for (const work of this.later.splice(0)) await work(machine).catch(this.o.log);
    for (const s of this.shells) s.attach(shellNotice);
  }

  private extended(ms: number): void {
    this.extendedAt = clock.now();
    this.until = this.extendedAt + ms;
  }

  // ---- Look after it -----------------------------------------------------

  /** To be called every few seconds. Never fails. */
  async tend(): Promise<void> {
    try {
      if (this.ended || !this.running || this.inLine > 0) return;
      for (const s of this.shells) if (s.over) this.shells.delete(s);
      const now = clock.now();
      if (now < this.notBefore) return;
      const ran = now - this.since;
      if (now >= this.until) await this.locked(() => this.check());
      else if (this.isIdle()) await this.locked(() => this.pause());
      else if (ran >= this.life.refreshAtLatestMs || (ran >= this.life.refreshMs && this.isQuiet())) await this.locked(() => this.refresh());
      else if (now - this.extendedAt >= this.life.extendEveryMs) await this.extend();
    } catch (e) {
      this.o.log(e);
      this.notBefore = clock.now() + this.life.retryMs;
    }
  }

  private isIdle = () => this.busy === 0 && clock.now() - this.lastUse >= this.life.idleMs;
  /** Nobody would notice an interruption. */
  private isQuiet = () => this.busy === 0 && [...this.shells].every((s) => s.quiet);

  private async extend(): Promise<void> {
    const ms = Math.min(this.life.limitMs, this.since + this.life.mostMs - clock.now());
    try {
      await this.o.service.extend(this.o.id, ms);
    } catch (e) {
      if (!this.o.service.isGone(e)) throw e;
      return this.locked(() => this.check());
    }
    this.extended(ms);
    this.o.ran(this.since, clock.now()); // so that a crash of this server forgets little
  }

  private async pause(): Promise<void> {
    if (this.ended || !this.running || !this.isIdle()) return; // used meanwhile
    await this.suspend(false);
    for (const s of this.shells) s.detach(PAUSED);
  }

  private async refresh(): Promise<void> {
    if (this.ended || !this.running) return;
    for (const s of this.shells) s.tell(REFRESHING);
    try {
      await this.suspend(true);
    } catch (e) {
      for (const s of this.shells) s.tell(CONTINUED);
      throw e;
    }
    for (const s of this.shells) s.detach();
    try {
      await this.wake(REFRESHED);
    } catch (e) {
      if (this.o.service.isGone(e)) await this.check();
      for (const s of this.shells) s.tell(STUCK);
      throw e;
    }
  }

  /** Pause it so that nothing typed is lost: the service takes keys for a paused machine, and forgets them. */
  private async suspend(keepPlace: boolean): Promise<void> {
    for (const s of this.shells) s.hold();
    try {
      if (this.shells.size > 0) await wait(this.life.settleMs);
      for (const end = Date.now() + this.life.calmMs; this.busy > 0 && Date.now() < end; ) await wait(20);
      await this.o.service.pause(this.o.id);
    } catch (e) {
      for (const s of this.shells) s.release();
      if (this.o.service.isGone(e)) await this.check();
      throw e;
    }
    this.stopped(clock.now(), keepPlace);
  }

  /** Remove it. What cannot be removed now is paused by its time limit, and removed when the server starts again. */
  end(): Promise<void> {
    return this.locked(async () => {
      if (this.ended) return;
      this.ended = true;
      try {
        await this.o.service.remove(this.o.id);
      } finally {
        this.stopped(clock.now());
      }
    });
  }
}
