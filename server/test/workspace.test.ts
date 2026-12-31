import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  checkWorkspaceWrite, lookInWorkspace, placeFolder, placeInWorkspace, placeLink, removeFromWorkspace, readTree, readWorkspaceFile, resolveInside, versionOf, writeWorkspaceFile } from "../src/workspace.js";

let base: string, ws: string, outside: string;

beforeAll(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-ws-")));
  ws = path.join(base, "workspace");
  outside = path.join(base, "outside");
  fs.mkdirSync(path.join(ws, "src"), { recursive: true });
  fs.mkdirSync(path.join(ws, "node_modules", "x"), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(ws, "src", "a.ts"), "inside");
  fs.writeFileSync(path.join(ws, "node_modules", "x", "i.js"), "dep");
  fs.mkdirSync(path.join(ws, "src", "__pycache__"));
  fs.writeFileSync(path.join(ws, "src", "__pycache__", "a.cpython-311.pyc"), "compiled");
  fs.mkdirSync(path.join(ws, "target", "classes"), { recursive: true });
  fs.writeFileSync(path.join(ws, "target", "classes", "App.class"), "compiled");
  fs.mkdirSync(path.join(ws, ".pytest_cache"));
  fs.writeFileSync(path.join(ws, ".pytest_cache", "README.md"), "cache");
  fs.writeFileSync(path.join(outside, "secret.txt"), "SECRET");
  fs.symlinkSync(path.join(outside, "secret.txt"), path.join(ws, "link.txt"));
  fs.symlinkSync(outside, path.join(ws, "linkdir"));
  fs.symlinkSync(path.join(base, "does-not-exist"), path.join(ws, "dangling"));
  fs.symlinkSync(path.join(ws, "src", "a.ts"), path.join(ws, "inner-link.ts"));
});

const rejected = (p: unknown) => expect(() => resolveInside(ws, p)).toThrow(/outside|relative|required|editable/);

describe("path guard", () => {
  it("allows paths inside the workspace", () => {
    expect(resolveInside(ws, "src/a.ts")).toBe(path.join(ws, "src", "a.ts"));
    expect(resolveInside(ws, "./src/../src/a.ts")).toBe(path.join(ws, "src", "a.ts"));
  });
  it("allows a new file in a new folder", () => {
    expect(resolveInside(ws, "src/new/deep/file.ts")).toBe(path.join(ws, "src", "new", "deep", "file.ts"));
  });
  it("allows a link that stays inside the workspace", () => {
    expect(readWorkspaceFile(ws, "inner-link.ts").content).toBe("inside");
  });
  it("rejects .. traversal", () => {
    rejected("../outside/secret.txt");
    rejected("../../etc/passwd");
    rejected("src/../../outside/secret.txt");
  });
  it("rejects absolute and home paths", () => {
    rejected("/etc/passwd");
    rejected(path.join(outside, "secret.txt"));
    rejected("~/.ssh/id_rsa");
    rejected("C:\\Windows\\system.ini");
  });
  it("rejects a link to a file outside", () => {
    rejected("link.txt");
    expect(() => readWorkspaceFile(ws, "link.txt")).toThrow();
  });
  it("rejects a path through a linked folder, for reads and new files", () => {
    rejected("linkdir/secret.txt");
    rejected("linkdir/new-file.txt");
  });
  it("rejects a dangling link, so a write cannot create its target", () => {
    rejected("dangling");
    expect(() => writeWorkspaceFile(ws, "dangling", "x")).toThrow();
    expect(fs.existsSync(path.join(base, "does-not-exist"))).toBe(false);
  });
  it("rejects empty, non-string, null-byte paths and the root itself", () => {
    rejected("");
    rejected(undefined);
    rejected(["src/a.ts"]);
    rejected("src/a.ts\0.txt");
    rejected(".");
  });
  it("rejects dependency and tool folders", () => {
    rejected("node_modules/x/i.js");
    rejected(".git/config");
    rejected("src/__pycache__/a.cpython-311.pyc");
    rejected("target/classes/App.class");
    rejected(".pytest_cache/README.md");
  });
  it("never returns outside content or writes outside", () => {
    for (const p of ["../outside/secret.txt", "link.txt", "linkdir/secret.txt"]) {
      expect(() => readWorkspaceFile(ws, p)).toThrow();
      expect(() => writeWorkspaceFile(ws, p, "PWNED")).toThrow();
    }
    expect(fs.readFileSync(path.join(outside, "secret.txt"), "utf8")).toBe("SECRET");
    expect(fs.readdirSync(outside)).toEqual(["secret.txt"]);
  });
});

describe("files", () => {
  it("saves then reads", () => {
    writeWorkspaceFile(ws, "src/a.ts", "changed");
    expect(readWorkspaceFile(ws, "src/a.ts").content).toBe("changed");
  });
  it("creates a file in a folder that does not exist", () => {
    writeWorkspaceFile(ws, "src/util/new.ts", "export {}");
    expect(readWorkspaceFile(ws, "src/util/new.ts").content).toBe("export {}");
  });
  it("reports a missing file as not found", () => {
    expect(() => readWorkspaceFile(ws, "src/nope.ts")).toThrow(/not found/);
  });
  it("refuses to read or overwrite a folder", () => {
    expect(() => readWorkspaceFile(ws, "src")).toThrow(/not a file/);
    expect(() => writeWorkspaceFile(ws, "src", "x")).toThrow(/not a file/);
  });
  it("requires string content", () => {
    expect(() => writeWorkspaceFile(ws, "src/a.ts", { a: 1 })).toThrow(/string/);
  });
});

describe("stale saves", () => {
  const f = "src/stale.ts";
  it("saves when the file is unchanged since it was read", () => {
    writeWorkspaceFile(ws, f, "v1");
    const { version } = readWorkspaceFile(ws, f);
    const r = writeWorkspaceFile(ws, f, "v2", { baseVersion: version });
    expect(r).toEqual({ version: versionOf("v2"), overwroteChange: false });
  });
  it("refuses when the file changed on disk, and reports the current version", () => {
    const { version } = readWorkspaceFile(ws, f);
    fs.writeFileSync(path.join(ws, f), "changed in the terminal");
    try {
      writeWorkspaceFile(ws, f, "my edit", { baseVersion: version });
      expect.unreachable();
    } catch (e: any) {
      expect(e.status).toBe(409);
      expect(e.message).toMatch(/changed on disk/);
      expect(e.extra).toEqual({ conflict: true, currentVersion: versionOf("changed in the terminal") });
    }
    expect(readWorkspaceFile(ws, f).content).toBe("changed in the terminal");
  });
  it("overwrites when forced, and says it did", () => {
    const r = writeWorkspaceFile(ws, f, "my edit", { baseVersion: "0000000000000000", force: true });
    expect(r.overwroteChange).toBe(true);
    expect(readWorkspaceFile(ws, f).content).toBe("my edit");
  });
  it("refuses a new file that already exists, and a save to a file deleted on disk", () => {
    expect(() => writeWorkspaceFile(ws, f, "x", { baseVersion: null })).toThrow(/changed on disk/);
    const { version } = readWorkspaceFile(ws, f);
    fs.rmSync(path.join(ws, f));
    expect(() => writeWorkspaceFile(ws, f, "x", { baseVersion: version })).toThrow(/deleted on disk/);
    expect(writeWorkspaceFile(ws, "src/brand-new.ts", "x", { baseVersion: null }).overwroteChange).toBe(false);
  });
  it("does not check when no base version is sent", () => {
    fs.writeFileSync(path.join(ws, "src/a.ts"), "changed elsewhere");
    expect(writeWorkspaceFile(ws, "src/a.ts", "plain save").overwroteChange).toBe(false);
  });
});

describe("tree", () => {
  it("hides dependencies and lists folders first", () => {
    const tree = readTree(ws);
    const names = tree.map((n) => n.name);
    expect(names).not.toContain("node_modules");
    expect(names).not.toContain(".pytest_cache");
    expect(JSON.stringify(tree)).not.toContain("__pycache__");
    expect(JSON.stringify(tree)).not.toContain("target");
    expect(names[0]).toBe("src");
    const src = tree.find((n) => n.name === "src")!;
    expect(src.children!.map((c) => c.path)).toContain("src/util");
  });
  it("does not descend into linked folders", () => {
    const linkdir = readTree(ws).find((n) => n.name === "linkdir")!;
    expect(linkdir.type).toBe("file");
    expect(linkdir.children).toBeUndefined();
  });
});

describe("placing the lab's own files", () => {
  const fresh = () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(base, "place-")));
    const root = path.join(dir, "workspace");
    const away = path.join(dir, "away");
    fs.mkdirSync(root);
    fs.mkdirSync(away);
    fs.writeFileSync(path.join(away, "keep.txt"), "keep");
    return { root, away };
  };
  const content = Buffer.from("new");
  const read = (...p: string[]) => fs.readFileSync(path.join(...p), "utf8");

  it("makes the folders it needs and leaves nothing else behind", () => {
    const { root } = fresh();
    placeInWorkspace(root, "a/b/c.txt", content);
    expect(read(root, "a/b/c.txt")).toBe("new");
    expect(fs.readdirSync(path.join(root, "a/b"))).toEqual(["c.txt"]);
  });

  it("removes a link on the way, at any depth, and never what it points at", () => {
    for (const rel of ["a", "a/b"]) {
      const { root, away } = fresh();
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.symlinkSync(away, path.join(root, rel));
      placeInWorkspace(root, "a/b/c.txt", content);
      expect(read(root, "a/b/c.txt")).toBe("new");
      expect(fs.readdirSync(away)).toEqual(["keep.txt"]);
    }
  });

  it("replaces a link, a dangling link, a file or a folder at the path itself", () => {
    const { root, away } = fresh();
    const target = path.join(root, "c.txt");
    const before = [
      () => fs.symlinkSync(path.join(away, "keep.txt"), target),
      () => fs.symlinkSync(path.join(away, "missing.txt"), target),
      () => fs.writeFileSync(target, "old"),
      () => { fs.mkdirSync(target); fs.symlinkSync(away, path.join(target, "inner")); },
    ];
    for (const make of before) {
      make();
      placeInWorkspace(root, "c.txt", content);
      expect(fs.lstatSync(target).isFile()).toBe(true);
      expect(read(target)).toBe("new");
      fs.rmSync(target);
    }
    expect(fs.readdirSync(away)).toEqual(["keep.txt"]);
    expect(read(away, "keep.txt")).toBe("keep");
  });

  it("replaces a file where a folder should be", () => {
    const { root } = fresh();
    fs.writeFileSync(path.join(root, "a"), "old");
    placeInWorkspace(root, "a/c.txt", content);
    expect(read(root, "a/c.txt")).toBe("new");
  });

  it("refuses a path that leaves the workspace", () => {
    const { root } = fresh();
    for (const p of ["../x", "a/../../x", "/etc/x", "a//b", "./x"]) expect(() => placeInWorkspace(root, p, content)).toThrow("not a path in the workspace");
  });

  it("removes a file, a link or a folder, but nothing behind a link", () => {
    const { root, away } = fresh();
    placeInWorkspace(root, "dir/c.txt", content);
    fs.symlinkSync(away, path.join(root, "out"));
    for (const p of ["out/keep.txt", "out/keep.txt/x", "missing", "missing/x", "dir/c.txt/x"]) {
      removeFromWorkspace(root, p);
      expect(lookInWorkspace(root, p)).toBeUndefined();
    }
    expect(read(away, "keep.txt")).toBe("keep");
    removeFromWorkspace(root, "out");
    removeFromWorkspace(root, "dir");
    expect(fs.readdirSync(root)).toEqual([]);
    expect(read(away, "keep.txt")).toBe("keep");
    for (const p of ["..", "../x", "", "/", "."]) expect(() => removeFromWorkspace(root, p)).toThrow("not a path in the workspace");
  });

  it("puts folders and links in the place of anything", () => {
    const { root, away } = fresh();
    fs.symlinkSync(away, path.join(root, "a"));
    placeFolder(root, "a/b");
    expect(fs.lstatSync(path.join(root, "a")).isDirectory()).toBe(true);
    placeLink(root, "a/b", "../../anywhere");
    expect(fs.readlinkSync(path.join(root, "a/b"))).toBe("../../anywhere");
    placeLink(root, "a", away);
    placeLink(root, "a/x", "y"); // under the link: the link goes, not what it points at
    expect(fs.readdirSync(path.join(root, "a"))).toEqual(["x"]);
    expect(fs.readdirSync(away)).toEqual(["keep.txt"]);
  });
});

describe("a checked save", () => {
  it("names the file itself when the path leads through a link in the workspace", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-save-"));
    fs.mkdirSync(path.join(root, "src"));
    fs.writeFileSync(path.join(root, "src/a.ts"), "a");
    fs.symlinkSync("src", path.join(root, "again"));
    fs.symlinkSync("src/a.ts", path.join(root, "a.ts"));
    const target = (p: string) => checkWorkspaceWrite(root, p, "x").path;
    expect(["src/a.ts", "again/a.ts", "a.ts", "again/new/b.ts", "c.ts"].map(target)).toEqual(["src/a.ts", "src/a.ts", "src/a.ts", "src/new/b.ts", "c.ts"]);
    fs.rmSync(root, { recursive: true });
  });

  it("is no conflict when the file already holds this very text", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-save-"));
    fs.writeFileSync(path.join(root, "a"), "mine");
    expect(writeWorkspaceFile(root, "a", "mine", { baseVersion: versionOf("older") })).toEqual({ version: versionOf("mine"), overwroteChange: false });
    expect(() => writeWorkspaceFile(root, "a", "other", { baseVersion: versionOf("older") })).toThrow(/changed on disk/);
    fs.rmSync(root, { recursive: true });
  });
});

it("a link that leads outside through another link is refused, also where a file inside looks like its target", () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-links-")));
  const root = path.join(base, "ws");
  fs.mkdirSync(path.join(root, "d"), { recursive: true });
  fs.writeFileSync(path.join(base, "secret.txt"), "secret");
  fs.symlinkSync("..", path.join(root, "d/up"));
  // The way there: d/up is the workspace, and its ".." is outside. Shortened as text, it is "d/secret.txt".
  fs.symlinkSync("d/up/../secret.txt", path.join(root, "file"));
  fs.symlinkSync("d/up/..", path.join(root, "folder"));
  for (const decoy of ["secret.txt", "d/secret.txt"]) fs.writeFileSync(path.join(root, decoy), "decoy");
  try {
    for (const p of ["file", "folder/secret.txt", "folder/new.txt"]) {
      expect(() => readWorkspaceFile(root, p), p).toThrow("outside the workspace");
      expect(() => writeWorkspaceFile(root, p, "x", { force: true }), p).toThrow("outside the workspace");
    }
    expect(fs.readFileSync(path.join(base, "secret.txt"), "utf8")).toBe("secret");
    expect(fs.readdirSync(base).sort()).toEqual(["secret.txt", "ws"]);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
