import type { Connection, RemoteShell } from "../src/sandbox/cloudShell.js";

/** A shell in the cloud whose connection the test can break. */
export class Remote implements RemoteShell {
  n = 0;
  file = "";
  received = "";
  sizes: string[] = [];
  killed = 0;
  open = 0;
  tries = 0;
  /** What the next tries to connect do. */
  refuse: Error | null = null;
  fileFails: Error | null = null;
  writeFails = false;
  /** Holds the marker file back until the test lets go. */
  gate: Promise<void> = Promise.resolve();
  private current: { onData: (d: Buffer) => void; end: () => void; drop: () => void } | null = null;

  connect = async (onData: (d: Buffer) => void): Promise<Connection> => {
    this.tries++;
    if (this.refuse) throw this.refuse;
    let end!: () => void;
    let drop!: () => void;
    const ended = new Promise<void>((resolve, reject) => { end = resolve; drop = () => reject(new Error("dropped")); });
    ended.catch(() => {});
    const own = (this.current = { onData, end, drop });
    this.open++;
    let closed = false;
    return {
      write: async (d) => {
        if (this.writeFails || this.current !== own) throw new Error("cannot send");
        this.received += d.toString();
      },
      resize: async (s) => void this.sizes.push(`${s.cols}x${s.rows}`),
      ended,
      close: () => { if (!closed) this.open--; closed = true; },
    };
  };
  markers = async () => {
    await this.gate;
    if (this.fileFails) throw this.fileFails;
    return this.file;
  };
  kill = async () => void this.killed++;

  /** Printed, if somebody is connected. */
  print(text: string) { this.current?.onData(Buffer.from(text)); }
  mark(kind: string, value: string) {
    this.n++;
    this.file += `${kind};${value};${this.n}\n`;
    this.print(`\x1b]697;${kind};${value};${this.n}\x07`);
  }
  command(text: string) { this.mark("C", Buffer.from(text).toString("base64")); }
  done(status = 0) { this.mark("D", String(status)); }
  drop() { const c = this.current; this.current = null; c?.drop(); }
  exit() { this.current?.end(); }
}
