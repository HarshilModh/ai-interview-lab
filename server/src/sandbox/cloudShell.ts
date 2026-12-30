import { MarkerParser, type Marker } from "../markers.js";
import { SandboxError, type Shell, type ShellSize } from "./Sandbox.js";

// ======================================================================
// A SHELL THAT SURVIVES A DROPPED CONNECTION
// ======================================================================
//
// The shell runs in the cloud, and the connection to it can drop while it goes on running. This
// connects to it again. What the shell printed meanwhile is lost, but not the markers that say
// which commands started and ended: the shell numbers them and also writes them to a file
// (sandbox/bashrc), and the missed ones are read there. The person at the terminal sees two
// notices. What they type meanwhile is kept and sent once, in order.
//
// The same happens when the sandbox is paused on purpose (cloudRound.ts), only that nothing is
// tried until it goes on. What is typed then asks for that.

/** The shell, or the whole sandbox, is no longer there. */
export class ShellGone extends Error {}

/** One connection to the shell. */
export interface Connection {
  /** Rejects or throws when it could not be sent. */
  write(data: Buffer): Promise<void>;
  resize(size: ShellSize): Promise<void>;
  /** Resolves when the shell has exited. Rejects when the connection dropped. */
  ended: Promise<void>;
  /** Ends the connection, not the shell. */
  close(): void;
}

export interface RemoteShell {
  /** Connect to the running shell. Rejects with ShellGone when there is none any more. */
  connect(onData: (data: Buffer) => void): Promise<Connection>;
  /** The file with all markers so far. */
  markers(): Promise<string>;
  /** End the shell. */
  kill(): Promise<void>;
  /** Something was typed or printed. */
  used?(): void;
  /** Continue the paused sandbox, which then calls `attach`. */
  wake?(): Promise<unknown>;
}

export interface CloudShellOptions {
  /** How long to try to connect again. */
  giveUpMs?: number;
  /** The wait before each try; the last one repeats. */
  delaysMs?: number[];
}

/** For so long after a key, the person is taken to be typing. */
const TYPING_MS = 3000;

/** Typed text kept while there is no connection. */
const MAX_WAITING = 64 * 1024;

const LOST = "\r\n\x1b[33m[The connection to the sandbox was lost. Connecting again...]\x1b[0m\r\n";
const BACK = "\r\n\x1b[33m[Connected again. Output from the meantime is missing, and keys pressed as it broke off may be.]\x1b[0m\r\n";
const TOO_MUCH = "\r\n\x1b[33m[Too much to keep until then. What is typed from here on is not sent.]\x1b[0m\r\n";
export const GONE = "The sandbox no longer exists. Reconnect to get a new one with your files.";
export const UNREACHABLE = "The sandbox could not be reached. Reconnect to try again.";

const encode = (m: Marker) => Buffer.from(`\x1b]697;${m.kind};${m.value}\x07`);

/** The markers in the shell's file. A last line that is not complete yet is left out. */
export function readMarkerFile(text: string): Marker[] {
  return text.split("\n").slice(0, -1).flatMap((line) => {
    const m = /^([PCD]);([^;]*);(\d{1,9})$/.exec(line);
    return m ? [{ kind: m[1] as Marker["kind"], value: m[2], n: Number(m[3]) }] : [];
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class CloudShell implements Shell {
  private connection: Connection | null = null;
  private parser = new MarkerParser();
  /** The number of the last marker passed on. */
  private lastMarker = 0;
  /** While missed markers are being read, what the new connection sends has to wait for them. */
  private held: Buffer[] | null = null;
  /** Counts connections, so that a late event of an earlier one is not taken for the current one's. */
  private generation = 0;

  private waiting: string[] = [];
  private waitingLength = 0;
  /** More was typed than is kept. */
  private refusing = false;
  /** The sandbox is about to be paused: what is typed is kept already. */
  private holding = false;
  /** The sandbox is paused. */
  private detached = false;
  private waking = false;
  /** Counts the times that connecting again was begun or called off. */
  private attempts = 0;
  /** The current one. 0: none. */
  private attempt = 0;
  private commandRuns = false;
  private typedAt = 0;

  private closed = false;
  private exitReason: string | undefined;
  private exited = false;

  private dataListener: ((data: Buffer) => void) | null = null;
  private exitListener: ((reason?: string) => void) | null = null;
  /** What came before somebody listened. */
  private early: Buffer[] = [];

  private constructor(
    private readonly remote: RemoteShell,
    private size: ShellSize,
    private readonly options: Required<CloudShellOptions>,
  ) {}

  /** `first` makes the shell and connects to it. */
  static async open(
    remote: RemoteShell,
    size: ShellSize,
    first: (onData: (data: Buffer) => void) => Promise<Connection>,
    options: CloudShellOptions = {},
  ): Promise<CloudShell> {
    const shell = new CloudShell(remote, size, { giveUpMs: 60_000, delaysMs: [0, 250, 500, 1000, 2000, 4000], ...options });
    const generation = ++shell.generation;
    shell.use(await first((data) => shell.receive(generation, data)), generation);
    return shell;
  }

  onData(listener: (data: Buffer) => void): void {
    this.dataListener = listener;
    for (const d of this.early.splice(0)) listener(d);
  }

  onExit(listener: (reason?: string) => void): void {
    this.exitListener = listener;
    if (this.exited) listener(this.exitReason);
  }

  /** It has ended, or was closed. */
  get over(): boolean {
    return this.closed || this.exited;
  }

  /** No command runs and nobody is typing. */
  get quiet(): boolean {
    return this.over || (!this.commandRuns && this.waiting.length === 0 && Date.now() - this.typedAt > TYPING_MS);
  }

  write(data: string): void {
    if (this.closed) return;
    this.typedAt = Date.now();
    this.remote.used?.();
    if (!this.connection || this.holding) {
      this.keep(data);
      if (this.detached) this.wake();
      return;
    }
    const generation = this.generation;
    this.connection.write(Buffer.from(data)).catch(() => {
      // Refused, so it never left. The rest of what is typed goes behind it.
      if (this.closed) return;
      this.keep(data);
      if (this.detached) this.wake();
      else this.dropped(generation);
    });
  }

  resize(size: ShellSize): void {
    this.size = size;
    this.connection?.resize(size).catch(() => {}); // sent again with the next connection
  }

  kill(): void {
    if (this.closed) return;
    this.closed = true;
    this.connection?.close();
    this.connection = null;
    this.remote.kill().catch(() => {}); // the sandbox may be gone
  }

  // ---- A pause of the sandbox --------------------------------------------

  /** Keep what is typed from now on, while the connection still shows what is printed. */
  hold(): void {
    this.holding = true;
  }

  /** There was no pause after all. */
  release(): void {
    if (!this.holding) return;
    this.holding = false;
    if (this.connection) this.sendWaiting();
    else if (!this.over && this.attempt === 0) this.reconnect();
  }

  /** The sandbox is paused. */
  detach(text?: string): void {
    this.holding = false;
    if (this.over || this.detached) return;
    this.detached = true;
    this.disconnect();
    if (text) this.tell(text);
    if (this.waiting.length > 0) this.wake();
  }

  /** The sandbox goes on. */
  attach(text: string): void {
    if (this.over || !this.detached) return;
    this.detached = false;
    void this.connectAgain(text);
  }

  /** The paused sandbox does not exist any more. A connection that is open notices it by itself. */
  lost(): void {
    if (this.detached) this.exit(GONE);
  }

  /** Show something that the shell did not print. */
  tell(text: string): void {
    this.emit(Buffer.from(text));
  }

  private wake(): void {
    if (this.waking || !this.remote.wake) return;
    this.waking = true;
    this.remote.wake().catch((e) => {
      // Not kept for later: by then nobody knows any more what was typed.
      this.forgetWaiting();
      this.tell(`\r\n\x1b[33m[${e instanceof SandboxError ? e.message : UNREACHABLE} What was typed is not sent. Press a key to try again.]\x1b[0m\r\n`);
    }).finally(() => { this.waking = false; });
  }

  // ---- What is typed without a connection --------------------------------

  private forgetWaiting(): string {
    const typed = this.waiting.splice(0).join("");
    this.waitingLength = 0;
    this.refusing = false;
    return typed;
  }

  private sendWaiting(): void {
    const typed = this.forgetWaiting();
    if (typed) this.write(typed);
  }

  private keep(data: string): void {
    if (this.refusing || this.waitingLength + data.length > MAX_WAITING) {
      // All of it from here on: with a gap in the middle it could be another command.
      if (!this.refusing) this.emit(Buffer.from(TOO_MUCH));
      this.refusing = true;
      return;
    }
    this.waiting.push(data);
    this.waitingLength += data.length;
  }

  private emit(data: Buffer): void {
    if (this.closed || data.length === 0) return;
    if (this.dataListener) this.dataListener(data);
    else this.early.push(data);
  }

  private exit(reason?: string): void {
    if (this.closed || this.exited) return;
    this.exited = true;
    this.exitReason = reason;
    this.exitListener?.(reason);
  }

  private receive(generation: number, data: Buffer): void {
    if (generation !== this.generation) return;
    this.remote.used?.();
    if (this.held) this.held.push(data);
    else this.pass(this.parser.feed(data));
  }

  /** Pass on output, and each marker once, whichever way it came. */
  private pass({ clean, markers }: { clean: Buffer; markers: Marker[] }): void {
    for (const m of markers) {
      if (m.n !== undefined) {
        if (m.n <= this.lastMarker) continue;
        this.lastMarker = m.n;
      }
      if (m.kind !== "P") this.commandRuns = m.kind === "C";
      this.emit(encode(m));
    }
    this.emit(clean);
  }

  private use(connection: Connection, generation: number): void {
    this.connection = connection;
    connection.ended.then(
      () => generation === this.generation && this.exit(),
      () => this.dropped(generation),
    );
  }

  private dropped(generation: number): void {
    if (this.over || generation !== this.generation) return;
    this.disconnect();
    if (!this.holding) this.reconnect(); // otherwise it is being paused, and known soon
  }

  private disconnect(): void {
    this.attempt = 0;
    this.generation++; // nothing more from this connection
    this.connection?.close();
    this.connection = null;
    this.held = null;
    this.parser = new MarkerParser(); // half a marker would swallow what comes next
  }

  private reconnect(): void {
    this.emit(Buffer.from(LOST));
    void this.connectAgain(BACK);
  }

  private async connectAgain(back: string): Promise<void> {
    const attempt = (this.attempt = ++this.attempts);
    const calledOff = () => this.over || attempt !== this.attempt;
    const until = Date.now() + this.options.giveUpMs;
    const { delaysMs } = this.options;
    for (let i = 0; ; i++) {
      await wait(delaysMs[Math.min(i, delaysMs.length - 1)]);
      if (calledOff()) return;
      const generation = ++this.generation;
      this.held = [];
      let connection: Connection | undefined;
      try {
        // Connected first and read then, so nothing falls between the two. What is in both is
        // told apart by its number.
        connection = await this.remote.connect((data) => this.receive(generation, data));
        connection.ended.catch(() => {}); // looked at by `use`
        const missed = readMarkerFile(await this.remote.markers());
        if (calledOff()) return connection.close();
        this.pass({ clean: Buffer.alloc(0), markers: missed });
        this.emit(Buffer.from(back));
        const held = this.held;
        this.held = null;
        for (const data of held) this.pass(this.parser.feed(data));
        this.attempt = 0;
        this.use(connection, generation);
        void connection.resize(this.size).catch(() => {});
        if (!this.holding) this.sendWaiting();
        return;
      } catch (e) {
        connection?.close();
        if (calledOff()) return;
        this.generation++; // nothing more from this try
        this.held = null;
        if (e instanceof ShellGone) return this.exit(await this.whyGone());
        if (Date.now() >= until) return this.exit(UNREACHABLE);
      }
    }
  }

  /** The shell is not there. If its file is, only the shell ended, and its last commands are recorded. */
  private async whyGone(): Promise<string | undefined> {
    try {
      this.pass({ clean: Buffer.alloc(0), markers: readMarkerFile(await this.remote.markers()) });
      return undefined;
    } catch {
      return GONE;
    }
  }
}
