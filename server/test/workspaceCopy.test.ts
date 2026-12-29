import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ROOT } from "../src/config.js";
import { HIDDEN } from "../src/protected.js";
import { SandboxError, type WorkspaceChange } from "../src/sandbox/Sandbox.js";
import { maxListingBytes, UnusableFiles, WORKSPACE_LIMITS, type Entry, type FileLimits } from "../src/sandbox/untrusted.js";
import { archiveOf, compare, listingOptions, readFolder, WorkspaceCopy, type Packed, type RemoteFiles } from "../src/sandbox/WorkspaceCopy.js";

// `there` is the sandbox's workspace and `here` the server's copy. The listing program is the
// real one, run on this computer.

const PROGRAM = path.join(ROOT, "sandbox/lab-files.mjs");
let tmp: string;
let there: string;
let here: string;
let calls: string[];
let fail: { list?: boolean; pack?: boolean; putBefore?: boolean; putAfter?: boolean };
/** Runs between the listing and the packing. */
let between: () => void;
let limits: FileLimits;

const run = (command: string, input = "") =>
  execFileSync(process.execPath, [PROGRAM, command, there, listingOptions(limits)], { input, maxBuffer: 1 << 28 });
const lost = () => new SandboxError("The connection was lost.");
const remote: RemoteFiles = {
  list: async () => {
    calls.push("list");
    if (fail.list) throw lost();
    return run("list");
  },
  pack: async (paths) => {
    calls.push(`pack ${[...paths].sort().join(" ")}`);
    between();
    if (fail.pack) throw lost();
    return run("pack", JSON.stringify(paths));
  },
  put: async (changes) => {
    calls.push(`put ${changes.map((c) => c.path).join(" ")}`);
    if (fail.putBefore) throw lost();
    for (const c of changes) {
      const f = path.join(there, c.path);
      if (c.content === null) fs.rmSync(f, { force: true });
      else {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, c.content);
      }
    }
    if (fail.putAfter) throw lost();
  },
};

/** Everything under a folder: names, kinds, contents, and whether a file may be executed. */
function look(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, rel: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (HIDDEN.has(e.name)) continue;
      const f = path.join(d, e.name);
      const r = rel + e.name;
      if (e.isDirectory()) {
        out[r] = "dir";
        walk(f, `${r}/`);
      } else if (e.isSymbolicLink()) out[r] = `-> ${fs.readlinkSync(f)}`;
      else out[r] = `${fs.statSync(f).mode & 0o100 ? "x" : "-"} ${fs.readFileSync(f, "base64")}`;
    }
  };
  walk(dir, "");
  return out;
}
const inStep = () => expect(look(here)).toEqual(look(there));
const at = (...p: string[]) => path.join(there, ...p);
const write = (p: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(at(p)), { recursive: true });
  fs.writeFileSync(at(p), text);
};
const change = (p: string, text: string | null): WorkspaceChange => ({ path: p, content: text === null ? null : Buffer.from(text) });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-copy-")));
  there = path.join(tmp, "there");
  here = path.join(tmp, "round", "here");
  limits = WORKSPACE_LIMITS;
  calls = [];
  fail = {};
  between = () => {};
  write("README.md", "read me");
  write("src/a.ts", "a");
  write("src/util/b.ts", "b");
  write("run.sh", "echo hi");
  fs.chmodSync(at("run.sh"), 0o755);
  fs.cpSync(there, here, { recursive: true });
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("the comparison with the last list", () => {
  const f = (p: string, hash = "1", exec = false): Entry => ({ path: p, type: "file", size: 1, hash, exec });
  const list = (...e: Entry[]) => new Map(e.map((x) => [x.path, x]));

  it.each<[string, Entry[], Entry[], string[], string[]]>([
    ["nothing", [f("a")], [f("a")], [], []],
    ["an edit", [f("a")], [f("a", "2")], [], ["a"]],
    ["a new file", [f("a")], [f("a"), f("b")], [], ["b"]],
    ["a deleted file", [f("a"), f("b")], [f("a")], ["b"], []],
    ["a renamed file", [f("a")], [f("b")], ["a"], ["b"]],
    ["a file that may now be executed", [f("a")], [f("a", "1", true)], [], ["a"]],
    ["a link that points elsewhere", [{ path: "l", type: "link", target: "a" }], [{ path: "l", type: "link", target: "b" }], [], ["l"]],
    ["a file that became a folder", [f("a")], [{ path: "a", type: "dir" }], [], ["a"]],
    ["a folder that became a link", [{ path: "a", type: "dir" }, f("a/x")], [{ path: "a", type: "link", target: "b" }], ["a/x"], ["a"]],
  ])("%s", (_name, before, now, removed, changed) => {
    const d = compare(list(...before), list(...now));
    expect(d.removed).toEqual(removed);
    expect(d.changed.map((e) => e.path)).toEqual(changed);
  });

  it("a path of which nothing is certain counts as changed", () => {
    expect(compare(new Map([["a", null]]), list(f("a"))).changed).toHaveLength(1);
  });
});

describe("bringing the sandbox's changes here", () => {
  let copy: WorkspaceCopy;
  beforeEach(async () => {
    copy = new WorkspaceCopy(here, remote);
    await copy.pull();
    calls = [];
  });

  it.each<[string, () => void, string[]]>([
    ["nothing", () => {}, ["list"]],
    ["an edit", () => write("src/a.ts", "a2"), ["list", "pack src/a.ts"]],
    ["an edit of the same length", () => write("src/a.ts", "z"), ["list", "pack src/a.ts"]],
    ["a touched file", () => fs.utimesSync(at("src/a.ts"), 1, 1), ["list"]],
    ["new files in new folders", () => write("x/y/z.txt", "new"), ["list", "pack x/y/z.txt"]],
    ["an empty file and an empty folder", () => { write("empty", ""); fs.mkdirSync(at("hollow")); }, ["list", "pack empty"]],
    ["bytes that are not text", () => write("logo.png", Buffer.from([0, 255, 10, 13, 10, 128])), ["list", "pack logo.png"]],
    ["odd but allowed names", () => { write('new\nline "quote".txt', "1"); write("é ü 日本.txt", "2"); write("-rf", "3"); write("a:b", "4"); }, ['list', 'pack -rf a:b new\nline "quote".txt é ü 日本.txt']],
    ["a deleted file", () => fs.rmSync(at("src/a.ts")), ["list"]],
    ["a deleted folder", () => fs.rmSync(at("src"), { recursive: true }), ["list"]],
    ["a renamed file", () => fs.renameSync(at("src/a.ts"), at("src/c.ts")), ["list", "pack src/c.ts"]],
    ["a renamed folder", () => fs.renameSync(at("src"), at("lib")), ["list", "pack lib/a.ts lib/util/b.ts"]],
    ["a file renamed only from small to capital letters", () => fs.renameSync(at("src/a.ts"), at("src/A.ts")), ["list", "pack src/A.ts"]],
    ["a folder renamed only from small to capital letters", () => fs.renameSync(at("src"), at("Src")), ["list", "pack Src/a.ts Src/util/b.ts"]],
    ["two files that changed places", () => { fs.renameSync(at("src/a.ts"), at("t")); fs.renameSync(at("README.md"), at("src/a.ts")); fs.renameSync(at("t"), at("README.md")); }, ["list", "pack README.md src/a.ts"]],
    ["a link inside, one to outside and one to nothing", () => { fs.symlinkSync("src/a.ts", at("in")); fs.symlinkSync("/etc/passwd", at("out")); fs.symlinkSync("nowhere", at("none")); }, ["list"]],
    ["a link to a folder, whose files are not listed twice", () => fs.symlinkSync("src", at("again")), ["list"]],
    ["a file that became a folder", () => { fs.rmSync(at("README.md")); write("README.md/part", "1"); }, ["list", "pack README.md/part"]],
    ["a folder that became a file", () => { fs.rmSync(at("src"), { recursive: true }); write("src", "one file"); }, ["list", "pack src"]],
    ["a folder that became a link", () => { fs.renameSync(at("src"), at("real")); fs.symlinkSync("real", at("src")); }, ["list", "pack real/a.ts real/util/b.ts"]],
    ["a file that may now be executed", () => fs.chmodSync(at("src/a.ts"), 0o755), ["list"]],
    ["hidden folders, at any depth", () => { for (const h of HIDDEN) { write(`${h}/x`, "1"); write(`src/${h}/x`, "1"); } }, ["list"]],
    ["a pipe left by a program", () => execFileSync("mkfifo", [at("pipe")]), ["list"]],
  ])("%s", async (name, act, expected) => {
    act();
    await copy.pull();
    if (name.startsWith("a pipe")) fs.rmSync(at("pipe")); // it is no file of the repository
    inStep();
    if (name.startsWith("hidden")) expect(fs.existsSync(path.join(here, "node_modules"))).toBe(false);
    expect(calls).toEqual(expected);
    calls = [];
    await copy.pull(); // and it is known now
    expect(calls).toEqual(["list"]);
  });

  it("a link back into the workspace becomes a folder of its own, and what it pointed at stays", async () => {
    fs.symlinkSync("src", at("again"));
    await copy.pull();
    fs.rmSync(at("again"));
    write("again/a.ts", "own");
    await copy.pull();
    inStep();
    expect(fs.readFileSync(path.join(here, "src/a.ts"), "utf8")).toBe("a");
  });

  it("a file that becomes a link between the two calls is not read through it", async () => {
    write("src/a.ts", "changed");
    between = () => { fs.rmSync(at("src/a.ts")); fs.symlinkSync("../README.md", at("src/a.ts")); };
    await copy.pull();
    expect(fs.existsSync(path.join(here, "src/a.ts"))).toBe(false);
    between = () => {};
    await copy.pull();
    inStep();
  });

  it("a file deleted or changed between the two calls comes as it is then", async () => {
    write("src/a.ts", "first");
    write("temp", "gone soon");
    between = () => { write("src/a.ts", "second, longer"); fs.rmSync(at("temp")); };
    await copy.pull();
    inStep();
    between = () => {};
    calls = [];
    await copy.pull();
    expect(calls).toEqual(["list"]);
  });
});

describe("when the server knows nothing, or its last call broke off", () => {
  it("a server that has just started fetches only what differs, and finds what was deleted", async () => {
    write("src/a.ts", "changed");
    write("new.ts", "new");
    fs.rmSync(at("README.md"));
    fs.rmSync(at("src/util"), { recursive: true });
    await new WorkspaceCopy(here, remote).pull();
    inStep();
    expect(calls).toEqual(["list", "pack new.ts src/a.ts"]);
  });

  it("a push is not fetched back", async () => {
    const copy = new WorkspaceCopy(here, remote);
    await copy.pull();
    await copy.push([change("src/a.ts", "saved"), change("deep/er/new.ts", "saved")]);
    fs.writeFileSync(path.join(here, "src/a.ts"), "saved");
    fs.mkdirSync(path.join(here, "deep/er"), { recursive: true });
    fs.writeFileSync(path.join(here, "deep/er/new.ts"), "saved");
    calls = [];
    await copy.pull();
    expect(calls).toEqual(["list"]);
    inStep();
  });

  it("files that were pushed and then deleted in the sandbox go here too, with their folder", async () => {
    const copy = new WorkspaceCopy(here, remote);
    await copy.pull();
    await copy.push([change("deep/er/new.ts", "saved")]);
    fs.mkdirSync(path.join(here, "deep/er"), { recursive: true });
    fs.writeFileSync(path.join(here, "deep/er/new.ts"), "saved");
    fs.rmSync(at("deep"), { recursive: true });
    await copy.pull();
    inStep();
  });

  it("a push that arrived but was never written here is fetched", async () => {
    const copy = new WorkspaceCopy(here, remote);
    await copy.pull();
    fail = { putAfter: true };
    await expect(copy.push([change("src/a.ts", "saved")])).rejects.toThrow("lost");
    await copy.pull();
    expect(fs.readFileSync(path.join(here, "src/a.ts"), "utf8")).toBe("saved");
    inStep();
  });

  it("a push that did not arrive leaves both sides as they were", async () => {
    const copy = new WorkspaceCopy(here, remote);
    await copy.pull();
    fail = { putBefore: true };
    await expect(copy.push([change("src/a.ts", "saved"), change("new.ts", "x")])).rejects.toThrow("lost");
    await copy.pull();
    expect(fs.readFileSync(path.join(here, "src/a.ts"), "utf8")).toBe("a");
    inStep();
  });

  it("a pull that breaks off changes nothing here, and the next one brings everything", async () => {
    const copy = new WorkspaceCopy(here, remote);
    await copy.pull();
    const before = look(here);
    write("src/a.ts", "changed");
    fs.rmSync(at("README.md"));
    for (const f of [{ list: true }, { pack: true }]) {
      fail = f;
      await expect(copy.pull()).rejects.toThrow("lost");
      expect(look(here)).toEqual(before);
    }
    fail = {};
    await copy.pull();
    inStep();
  });

  it("a disk error half way is made good by the next pull", async () => {
    const copy = new WorkspaceCopy(here, remote);
    await copy.pull();
    write("new.ts", "new");
    write("src/a.ts", "changed");
    fs.chmodSync(path.join(here, "src"), 0o555);
    await expect(copy.pull()).rejects.toThrow(/EACCES/);
    fs.chmodSync(path.join(here, "src"), 0o755);
    await copy.pull();
    inStep();
  });

  it("a change that was half written here and then undone in the sandbox is undone here too", async () => {
    const copy = new WorkspaceCopy(here, remote);
    await copy.pull();
    write("README.md", "changed");
    write("src/a.ts", "changed");
    fs.chmodSync(path.join(here, "src"), 0o555);
    await expect(copy.pull()).rejects.toThrow(/EACCES/);
    fs.chmodSync(path.join(here, "src"), 0o755);
    write("README.md", "read me");
    write("src/a.ts", "a");
    await copy.pull();
    inStep();
  });
});

describe("limits", () => {
  const refused = async (message: RegExp) => {
    const before = look(here);
    const copy = new WorkspaceCopy(here, remote, limits);
    const e = await copy.pull().then(() => null, (x) => x);
    expect(e).toBeInstanceOf(UnusableFiles);
    expect(e.message).toMatch(message);
    expect(e.message).not.toContain(tmp);
    expect(look(here)).toEqual(before);
    return copy;
  };

  it("one file too large, without reading it, and it works again once the file is gone", async () => {
    write("big.bin", "");
    fs.truncateSync(at("big.bin"), 200 * 1024 ** 3); // takes no space, but would take minutes to read
    const copy = await refused(/"big\.bin" is larger than 10 MB, the most one file may have\. Delete/);
    fs.rmSync(at("big.bin"));
    await copy.pull();
    inStep();
  });

  it("too much together", async () => {
    for (let i = 0; i < 6; i++) write(`part${i}`, Buffer.alloc(9 * 1024 * 1024, i));
    await refused(/larger than 50 MB together/);
    // Past the limit nothing more is read, or 5,000 large files would keep the sandbox busy.
    const lines = run("list").toString().split("\n").filter((l) => l.includes('"part'));
    expect(lines.filter((l) => l.includes('"hash":null'))).toHaveLength(1);
  });

  it("too many files and folders", async () => {
    for (let i = 0; i < 5001; i++) fs.writeFileSync(at(`n${i}`), "");
    await refused(/more than 5,000 files and folders/);
  });

  it("exactly at the limits is fine", async () => {
    limits = { fileBytes: 7, totalBytes: 16, entries: 6 }; // README.md 7, a 1, b 1, run.sh 7
    await new WorkspaceCopy(here, remote, limits).pull();
    limits = { fileBytes: 7, totalBytes: 15, entries: 6 };
    await refused(/15 bytes together/);
    limits = { fileBytes: 7, totalBytes: 16, entries: 5 };
    await refused(/more than 5 files/);
    limits = { fileBytes: 6, totalBytes: 16, entries: 6 };
    await refused(/larger than 6 bytes/);
  });

  it("a file that grows between the two calls", async () => {
    limits = { fileBytes: 20, totalBytes: 40, entries: 100 };
    const copy = new WorkspaceCopy(here, remote, limits);
    await copy.pull();
    const before = look(here);
    write("src/a.ts", "a2");
    between = () => write("src/a.ts", "x".repeat(21));
    await expect(copy.pull()).rejects.toThrow(/larger than 20 bytes/);
    write("src/a.ts", "a2");
    write("c", "c");
    between = () => { write("src/a.ts", "x".repeat(19)); write("c", "x".repeat(19)); };
    await expect(copy.pull()).rejects.toThrow(/larger than 40 bytes together/);
    expect(look(here)).toEqual(before);
  });

  it("a file that cannot be read, and names that cannot be kept", async () => {
    write("secret", "x");
    fs.chmodSync(at("secret"), 0);
    await refused(/"secret" cannot be read\. Correct its permissions/);
    fs.rmSync(at("secret"));
    write("back\\slash", "x");
    await refused(/The name "back\\slash" cannot be used/);
  });
});

describe("a sandbox that lies", () => {
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const dir = (p: unknown) => ({ path: p, type: "dir" });
  const link = (p: unknown, target: unknown) => ({ path: p, type: "link", target });
  const file = (p: unknown, content = "PWNED", over: object = {}) => ({ path: p, type: "file", size: content.length, hash: hash(content), exec: false, ...over });
  const listing = (...o: unknown[]) => Buffer.from([...o, { end: o.length }].map((x) => JSON.stringify(x) + "\n").join(""));
  const packed = (...f: [unknown, string][]) => Buffer.from(f.map(([p, c]) => `${JSON.stringify({ path: p, size: c.length, exec: false })}\n${c}`).join("") + `{"end":${f.length}}\n`);

  /** Pull made-up answers. Nothing but the copy may change, and the copy only when all is well. */
  async function pull(list: Buffer, archive: Buffer | ((paths: string[]) => Buffer) = (paths) => packed(...paths.map((p): [string, string] => [p, "PWNED"]))) {
    const outside = () => { const l = look(tmp); return Object.fromEntries(Object.entries(l).filter(([k]) => !k.startsWith("round/here/"))); };
    const [before, copyBefore] = [outside(), look(here)];
    const liar: RemoteFiles = { list: async () => list, pack: async (p) => (typeof archive === "function" ? archive(p) : archive), put: async () => {} };
    const error = await new WorkspaceCopy(here, liar).pull().then(() => null, (e) => e);
    expect(outside()).toEqual(before);
    if (error) {
      expect(error).toBeInstanceOf(SandboxError);
      expect(look(here)).toEqual(copyBefore);
    }
    return error;
  }

  beforeEach(() => {
    fs.mkdirSync(path.join(tmp, "victim"));
    fs.writeFileSync(path.join(tmp, "victim/v.txt"), "untouched");
    fs.writeFileSync(path.join(tmp, "round/x"), "untouched");
  });

  it.each([
    "..", "../x", "../../victim/v.txt", "src/../../x", "/etc/passwd", "/", "", ".", "./x", "src//x", "src/", "a\0b", "..\\x", "C:\\x", "\ud800",
    "node_modules", ".git", ".lab/x", "src/node_modules", "x".repeat(501), 7, null, ["a"], { a: 1 },
  ])("the path %j is refused", async (p) => {
    for (const e of [dir(p), file(p), link(p, "x")]) expect(await pull(listing(dir("src"), dir("node"), e))).toBeInstanceOf(UnusableFiles);
  });

  it.each<[string, Buffer]>([
    ["a file under a link", listing(link("v", "../../victim"), file("v/v.txt"))],
    ["a file under a file", listing(file("v"), file("v/v.txt"))],
    ["a file whose folder is not listed", listing(file("v/v.txt"))],
    ["a file before its folder", listing(file("v/v.txt"), dir("v"))],
    ["one path twice", listing(file("v"), file("v"))],
    ["one path as a folder and as a link", listing(dir("v"), link("v", "../../victim"), file("v/v.txt"))],
    ["two names that are one on some computers", listing(file("Read"), file("rEAD"))],
    ["two spellings of one accent", listing(file("\u00e9"), file("e\u0301"))],
    ["an unknown kind", listing({ path: "d", type: "device" })],
    ["no kind", listing({ path: "d" })],
    ["a negative size", listing(file("a", "x", { size: -1 }))],
    ["a size that is no number", listing(file("a", "x", { size: "9" }))],
    ["a huge size", listing(file("a", "x", { size: 1e300 }))],
    ["no hash", listing(file("a", "x", { hash: null }))],
    ["a hash that is a path", listing(file("a", "x", { hash: "../../../x" }))],
    ["a link without a target", listing(link("a", ""))],
    ["a link target with a zero byte", listing(link("a", "x\0y"))],
    ["a link target without end", listing(link("a", "x".repeat(5000)))],
    ["a wrong count", Buffer.from(`${JSON.stringify(dir("a"))}\n{"end":5}\n`)],
    ["lines that are no objects", Buffer.from('[]\n{"end":1}\n')],
    ["text that is no JSON", Buffer.from("hello\n{\"end\":1}\n")],
    ["bytes that are no text", Buffer.concat([Buffer.from([0xff, 0xfe, 10]), Buffer.from('{"end":1}\n')])],
    ["more than any listing has", Buffer.alloc(maxListingBytes(WORKSPACE_LIMITS) + 1, "a")],
  ])("a listing with %s is refused", async (_name, list) => {
    expect(await pull(list)).toBeInstanceOf(UnusableFiles);
  });

  it.each<[string, Buffer | ((p: string[]) => Buffer)]>([
    ["a file that was not asked for", packed(["a", "PWNED"], ["../../victim/v.txt", "PWNED"])],
    ["another file instead", packed(["README.md", "PWNED"])],
    ["one file twice", packed(["a", "PWNED"], ["a", "PWNED"])],
    ["a file missing", packed()],
    ["something after its end", Buffer.concat([packed(["a", "PWNED"]), Buffer.from("more")])],
    ["a size beyond the limit", Buffer.from('{"path":"a","size":99999999999,"exec":false}\n')],
    ["a negative size", Buffer.from('{"path":"a","size":-5,"exec":false}\n{"end":1}\n')],
    ["a line without end", Buffer.alloc(100_000, "a")],
    ["a path that is no text", packed([["a"], "PWNED"])],
  ])("an archive with %s is refused", async (_name, archive) => {
    expect(await pull(listing(file("a")), archive)).toBeInstanceOf(UnusableFiles);
  });

  it("an answer that was cut anywhere counts as a lost connection, never as a smaller workspace", async () => {
    const list = listing(dir("src"), file("src/a.ts"), file("日本"));
    for (let n = 0; n < list.length; n++) {
      const e = await pull(list.subarray(0, n));
      expect(e, `listing cut at ${n}`).toBeInstanceOf(SandboxError);
      expect(e, `listing cut at ${n}`).not.toBeInstanceOf(UnusableFiles);
    }
    const archive = packed(["src/a.ts", "PWNED"], ["日本", "PWNED"]);
    for (let n = 0; n < archive.length; n++) {
      const e = await pull(list, archive.subarray(0, n));
      expect(e, `archive cut at ${n}`).toBeInstanceOf(SandboxError);
      expect(e, `archive cut at ${n}`).not.toBeInstanceOf(UnusableFiles);
    }
  });

  it("links already in the copy are replaced, never followed", async () => {
    fs.rmSync(path.join(here, "src"), { recursive: true });
    fs.symlinkSync("../../victim", path.join(here, "src"));
    fs.rmSync(path.join(here, "README.md"));
    fs.symlinkSync("../../victim/v.txt", path.join(here, "README.md"));
    expect(await pull(listing(dir("src"), file("src/v.txt"), file("README.md")))).toBeNull();
    expect(look(here)).toEqual({ src: "dir", "src/v.txt": expect.stringMatching(/^- /), "README.md": expect.stringMatching(/^- /) });
  });

  it("deleting everything deletes only the copy", async () => {
    fs.symlinkSync("../../victim", path.join(here, "v"));
    expect(await pull(listing())).toBeNull();
    expect(look(here)).toEqual({});
  });

  it("a link to outside is kept as a link, with nothing read or written through it", async () => {
    expect(await pull(listing(link("v", "../../victim"), link("p", "/etc/passwd")))).toBeNull();
    expect(look(here)).toEqual({ v: "-> ../../victim", p: "-> /etc/passwd" });
    // Later it is a folder with a file of the same name as one outside.
    expect(await pull(listing(dir("v"), file("v/v.txt")))).toBeNull();
    expect(look(here)).toMatchObject({ v: "dir", "v/v.txt": expect.stringMatching(/^- /) });
  });

  it("a content that is not what was listed is kept as what it is", async () => {
    expect(await pull(listing(file("a", "honest")), packed(["a", "PWNED"]))).toBeNull();
    expect(fs.readFileSync(path.join(here, "a"), "utf8")).toBe("PWNED");
  });
});

describe("putting files into the sandbox", () => {
  const unpack = (bytes: Buffer) => execFileSync(process.execPath, [PROGRAM, "unpack", there], { input: bytes, stdio: "pipe" });
  const put = (...entries: Packed[]) => unpack(archiveOf(entries));
  const file = (p: string, text: string, exec = false): Packed => ({ path: p, type: "file", content: Buffer.from(text), exec });

  it("a whole folder arrives as it is", () => {
    fs.mkdirSync(path.join(here, "a/b"), { recursive: true });
    fs.writeFileSync(path.join(here, "a/x.sh"), "echo\n", { mode: 0o755 });
    fs.writeFileSync(path.join(here, "a/é\nname"), Buffer.from([0, 10, 255]));
    fs.symlinkSync("../nowhere", path.join(here, "a/l"));
    unpack(archiveOf(readFolder(here)));
    expect(look(there)).toMatchObject(look(here));
  });

  it("replaces what is of another kind, and never writes through a link", () => {
    const outside = path.join(tmp, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "f"), "untouched");
    fs.symlinkSync(outside, at("dir"));
    fs.symlinkSync(path.join(outside, "f"), at("link"));
    fs.mkdirSync(at("was-dir/deep"), { recursive: true });
    fs.writeFileSync(at("was-file"), "x");
    put(file("dir/f", "new"), file("link", "new"), file("was-dir", "new"), file("was-file/f", "new"));
    expect(fs.readdirSync(outside)).toEqual(["f"]);
    expect(fs.readFileSync(path.join(outside, "f"), "utf8")).toBe("untouched");
    for (const p of ["dir/f", "link", "was-dir", "was-file/f"]) expect(fs.readFileSync(at(p), "utf8"), p).toBe("new");
  });

  it("changes nothing when not all of it arrived", () => {
    fs.writeFileSync(at("a"), "old");
    const before = look(there);
    const whole = archiveOf([file("a", "new"), file("b", "new"), { path: "a", type: "gone" }]);
    for (const n of [0, 5, 40, whole.length - 1]) {
      expect(() => unpack(whole.subarray(0, n)), String(n)).toThrow();
      expect(look(there)).toEqual(before);
    }
  });

  it("deletes files and folders, and does not mind what is not there", () => {
    fs.mkdirSync(at("d/e"), { recursive: true });
    put({ path: "d", type: "gone" }, { path: "never/was", type: "gone" });
    expect(fs.existsSync(at("d"))).toBe(false);
  });
});
