/**
 * The sandbox shell (sandbox/bashrc) writes private escape sequences into the
 * terminal stream:   ESC ] 6 9 7 ; <kind> ; <value> BEL
 *   P = shell process id, C = command started (base64 text), D = command ended (exit status)
 * In a cloud sandbox the marker's number follows:   ; <n>   (see sandbox/cloudShell.ts)
 *
 * MarkerParser removes them from the stream and reports them. It works on
 * bytes and copes with a sequence split across any number of chunks.
 */
export interface Marker {
  kind: "P" | "C" | "D";
  value: string;
  /** Counts up from 1. Only in a cloud sandbox. */
  n?: number;
}

const PREFIX = Buffer.from("\x1b]697;");
const BEL = 0x07;
const ESC = 0x1b;
/** A marker longer than this is not one of ours; pass it through untouched. */
const MAX_MARKER = 64 * 1024;

export class MarkerParser {
  private held: Buffer = Buffer.alloc(0);

  feed(chunk: Buffer): { clean: Buffer; markers: Marker[] } {
    const data = this.held.length ? Buffer.concat([this.held, chunk]) : chunk;
    this.held = Buffer.alloc(0);
    const out: Buffer[] = [];
    const markers: Marker[] = [];
    let i = 0;
    while (i < data.length) {
      const esc = data.indexOf(ESC, i);
      if (esc === -1) {
        out.push(data.subarray(i));
        break;
      }
      if (esc > i) out.push(data.subarray(i, esc));
      const rest = data.subarray(esc);
      const n = Math.min(rest.length, PREFIX.length);
      if (!rest.subarray(0, n).equals(PREFIX.subarray(0, n))) {
        out.push(rest.subarray(0, 1)); // an ordinary escape: keep it and move on
        i = esc + 1;
        continue;
      }
      if (rest.length < PREFIX.length) {
        this.held = Buffer.from(rest); // could still become our prefix
        break;
      }
      const end = rest.indexOf(BEL, PREFIX.length);
      if (end === -1) {
        if (rest.length > MAX_MARKER) {
          out.push(rest.subarray(0, 1));
          i = esc + 1;
          continue;
        }
        this.held = Buffer.from(rest); // wait for the terminator
        break;
      }
      const body = rest.subarray(PREFIX.length, end).toString("latin1");
      const m = /^([PCD]);([^;]*)(?:;(\d{1,9}))?$/.exec(body);
      if (m) markers.push({ kind: m[1] as Marker["kind"], value: m[2], ...(m[3] ? { n: Number(m[3]) } : {}) });
      i = esc + end + 1;
    }
    return { clean: out.length === 1 ? out[0] : Buffer.concat(out), markers };
  }
}

/** Decode the command text carried by a C marker. */
export function decodeCommand(value: string): string {
  try {
    return Buffer.from(value, "base64").toString("utf8").slice(0, 4096);
  } catch {
    return "";
  }
}
