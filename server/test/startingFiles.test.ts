import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildStartingRepo, listChallenges } from "../src/challenges.js";
import { archiveOf, type Packed } from "../src/sandbox/WorkspaceCopy.js";
import { packFolder, unpackInto } from "../src/startingFiles.js";
import { makeReadOnly } from "../src/workingCopy.js";
import { treeOf } from "./helpers.js";

let tmp: string, from: string, to: string;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-start-")));
  [from, to] = [path.join(tmp, "from"), path.join(tmp, "to")];
  fs.mkdirSync(from);
  fs.mkdirSync(to);
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("the starting files as one value", () => {
  it("come back the same: bytes, empty files and folders, links, and which files can be run", () => {
    fs.mkdirSync(path.join(from, "a/empty"), { recursive: true });
    fs.writeFileSync(path.join(from, "a/bytes"), Buffer.from([0, 255, 10, 13, 10]));
    fs.writeFileSync(path.join(from, "a/ü name.txt"), "é\n");
    fs.writeFileSync(path.join(from, "nothing"), "");
    fs.writeFileSync(path.join(from, "run.sh"), "#!/bin/sh\n", { mode: 0o755 });
    fs.symlinkSync("a/bytes", path.join(from, "link"));
    fs.symlinkSync("../run.sh", path.join(from, "a/up"));
    fs.symlinkSync("missing", path.join(from, "broken"));
    fs.mkdirSync(path.join(from, "node_modules"));
    fs.writeFileSync(path.join(from, "node_modules/x"), "left out");
    unpackInto(packFolder(from), to);
    const expected = treeOf(from);
    for (const p of Object.keys(expected)) if (p.startsWith("node_modules")) delete expected[p];
    expect(treeOf(to)).toEqual(expected);
    expect(expected).toMatchObject({ "run.sh": expect.stringMatching(/^file x /), link: "link a/bytes", "a/empty": "dir" });
  });

  it("a read-only baseline still says which files can be run", () => {
    fs.writeFileSync(path.join(from, "run.sh"), "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(path.join(from, "a.txt"), "a");
    makeReadOnly(from);
    unpackInto(packFolder(from), to);
    expect([fs.statSync(path.join(from, "run.sh")).mode & 0o222, fs.statSync(path.join(from, "a.txt")).mode & 0o222]).toEqual([0, 0]);
    expect([fs.statSync(path.join(to, "run.sh")).mode & 0o100, fs.statSync(path.join(to, "a.txt")).mode & 0o100]).toEqual([0o100, 0]);
  });

  it.each(listChallenges().map((c) => [c.id, c] as const))("of %s come back the same", async (_id, c) => {
    await buildStartingRepo(c, c.bugs.slice(0, 1), from);
    unpackInto(packFolder(from), to);
    expect(treeOf(to)).toEqual(treeOf(from));
  });
});

describe("a value that cannot be right is refused, and nothing is written", () => {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  type Line = Record<string, unknown>;
  const file = (p: string, content = "x"): Line => ({ path: p, type: "file", size: content.length, hash: sha(content), exec: false });
  const link = (p: string, target: string): Line => ({ path: p, type: "link", target });
  const dir = (p: string): Line => ({ path: p, type: "dir" });
  const made = (lines: Line[], packed: Packed[], first?: string) => {
    const listing = Buffer.from([...lines, { end: lines.length }].map((l) => JSON.stringify(l) + "\n").join(""));
    return Buffer.concat([Buffer.from(first ?? JSON.stringify({ listing: listing.length }) + "\n"), listing, archiveOf(packed)]);
  };
  const x = (p: string, content = "x", exec = false): Packed => ({ path: p, type: "file", content: Buffer.from(content), exec });
  const outside = () => fs.readdirSync(tmp).sort();

  it("the same made by hand is accepted", () => {
    unpackInto(made([dir("d"), file("d/a"), link("l", "d/a")], [x("d/a")]), to);
    expect(Object.keys(treeOf(to)).sort()).toEqual(["d", "d/a", "l"]);
  });

  it.each<[string, () => Buffer]>([
    ["a path that leads outside", () => made([file("../evil")], [x("../evil")])],
    ["an absolute path", () => made([file("/evil")], [x("/evil")])],
    ["a hidden folder", () => made([dir("node_modules"), file("node_modules/a")], [x("node_modules/a")])],
    ["a file below a link", () => made([link("d", "."), file("d/a")], [x("d/a")])],
    ["the same path twice", () => made([file("a"), file("a")], [x("a"), x("a")])],
    ["a link that leads outside", () => made([link("l", "../from")], [])],
    ["a link from a folder that leads outside", () => made([dir("d"), link("d/l", "../../from")], [])],
    ["an absolute link", () => made([link("l", "/etc/hosts")], [])],
    ["another content than listed", () => made([file("a")], [x("a", "y")])],
    ["another permission than listed", () => made([file("a")], [x("a", "x", true)])],
    ["a listed file that is missing", () => made([file("a")], [])],
    ["a file that was not listed", () => made([], [x("a")])],
    ["no first line", () => made([file("a")], [x("a")], "")],
    ["a wrong length", () => made([file("a")], [x("a")], '{"listing":5}\n')],
    ["a length that is no number", () => made([file("a")], [x("a")], '{"listing":"9"}\n')],
    ["nothing at all", () => Buffer.alloc(0)],
    ["a value that was cut off", () => { const all = made([file("a")], [x("a")]); return all.subarray(0, all.length - 5); }],
  ])("%s", (_name, value) => {
    const before = outside();
    expect(() => unpackInto(value(), to)).toThrow();
    expect(treeOf(to)).toEqual({});
    expect(outside()).toEqual(before);
  });

  it("links that lead outside through each other", () => {
    // d/up is ".." and stays inside by its text; l goes through it: d/up/../from is outside.
    expect(() => unpackInto(made([dir("d"), link("d/up", ".."), link("l", "d/up/../from")], []), to)).toThrow("leads outside");
  });
});
