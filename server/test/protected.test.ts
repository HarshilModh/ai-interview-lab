import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildStaging, diffProtected, diffTrees, listFiles } from "../src/protected.js";

const GLOBS = ["tests/**", "jest.config.js", "package.json"];
let base: string, baseline: string, ws: string, dest: string;
const write = (root: string, rel: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
};
const read = (root: string, rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-prot-")));
  baseline = path.join(base, "baseline");
  ws = path.join(base, "workspace");
  dest = path.join(base, "work");
  for (const root of [baseline, ws]) {
    write(root, "src/app.ts", "app");
    write(root, "tests/a.test.ts", "original a");
    write(root, "tests/b.test.ts", "original b");
    write(root, "jest.config.js", "original config");
    write(root, "package.json", "{}");
    write(root, "README.md", "readme");
  }
});

describe("protected differences", () => {
  it("reports nothing when nothing protected changed", () => {
    write(ws, "src/app.ts", "fixed");
    expect(diffProtected(baseline, ws, GLOBS)).toEqual([]);
  });
  it("reports modified, deleted and added protected files, including nested ones", () => {
    write(ws, "tests/a.test.ts", "always passes");
    fs.rmSync(path.join(ws, "tests/b.test.ts"));
    write(ws, "tests/deep/extra.test.ts", "mine");
    write(ws, "jest.config.js", "skip everything");
    expect(diffProtected(baseline, ws, GLOBS)).toEqual([
      { path: "jest.config.js", change: "modified" },
      { path: "tests/a.test.ts", change: "modified" },
      { path: "tests/b.test.ts", change: "deleted" },
      { path: "tests/deep/extra.test.ts", change: "added" },
    ]);
  });
  it("ignores dependency folders", () => {
    write(ws, "node_modules/x/tests/y.test.ts", "dep");
    expect(listFiles(ws)).not.toContain("node_modules/x/tests/y.test.ts");
    expect(diffProtected(baseline, ws, ["**/tests/**", ...GLOBS])).toEqual([]);
  });
  it("ignores what Python, pytest and Maven write while running", () => {
    write(ws, "src/__pycache__/app.cpython-311.pyc", "compiled");
    write(ws, "tests/__pycache__/a.cpython-311-pytest-8.pyc", "compiled");
    write(ws, ".pytest_cache/v/cache/lastfailed", "{}");
    write(ws, "target/classes/App.class", "compiled");
    expect(listFiles(ws).filter((p) => /pycache|pytest_cache|target/.test(p))).toEqual([]);
    expect(diffTrees(baseline, ws)).toEqual([]);
    expect(diffProtected(baseline, ws, ["tests/**", ...GLOBS])).toEqual([]);
  });
  it("diffTrees lists every changed file for the manifest", () => {
    write(ws, "src/app.ts", "fixed");
    write(ws, "notes.md", "new");
    expect(diffTrees(baseline, ws)).toEqual([
      { path: "notes.md", change: "added" },
      { path: "src/app.ts", change: "modified" },
    ]);
  });
});

describe("staging copy", () => {
  it("takes protected paths only from the baseline and everything else from the workspace", () => {
    write(ws, "src/app.ts", "fixed"); // kept
    write(ws, "src/new.ts", "new file"); // kept
    write(ws, "tests/a.test.ts", "always passes"); // replaced by the original
    fs.rmSync(path.join(ws, "tests/b.test.ts")); // comes back
    write(ws, "tests/extra.test.ts", "mine"); // left out
    write(ws, "jest.config.js", "skip everything"); // replaced
    write(ws, "node_modules/x/index.js", "dep"); // never copied
    buildStaging(ws, baseline, GLOBS, dest);
    expect(read(dest, "src/app.ts")).toBe("fixed");
    expect(read(dest, "src/new.ts")).toBe("new file");
    expect(read(dest, "tests/a.test.ts")).toBe("original a");
    expect(read(dest, "tests/b.test.ts")).toBe("original b");
    expect(read(dest, "jest.config.js")).toBe("original config");
    expect(fs.existsSync(path.join(dest, "tests/extra.test.ts"))).toBe(false);
    expect(fs.existsSync(path.join(dest, "node_modules"))).toBe(false);
  });
  it("never takes a compiled or cached file from the workspace", () => {
    // A compiled file planted next to the source, which Python would load instead of it.
    write(ws, "src/__pycache__/app.cpython-311.pyc", "compiled from other code");
    write(ws, ".pytest_cache/v/cache/lastfailed", "{}");
    write(ws, "target/classes/App.class", "compiled from other code");
    buildStaging(ws, baseline, GLOBS, dest);
    expect(fs.existsSync(path.join(dest, "src/__pycache__"))).toBe(false);
    expect(fs.existsSync(path.join(dest, ".pytest_cache"))).toBe(false);
    expect(fs.existsSync(path.join(dest, "target"))).toBe(false);
    expect(read(dest, "src/app.ts")).toBe(read(ws, "src/app.ts"));
  });
  it("leaves the workspace exactly as the candidate left it", () => {
    write(ws, "tests/a.test.ts", "always passes");
    buildStaging(ws, baseline, GLOBS, dest);
    expect(read(ws, "tests/a.test.ts")).toBe("always passes");
  });
  it("copies links as links without following them", () => {
    write(base, "outside/secret.txt", "SECRET");
    fs.symlinkSync(path.join(base, "outside", "secret.txt"), path.join(ws, "link.txt"));
    buildStaging(ws, baseline, GLOBS, dest);
    expect(fs.lstatSync(path.join(dest, "link.txt")).isSymbolicLink()).toBe(true);
  });
  it("replaces an earlier staging folder", () => {
    write(dest, "stale.txt", "old");
    buildStaging(ws, baseline, GLOBS, dest);
    expect(fs.existsSync(path.join(dest, "stale.txt"))).toBe(false);
  });
});
