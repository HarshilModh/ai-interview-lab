import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ASSISTANT_LIMITS as L } from "../src/config.js";
import { createTools, listFilesTool, readFileTool, searchTool, walkWorkspace } from "../src/assistant/tools.js";

function write(root: string, rel: string, content: string | Buffer) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/** A small repository with the folders the tools must never show. */
function workspace(): string {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-tools-")));
  const ws = path.join(base, "workspace");
  write(ws, "README.md", "# Watchlist\nA service for movie watchlists.\n");
  write(ws, "src/app.ts", "export function addItem() {\n  return 'Watchlist';\n}\n");
  write(ws, "src/routes/lists.ts", "// TODO: paging\nconst pageSize = 20;\n");
  write(ws, "tests/lists.test.ts", "describe('lists', () => {});\n");
  write(ws, "node_modules/pkg/index.js", "module.exports = 'Watchlist in node_modules';\n");
  write(ws, ".git/config", "[core] Watchlist\n");
  write(ws, ".lab/state.json", '{"Watchlist": true}\n');
  write(ws, "src/__pycache__/app.cpython-311.pyc", "Watchlist compiled\n");
  write(ws, "target/classes/App.class", "Watchlist compiled\n");
  write(ws, ".pytest_cache/v/cache/lastfailed", '{"Watchlist": true}\n');
  write(ws, ".env", "PORT=3000\n");
  return ws;
}

describe("read_file", () => {
  it("reads a normal file", () => {
    const ws = workspace();
    expect(readFileTool(ws, { path: "src/app.ts" })).toEqual({
      path: "src/app.ts",
      content: "export function addItem() {\n  return 'Watchlist';\n}\n",
    });
    expect(readFileTool(ws, { path: "./README.md" })).toMatchObject({ path: "README.md" });
  });

  it("cuts a large file and says so", () => {
    const ws = workspace();
    write(ws, "big.txt", "a".repeat(L.readChars + 5_000));
    const r = readFileTool(ws, { path: "big.txt" });
    expect("content" in r && r.content.length).toBe(L.readChars);
    expect(r).toMatchObject({ truncated: true });
    expect("note" in r && r.note).toMatch(/rest was left out/);
  });

  it("cuts a very large file without reading all of it", () => {
    const ws = workspace();
    write(ws, "huge.txt", "b".repeat(3 * 1024 * 1024));
    const r = readFileTool(ws, { path: "huge.txt" });
    expect(r).toMatchObject({ truncated: true });
    expect("content" in r && r.content.length).toBe(L.readChars);
  });

  it("refuses a binary file", () => {
    const ws = workspace();
    write(ws, "logo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));
    expect(readFileTool(ws, { path: "logo.png" })).toEqual({ error: "logo.png is a binary file and cannot be shown" });
  });

  it("refuses a folder and reports a missing file", () => {
    const ws = workspace();
    expect(readFileTool(ws, { path: "src" })).toEqual({ error: "src is a folder; use list_files to see what it contains" });
    expect(readFileTool(ws, { path: "src/nope.ts" })).toEqual({ error: "file not found: src/nope.ts" });
  });

  it("returns errors instead of throwing for bad input", () => {
    const ws = workspace();
    expect(readFileTool(ws, {})).toEqual({ error: "a path is required" });
    expect(readFileTool(ws, { path: 42 })).toEqual({ error: "a path is required" });
    expect(readFileTool(ws, { path: "/etc/hosts" })).toEqual({ error: "paths must be relative to the repository root" });
  });

  it("never reads hidden folders, in any letter case", () => {
    const ws = workspace();
    for (const p of ["node_modules/pkg/index.js", ".git/config", ".lab/state.json", "NODE_MODULES/pkg/index.js", ".GIT/config", "src/../.lab/state.json",
      "src/__pycache__/app.cpython-311.pyc", ".pytest_cache/v/cache/lastfailed", "src/__PYCACHE__/app.cpython-311.pyc",
      "target/classes/App.class", "module/target/classes/App.class"]) {
      expect(readFileTool(ws, { path: p })).toEqual({ error: "that path is not part of the repository" });
    }
  });
});

describe("the workspace walk", () => {
  it("lists regular files in a stable order, skipping hidden folders and links", () => {
    const ws = workspace();
    fs.symlinkSync(path.join(ws, "src"), path.join(ws, "src-link"));
    fs.symlinkSync(path.join(ws, "README.md"), path.join(ws, "readme-link.md"));
    const { files, truncated } = walkWorkspace(ws);
    expect(truncated).toBe(false);
    expect(files.map((f) => f.rel)).toEqual([".env", "README.md", "src/app.ts", "src/routes/lists.ts", "tests/lists.test.ts"]);
  });
});

describe("search", () => {
  it("finds matching lines with file and line number", async () => {
    const ws = workspace();
    const r = await searchTool(ws, { pattern: "Watch\\w+" });
    expect(r).toEqual({
      matches: [
        { path: "README.md", line: 1, text: "# Watchlist" },
        { path: "src/app.ts", line: 2, text: "  return 'Watchlist';" },
      ],
    });
  });

  it("folds case only when asked", async () => {
    const ws = workspace();
    expect(await searchTool(ws, { pattern: "watchlist" })).toMatchObject({
      matches: [{ path: "README.md", line: 2, text: "A service for movie watchlists." }],
    });
    const folded = await searchTool(ws, { pattern: "watchlist", ignoreCase: true });
    expect("matches" in folded && folded.matches.map((m) => `${m.path}:${m.line}`)).toEqual(["README.md:1", "README.md:2", "src/app.ts:2"]);
  });

  it("searches an invalid pattern as plain text", async () => {
    const ws = workspace();
    write(ws, "src/odd.ts", "call(foo(\n");
    const r = await searchTool(ws, { pattern: "foo(" });
    expect(r).toMatchObject({ matches: [{ path: "src/odd.ts", line: 1, text: "call(foo(" }] });
    expect("note" in r && r.note).toMatch(/plain text/);
  });

  it("stops at the match limit and cuts long lines", async () => {
    const ws = workspace();
    write(ws, "many.txt", Array.from({ length: L.searchMatches + 50 }, (_, i) => `hit ${i}`).join("\n"));
    write(ws, "long.txt", "needle " + "x".repeat(1000));
    const many = await searchTool(ws, { pattern: "^hit" });
    expect("matches" in many && many.matches.length).toBe(L.searchMatches);
    expect(many).toMatchObject({ truncated: true });
    const long = await searchTool(ws, { pattern: "needle" });
    expect("matches" in long && long.matches[0].text.length).toBeLessThan(L.searchLineChars + 20);
    expect("matches" in long && long.matches[0].text).toMatch(/\[line cut\]$/);
  });

  it("searches a folder or a file, and refuses a folder outside the workspace", async () => {
    const ws = workspace();
    const inRoutes = await searchTool(ws, { pattern: "pag", path: "src/routes" });
    expect("matches" in inRoutes && inRoutes.matches.map((m) => `${m.path}:${m.line}`)).toEqual(["src/routes/lists.ts:1", "src/routes/lists.ts:2"]);
    const outside = await searchTool(ws, { pattern: "Watchlist", path: "src/routes" });
    expect(outside).toEqual({ matches: [], note: "No matches." });
    const inFile = await searchTool(ws, { pattern: "Watchlist", path: "src/app.ts" });
    expect("matches" in inFile && inFile.matches).toHaveLength(1);
    expect(await searchTool(ws, { pattern: "x", path: ".." })).toEqual({ error: "that path is not part of the repository" });
    expect(await searchTool(ws, { pattern: "x", path: "/tmp" })).toEqual({ error: "paths must be relative to the repository root" });
    expect(await searchTool(ws, { pattern: "x", path: "node_modules" })).toEqual({ error: "that path is not part of the repository" });
  });

  it("skips binary files and refuses an over-long pattern", async () => {
    const ws = workspace();
    write(ws, "data.bin", Buffer.concat([Buffer.from("Watchlist"), Buffer.from([0, 1, 2])]));
    const r = await searchTool(ws, { pattern: "Watchlist" });
    expect("matches" in r && r.matches.map((m) => m.path)).not.toContain("data.bin");
    expect(await searchTool(ws, { pattern: "a".repeat(L.searchPatternChars + 1) })).toMatchObject({ error: expect.stringMatching(/longer than/) });
  });

  it("stops a pattern that backtracks badly without stalling the server", async () => {
    const ws = workspace();
    write(ws, "evil.txt", "a".repeat(40) + "!\n");
    let ticks = 0;
    const timer = setInterval(() => ticks++, 20);
    const started = Date.now();
    const r = await searchTool(ws, { pattern: "^(a+)+$" }, { timeoutMs: 400 });
    clearInterval(timer);
    expect(r).toEqual({ error: "the search took too long; try a simpler or more specific pattern" });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(ticks).toBeGreaterThan(5); // the event loop kept running
  });

  it("stops when the turn is aborted", async () => {
    const ws = workspace();
    write(ws, "evil.txt", "a".repeat(40) + "!\n");
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    expect(await searchTool(ws, { pattern: "^(a+)+$" }, { signal: controller.signal })).toEqual({ error: "the search was stopped" });
  });
});

describe("list_files", () => {
  it("lists workspace files only; hidden folders never appear", () => {
    const ws = workspace();
    const r = listFilesTool(ws, { pattern: "**/*" });
    expect(r).toEqual({ paths: [".env", "README.md", "src/app.ts", "src/routes/lists.ts", "tests/lists.test.ts"] });
    const all = JSON.stringify([listFilesTool(ws, { pattern: "**" }), listFilesTool(ws, { pattern: "**/.*/**" }), listFilesTool(ws, { pattern: "node_modules/**" })]);
    for (const hidden of ["node_modules", ".git", ".lab", "__pycache__", ".pytest_cache", "target"]) expect(all).not.toContain(hidden);
  });

  it("matches a narrower pattern", () => {
    const ws = workspace();
    expect(listFilesTool(ws, { pattern: "src/**/*.ts" })).toEqual({ paths: ["src/app.ts", "src/routes/lists.ts"] });
    expect(listFilesTool(ws, { pattern: "*.md" })).toEqual({ paths: ["README.md"] });
    expect(listFilesTool(ws, { pattern: "*.py" })).toEqual({ paths: [], note: "No files match." });
  });

  it("stops at the path limit and says so", () => {
    const ws = workspace();
    for (let i = 0; i < L.listPaths + 20; i++) write(ws, `gen/f${String(i).padStart(4, "0")}.txt`, "x");
    const r = listFilesTool(ws, { pattern: "gen/*" });
    expect("paths" in r && r.paths).toHaveLength(L.listPaths);
    expect(r).toMatchObject({ truncated: true, note: expect.stringMatching(/first 300 of 320/) });
  });

  it("refuses patterns that point outside the workspace", () => {
    const ws = workspace();
    for (const pattern of ["../**", "/etc/*", "~/*", "src/../../*", ""]) {
      expect(listFilesTool(ws, { pattern })).toHaveProperty("error");
    }
  });
});

describe("the tool set", () => {
  it("offers exactly three read-only tools", () => {
    const tools = createTools(workspace());
    expect(Object.keys(tools).sort()).toEqual(["list_files", "read_file", "search"]);
  });

  it("runs each tool through its execute function", async () => {
    const ws = workspace();
    const tools = createTools(ws);
    const opts = { toolCallId: "t1", messages: [], abortSignal: new AbortController().signal } as never;
    expect(await tools.read_file.execute!({ path: "README.md" }, opts)).toMatchObject({ path: "README.md" });
    expect(await tools.list_files.execute!({ pattern: "*.md" }, opts)).toEqual({ paths: ["README.md"] });
    expect(await tools.search.execute!({ pattern: "pageSize" }, opts)).toMatchObject({ matches: [{ path: "src/routes/lists.ts", line: 2 }] });
  });
});
