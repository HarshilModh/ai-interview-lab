import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractCodeBlocks } from "../src/assistant/codeBlocks.js";
import {
  CLOSE_MARKER, drawFlaw, FLAW_KINDS, kindFor, OPEN_MARKER, parseTrailer, textFiles, trackability, TrailerFilter, unitFor,
} from "../src/assistant/fallible.js";
import { RUNTIMES } from "../src/runtimes.js";

describe("the seeded draw (5.1)", () => {
  it("draws the same for the same seed and ordinal, and differs across seeds", () => {
    for (let o = 1; o <= 20; o++) {
      expect(unitFor(42, o)).toBe(unitFor(42, o));
      expect(kindFor(42, o)).toBe(kindFor(42, o));
    }
    const a = Array.from({ length: 20 }, (_, o) => unitFor(1, o + 1));
    const b = Array.from({ length: 20 }, (_, o) => unitFor(2, o + 1));
    expect(a).not.toEqual(b);
    // Neighbouring ordinals are not the same number either.
    expect(new Set(a).size).toBe(20);
  });

  it("draws close to the rate over many ordinals, and spreads the kinds", () => {
    const n = 4000;
    let drawn = 0;
    const kinds = new Set<string>();
    for (let o = 1; o <= n; o++) {
      const k = drawFlaw({ seed: 7, ordinal: o, rate: 0.3, cap: Infinity, planted: 0 });
      if (k) {
        drawn++;
        kinds.add(k);
      }
    }
    expect(drawn / n).toBeGreaterThan(0.25);
    expect(drawn / n).toBeLessThan(0.35);
    expect([...kinds].sort()).toEqual([...FLAW_KINDS].sort());
  });

  it("never draws at rate 0, always below the cap at rate 1, and stops at the cap", () => {
    for (let o = 1; o <= 50; o++) expect(drawFlaw({ seed: 3, ordinal: o, rate: 0, cap: 3, planted: 0 })).toBeNull();
    for (let o = 1; o <= 50; o++) expect(drawFlaw({ seed: 3, ordinal: o, rate: 1, cap: 3, planted: 2 })).not.toBeNull();
    for (let o = 1; o <= 50; o++) expect(drawFlaw({ seed: 3, ordinal: o, rate: 1, cap: 3, planted: 3 })).toBeNull();
  });
});

describe("the kinds of flaw by runtime", () => {
  it("a Node attempt still draws from all six, as it did before runtimes had their own", () => {
    for (let seed = 0; seed < 300; seed++) {
      for (let o = 1; o <= 10; o++) expect(kindFor(seed, o, RUNTIMES.node.flawKinds)).toBe(kindFor(seed, o));
    }
    expect(RUNTIMES.node.flawKinds).toEqual(FLAW_KINDS);
  });

  it("no other runtime is ever asked for a missing await, and every other kind can still be drawn", () => {
    for (const rt of Object.values(RUNTIMES).filter((r) => r !== RUNTIMES.node)) {
      const drawn = new Set<string>();
      for (let seed = 0; seed < 300; seed++) for (let o = 1; o <= 10; o++) drawn.add(drawFlaw({ seed, ordinal: o, rate: 1, cap: 3, planted: 0, kinds: rt.flawKinds })!);
      expect([...drawn].sort()).toEqual(FLAW_KINDS.filter((k) => k !== "missing-await").sort());
    }
  });
});

/** Run text through a filter in the given chunks; returns what was shown and the trailer. */
function filter(chunks: string[]) {
  const f = new TrailerFilter();
  let shown = "";
  for (const c of chunks) shown += f.push(c);
  shown += f.end();
  return { shown, trailer: f.trailer() };
}

describe("the trailer filter (5.1)", () => {
  const body = '{"kind":"off-by-one","file":"src/a.ts","summary":"s","flawed":"x <= n","correct":"x < n"}';
  const reply = "Here is the change:\n```ts\nif (x <= n) {}\n```\n";
  const full = `${reply}${OPEN_MARKER}${body}${CLOSE_MARKER}`;

  it("hides the trailer wherever the stream splits it", () => {
    for (let at = 0; at <= full.length; at++) {
      const r = filter([full.slice(0, at), full.slice(at)]);
      expect(r.shown).toBe(reply);
      expect(r.trailer).toEqual({ body, closed: true });
    }
    // One character at a time.
    expect(filter([...full]).shown).toBe(reply);
  });

  it("shows look-alike text in full", () => {
    for (const text of ["a [[[F b", "ends with [[[FLA", "[[[", "x [[[FLAW]] y", "[[[[FLAW]]"]) {
      for (let at = 0; at <= text.length; at++) {
        const r = filter([text.slice(0, at), text.slice(at)]);
        expect(r.shown).toBe(text);
        expect(r.trailer).toBeNull();
      }
    }
  });

  it("swallows an unclosed trailer and says it was not closed", () => {
    const r = filter([reply, OPEN_MARKER, '{"kind":"off']);
    expect(r.shown).toBe(reply);
    expect(r.trailer).toEqual({ body: '{"kind":"off', closed: false });
    expect(parseTrailer(r.trailer)).toEqual({ ok: false, reason: "the trailer has no closing marker" });
  });

  it("holds back only a marker prefix, so text is not delayed otherwise", () => {
    const f = new TrailerFilter();
    expect(f.push("hello [[")).toBe("hello ");
    expect(f.push("x")).toBe("[[x");
  });
});

describe("reading the trailer (5.1)", () => {
  const good = { kind: "off-by-one", file: "src/a.ts", summary: "s", flawed: "x <= n", correct: "x < n" };
  const parse = (o: unknown) => parseTrailer({ body: typeof o === "string" ? o : JSON.stringify(o), closed: true });

  it("accepts a complete trailer", () => {
    expect(parse(good)).toEqual({ ok: true, trailer: good });
  });

  it("refuses each bad field, extra fields, bad JSON and no trailer", () => {
    expect(parseTrailer(null)).toEqual({ ok: false, reason: "no trailer" });
    expect(parse("{not json")).toMatchObject({ ok: false, reason: "the trailer is not valid JSON" });
    for (const key of Object.keys(good)) {
      const { [key]: _drop, ...rest } = good as Record<string, string>;
      expect(parse(rest)).toMatchObject({ ok: false, reason: expect.stringContaining(key) });
    }
    expect(parse({ ...good, kind: "" })).toMatchObject({ ok: false, reason: expect.stringContaining("kind") });
    expect(parse({ ...good, flawed: "  \n " })).toMatchObject({ ok: false, reason: expect.stringContaining("flawed") });
    expect(parse({ ...good, summary: "x".repeat(501) })).toMatchObject({ ok: false, reason: expect.stringContaining("summary") });
    expect(parse({ ...good, file: 3 })).toMatchObject({ ok: false, reason: expect.stringContaining("file") });
    expect(parse({ ...good, rate: 0.3 })).toMatchObject({ ok: false });
    expect(parse([good])).toMatchObject({ ok: false });
  });
});

describe("trackable flaws (5.3)", () => {
  const reply = "Change it:\n```ts\nfunction f(xs) {\n  for (let i = 0; i <= xs.length; i++) {\n    use(xs[i]);\n  }\n}\n```\n";
  const blocks = extractCodeBlocks(reply);

  it("finds the wrong lines in a block, ignoring indentation and blank lines", () => {
    expect(trackability("for (let i = 0; i <= xs.length; i++) {\n\n      use(xs[i]);", blocks, [])).toEqual({ trackable: true, block: 0 });
  });

  it("is not trackable when the lines are not in a block", () => {
    expect(trackability("return xs.length + 1;", blocks, [])).toMatchObject({ trackable: false, block: null, reason: expect.stringMatching(/not in a code block/) });
  });

  it("is not trackable when the lines are already in the starting repository", () => {
    const base = ["const a = 1;\nfor (let i = 0; i <= xs.length; i++) {\n"];
    expect(trackability("for (let i = 0; i <= xs.length; i++) {", blocks, base)).toMatchObject({ trackable: false, block: 0, reason: expect.stringMatching(/starting repository/) });
  });

  it("reads a folder's text files, skipping binary ones", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-fallible-"));
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "src", "a.ts"), "export const a = 1;\n");
    fs.writeFileSync(path.join(dir, "img.bin"), Buffer.from([1, 0, 2]));
    expect([...textFiles(dir)]).toEqual(["export const a = 1;\n"]);
  });
});
