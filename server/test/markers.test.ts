import { describe, expect, it } from "vitest";
import { decodeCommand, MarkerParser, type Marker } from "../src/markers.js";

const P = "\x1b]697;P;42\x07";
const cmd = (s: string) => `\x1b]697;C;${Buffer.from(s).toString("base64")}\x07`;
const D = (n: number) => `\x1b]697;D;${n}\x07`;

function feedAll(chunks: Buffer[]) {
  const p = new MarkerParser();
  const clean: Buffer[] = [];
  const markers: Marker[] = [];
  for (const c of chunks) {
    const r = p.feed(c);
    clean.push(r.clean);
    markers.push(...r.markers);
  }
  return { clean: Buffer.concat(clean).toString("utf8"), markers };
}

describe("marker parser", () => {
  const stream = `${P}~ $ ${cmd("grep -rn toOffset src")}src/a.ts:1: x\r\n${D(0)}\x1b[36m~\x1b[0m $ ${cmd("false")}${D(1)}done é ✓`;
  const expectClean = "~ $ src/a.ts:1: x\r\n\x1b[36m~\x1b[0m $ done é ✓";
  const expectMarkers = [
    { kind: "P", value: "42" },
    { kind: "C", value: Buffer.from("grep -rn toOffset src").toString("base64") },
    { kind: "D", value: "0" },
    { kind: "C", value: Buffer.from("false").toString("base64") },
    { kind: "D", value: "1" },
  ];

  it("removes markers and reports them, leaving ordinary escapes alone", () => {
    const r = feedAll([Buffer.from(stream)]);
    expect(r.clean).toBe(expectClean);
    expect(r.markers).toEqual(expectMarkers);
  });

  it("gives the same result when the stream is split at every byte position", () => {
    const bytes = Buffer.from(stream);
    for (let i = 1; i < bytes.length; i++) {
      const r = feedAll([bytes.subarray(0, i), bytes.subarray(i)]);
      expect(r.clean, `split at ${i}`).toBe(expectClean);
      expect(r.markers, `split at ${i}`).toEqual(expectMarkers);
    }
  });

  it("gives the same result when fed one byte at a time", () => {
    const bytes = Buffer.from(stream);
    const r = feedAll(Array.from(bytes, (b) => Buffer.from([b])));
    expect(r.clean).toBe(expectClean);
    expect(r.markers).toEqual(expectMarkers);
  });

  it("reads the number that a cloud sandbox adds", () => {
    const r = feedAll([Buffer.from("a\x1b]697;P;42;1\x07b\x1b]697;C;bHM=;2\x07c\x1b]697;D;0;3\x07")]);
    expect(r.clean).toBe("abc");
    expect(r.markers).toEqual([{ kind: "P", value: "42", n: 1 }, { kind: "C", value: "bHM=", n: 2 }, { kind: "D", value: "0", n: 3 }]);
  });

  it("passes through look-alike sequences that are not ours", () => {
    const other = "\x1b]0;window title\x07text\x1b]697";
    const r = feedAll([Buffer.from(other), Buffer.from("X;not-ours\x07end")]);
    expect(r.clean).toBe("\x1b]0;window title\x07text\x1b]697X;not-ours\x07end");
    expect(r.markers).toEqual([]);
  });

  it("does not hold output back forever when a marker never ends", () => {
    const p = new MarkerParser();
    const first = p.feed(Buffer.from("\x1b]697;C;" + "A".repeat(70_000)));
    const second = p.feed(Buffer.from("tail"));
    expect(first.clean.length + second.clean.length).toBeGreaterThan(70_000);
  });

  it("decodes command text and bounds its length", () => {
    expect(decodeCommand(Buffer.from("ls -la é").toString("base64"))).toBe("ls -la é");
    expect(decodeCommand(Buffer.from("x".repeat(10_000)).toString("base64"))).toHaveLength(4096);
  });
});
