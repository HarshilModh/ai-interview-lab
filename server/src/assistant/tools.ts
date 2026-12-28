import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import picomatch from "picomatch";
import { tool } from "ai";
import { z } from "zod";
import { ASSISTANT_LIMITS as L } from "../config.js";
import { HttpError } from "../errors.js";
import { HIDDEN } from "../protected.js";
import { resolveInside } from "../workspace.js";

/**
 * THE ASSISTANT'S HANDS: THREE READ-ONLY TOOLS.
 *
 * An AI model can only produce text. To "look at the code" it has to ask us to do
 * it: "please read src/app.ts". These are the only three things we will do for it:
 *
 *   read_file   show me one file                    (readFileTool)
 *   search      find lines matching a pattern       (searchTool)
 *   list_files  which files match a glob pattern    (listFilesTool)
 *
 * There is no write, delete, run-a-command or network tool, so the assistant has no
 * way to change anything, whatever it is told or tricked into trying.
 *
 * THE MOST IMPORTANT RULE: confinement is enforced HERE, in code, never by telling
 * the model "please don't read outside the repo". Every path the model sends goes
 * through `guard()` below, which refuses anything outside the attempt's workspace
 * (../, absolute paths, ~, symbolic links that lead out) and anything hidden
 * (node_modules, .git, .lab). The attempt's meta/ and baseline/ folders and the
 * challenge's solution/, bugs/ and stages/ sit outside the workspace, so they are unreachable.
 *
 * Tools never throw. A refusal comes back as `{ error: "..." }`, which the model
 * reads like any other result, and the turn carries on.
 *
 * File layout, top to bottom: result types -> guard() -> read_file -> the workspace
 * walk (shared) -> search (runs in a worker thread) -> list_files -> createTools().
 */

// ======================================================================
// RESULT TYPES: what each tool hands back to the model.
// ======================================================================

// A refusal or failure. The model sees this text, so it is written to be understood.
export interface ToolError {
  error: string;
}

// read_file's success result. `truncated`/`note` appear only when the file was cut short.
export interface ReadResult {
  path: string;
  content: string;
  truncated?: true;
  note?: string;
}

// One matching line found by search.
export interface SearchMatch {
  path: string;
  line: number; // 1-based line number, like an editor shows
  text: string;
}

// search's success result. `note` explains anything the model should know (cut off, no matches, ...).
export interface SearchResult {
  matches: SearchMatch[];
  truncated?: true;
  note?: string;
}

// list_files's success result.
export interface ListResult {
  paths: string[];
  truncated?: true;
  note?: string;
}

// ======================================================================
// SHARED HELPERS FOR THE PATH CHECKS
// ======================================================================

// One deliberately vague message for every refusal about location. It never says
// whether the path exists, is hidden or points outside, so the model can't use the
// error text to map out what is on the machine.
const NOT_IN_REPO = "that path is not part of the repository";
// The hidden folder names (node_modules, .git, .lab) in lower case, for case-insensitive matching.
const HIDDEN_LOWER = new Set([...HIDDEN].map((h) => h.toLowerCase()));
// How many bytes at the start of a file we look at to decide whether it is binary.
const BINARY_SNIFF_BYTES = 8000;

// Windows paths use "\", our results always use "/". This makes them consistent.
const toPosix = (p: string) => p.split(path.sep).join("/");

/** Case-insensitive, because on macOS and Windows `NODE_MODULES` is `node_modules`. */
function hasHiddenPart(rel: string): boolean {
  // Split "a/b/c" into ["a","b","c"] and check whether ANY part is a hidden folder name.
  return rel.split(/[\\/]/).some((part) => HIDDEN_LOWER.has(part.toLowerCase()));
}

// Turns the error thrown by the existing path guard into the text the model sees. Two
// mistakes are worth explaining (it sent an absolute path, or sent nothing); every other
// failure gets the same vague NOT_IN_REPO so nothing is revealed.
function guardMessage(err: unknown): string {
  if (err instanceof HttpError) {
    if (err.message === "path must be relative to the workspace") return "paths must be relative to the repository root";
    if (err.message === "path is required") return "a path is required";
  }
  return NOT_IN_REPO;
}

// True for the ways of saying "the top folder" (blank, ".", "./", "/"): search treats these as "the whole repo".
const isRoot = (p: string) => p === "" || p === "." || p === "./" || p === "/";

/**
 * THE GATEKEEPER. Every tool that takes a path calls this first. (The turn also uses it
 * to check the open file's path the browser sends in current-file mode.)
 *
 * Input: whatever path string the model sent. Output: either the real absolute path
 * plus a clean repo-relative one, or `{ error }`. A path has to pass four checks:
 *   1. the existing workspace guard (resolveInside): not absolute, not ~, no `..`
 *      escaping, and symbolic links are followed so a link leading out is rejected;
 *   2. no hidden folder anywhere in the path, in any letter case;
 *   3. if the target exists, its REAL location (after following links) is still
 *      inside the workspace;
 *   4. ...and that real location is also not inside a hidden folder (this catches a
 *      harmless-looking link such as `deps` -> `node_modules`).
 */
export function guard(workspaceRoot: string, input: unknown): { abs: string; rel: string } | ToolError {
  // The model could send anything (a number, nothing, an empty string): refuse non-text up front.
  if (typeof input !== "string" || input.trim() === "") return { error: "a path is required" };
  const p = input.trim().replace(/^(\.\/)+/, ""); // "./src/a.ts" and "src/a.ts" are the same
  let abs: string;
  try {
    // Check 1.
    abs = resolveInside(workspaceRoot, p);
  } catch (err) {
    return { error: guardMessage(err) };
  }
  // The workspace's true location (links resolved). Everything below compares against it.
  const realRoot = fs.realpathSync.native(workspaceRoot);
  // The path relative to the workspace, for example "src/app.ts". This is what the model sees.
  const rel = toPosix(path.relative(fs.realpathSync(workspaceRoot), abs));
  if (hasHiddenPart(rel)) return { error: NOT_IN_REPO }; // Check 2.
  let real: string | undefined;
  try {
    real = fs.realpathSync.native(abs);
  } catch {
    /* does not exist: the caller reports that */
  }
  if (real !== undefined) {
    // Checks 3 and 4: where does the path REALLY lead once links are followed?
    const r = path.relative(realRoot, real);
    // Refuse if: it IS the workspace folder itself (r === ""), it climbs out (starts with ".."),
    // it jumped to a different drive/root (isAbsolute), or it ends up in a hidden folder.
    if (r === "" || r.startsWith("..") || path.isAbsolute(r) || hasHiddenPart(r)) return { error: NOT_IN_REPO };
  }
  // Passed every check. (A path that doesn't exist also gets here; the tool then says "not found".)
  return { abs, rel };
}

// Binary files (images, compiled code) contain zero bytes; text files essentially never do.
// If the first chunk has a zero byte we treat the whole file as binary.
function looksBinary(buf: Buffer): boolean {
  return buf.subarray(0, BINARY_SNIFF_BYTES).includes(0);
}

// ======================================================================
// TOOL 1: read_file
// ======================================================================

/**
 * read_file: pass the path through the guard, make sure it is a regular text file,
 * read at most the limit, and say so if the rest was left out. Only a bounded number
 * of bytes is ever read from disk, so a huge file can't use up memory.
 */
export function readFileTool(workspaceRoot: string, input: { path?: unknown }): ReadResult | ToolError {
  // Step 1: is this path allowed at all?
  const g = guard(workspaceRoot, input?.path);
  if ("error" in g) return g; // refused: hand the error straight back to the model
  // Step 2: what is it? A missing file, a folder and a device each get their own clear message.
  let st: fs.Stats;
  try {
    st = fs.statSync(g.abs);
  } catch {
    return { error: `file not found: ${g.rel}` };
  }
  if (st.isDirectory()) return { error: `${g.rel} is a folder; use list_files to see what it contains` };
  if (!st.isFile()) return { error: `${g.rel} is not a regular file` };

  // Step 3: read the start of the file, but never more than a fixed number of bytes.
  // Enough bytes for the character limit even if every character took four bytes.
  const maxBytes = L.readChars * 4;
  const want = Math.min(st.size, maxBytes); // small files: all of it; huge files: just the start
  const buf = Buffer.alloc(want);
  let got = 0;
  const fd = fs.openSync(g.abs, "r");
  try {
    // A single read call can return fewer bytes than asked, so keep reading until we have enough.
    while (got < want) {
      const n = fs.readSync(fd, buf, got, want - got, got);
      if (n === 0) break; // reached the end of the file
      got += n;
    }
  } finally {
    fs.closeSync(fd); // always close the file, even if reading failed
  }
  const bytes = buf.subarray(0, got);
  // Step 4: refuse binary files; their "text" would be garbage and waste the model's budget.
  if (looksBinary(bytes)) return { error: `${g.rel} is a binary file and cannot be shown` };

  // Step 5: turn the bytes into text and return it, cut to the character limit if needed.
  const text = bytes.toString("utf8");
  // Fits within the limit and we read the entire file: return it as it is.
  if (text.length <= L.readChars && st.size <= maxBytes) return { path: g.rel, content: text };
  // Otherwise return the first part and tell the model the rest was left out (so it doesn't
  // wrongly assume it has seen the whole file).
  return {
    path: g.rel,
    content: text.slice(0, L.readChars),
    truncated: true,
    note: `Only the first ${L.readChars.toLocaleString("en")} characters of ${g.rel} are shown; the rest was left out.`,
  };
}

// ======================================================================
// THE WORKSPACE WALK
// search and list_files both need "every file in the repository". This is the one
// shared way of getting that list, so both obey the same hiding and link rules.
// ======================================================================

// One file found by the walk: where it is (rel for the model, abs for reading) and its size.
export interface WalkedFile {
  rel: string;
  abs: string;
  size: number;
}

/**
 * Regular files under `start` (default: the workspace root), in a stable order.
 * Symbolic links are never followed or listed, hidden folders are skipped in any
 * letter case, and at most `walkFiles` files are returned.
 */
export function walkWorkspace(workspaceRoot: string, start?: string): { files: WalkedFile[]; truncated: boolean } {
  const root = fs.realpathSync(workspaceRoot);
  const files: WalkedFile[] = []; // the list we are building
  let truncated = false; // becomes true if we hit the file-count limit
  // `visit` looks inside one folder, and calls itself for each sub-folder (a "recursive walk").
  const visit = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return; // can't read this folder (permissions?): skip it quietly
    }
    // Sort by name so results come out in the same order every time.
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (truncated) return; // limit reached: stop everywhere
      // Skip node_modules, .git and .lab entirely (any letter case); we don't even look inside.
      if (HIDDEN_LOWER.has(e.name.toLowerCase())) continue;
      const abs = path.join(dir, e.name);
      // `isDirectory()` and `isFile()` are about the entry itself and are FALSE for a symbolic
      // link, so a link is neither visited nor listed. That is how links are never followed.
      if (e.isDirectory()) {
        visit(abs);
      } else if (e.isFile()) {
        if (files.length >= L.walkFiles) {
          truncated = true;
          return;
        }
        let size = 0;
        try {
          size = fs.lstatSync(abs).size; // lstat: describe the file itself, never follow a link
        } catch {
          continue; // vanished since we listed the folder: skip it
        }
        files.push({ rel: toPosix(path.relative(root, abs)), abs, size });
      }
      // Links, sockets and devices are skipped.
    }
  };
  // Start from the whole workspace, or from a sub-folder that search already checked with guard().
  visit(start ?? root);
  return { files, truncated };
}

// ======================================================================
// TOOL 2: search
// ======================================================================

/**
 * The code that actually scans files for a pattern, kept as a string so it can run in
 * a separate WORKER THREAD.
 *
 * Why a worker? The model supplies the regular expression, and some patterns (for
 * example `^(a+)+$`) can take practically forever on certain text. Run on the main
 * thread, one of those would freeze the whole server, including the code that is
 * meant to time it out. In a worker, the worst case is that we stop the worker after
 * a few seconds and tell the model the search took too long.
 *
 * Files are opened with O_NOFOLLOW, so if a file is swapped for a link after the walk
 * listed it, the open fails instead of following the link out of the workspace.
 */
// Note: this is ordinary JavaScript inside a string, so the comments inside it use // and
// must not contain backticks or dollar-brace sequences, which would end the string early.
const SEARCH_WORKER = `
// Get the job: the file list, the pattern and the limits, sent by runSearchWorker below.
const { parentPort, workerData } = require("node:worker_threads");
const fs = require("node:fs");
const { files, pattern, flags, maxMatches, lineChars, maxBytes, sniffBytes } = workerData;
const re = new RegExp(pattern, flags);
const matches = [];
let truncated = false;
let skippedBinary = 0;
// "outer:" is a label, so the inner loop can stop BOTH loops once we have enough matches.
outer: for (const f of files) {
  let buf;
  try {
    // Open the file read-only, and refuse to follow a symbolic link (O_NOFOLLOW).
    const fd = fs.openSync(f.abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const st = fs.fstatSync(fd);
      // Re-check on the opened file: it must still be a regular file and not too big.
      if (!st.isFile() || st.size > maxBytes) continue;
      buf = Buffer.alloc(st.size);
      let got = 0;
      while (got < st.size) { const n = fs.readSync(fd, buf, got, st.size - got, got); if (n === 0) break; got += n; }
      buf = buf.subarray(0, got);
    } finally { fs.closeSync(fd); }
  } catch { continue; } // could not open or read this file: skip it
  // Skip binary files (a zero byte near the start).
  if (buf.subarray(0, sniffBytes).includes(0)) { skippedBinary++; continue; }
  // Split into lines (handling both Unix and Windows line endings) and test each line.
  const lines = buf.toString("utf8").split(/\\r?\\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!re.test(lines[i])) continue;
    // Already have the maximum number of matches and found another: note that there are more, and stop.
    if (matches.length >= maxMatches) { truncated = true; break outer; }
    const t = lines[i];
    // Keep the match; cut very long lines so one minified file cannot flood the model.
    matches.push({ path: f.rel, line: i + 1, text: t.length > lineChars ? t.slice(0, lineChars) + " [line cut]" : t });
  }
}
// Send the answer back to the main thread. If we never get here, the main thread times us out.
parentPort.postMessage({ matches, truncated, skippedBinary });
`;

// What the worker sends back when it finishes normally.
interface WorkerResult {
  matches: SearchMatch[];
  truncated: boolean;
  skippedBinary: number;
}

// Starts the worker and waits for whichever happens first: it finishes, the time runs
// out, or the turn is aborted (the candidate left). It always terminates the worker.
function runSearchWorker(data: object, timeoutMs: number, signal?: AbortSignal): Promise<WorkerResult | "timeout" | "aborted"> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return resolve("aborted"); // the turn was already cancelled: don't even start
    // Start the worker running SEARCH_WORKER (the `eval: true` means "run this string as code").
    const worker = new Worker(SEARCH_WORKER, { eval: true, workerData: data });
    let settled = false; // makes sure we only finish once, however many things fire
    // The single exit point: tidy up everything, then deliver the outcome.
    const finish = (value: WorkerResult | "timeout" | "aborted" | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      void worker.terminate(); // stop the worker thread whatever happened (kills a runaway search)
      if (value instanceof Error) reject(value);
      else resolve(value);
    };
    const onAbort = () => finish("aborted");
    // The three ways this can end:
    const timer = setTimeout(() => finish("timeout"), timeoutMs); // (1) too slow
    signal?.addEventListener("abort", onAbort, { once: true }); // (2) turn cancelled
    worker.once("message", (m: WorkerResult) => finish(m)); // (3) the worker answered
    // Unexpected problems (a crash in the worker, or it exiting without answering):
    worker.once("error", (e) => finish(e));
    worker.once("exit", () => finish(new Error("search worker stopped")));
  });
}

// Backslash-escapes every character that has a special meaning in a regular expression,
// so "foo(" is searched as the literal text foo( instead of failing to compile.
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * search, in order: validate the pattern (an invalid one is searched as plain text) ->
 * work out which files to look at (the whole repo, or a folder/file that passed the
 * guard) -> hand the list to the worker -> turn its answer, or a timeout, into a result
 * with notes about anything that was cut off.
 */
export async function searchTool(
  workspaceRoot: string,
  input: { pattern?: unknown; path?: unknown; ignoreCase?: unknown },
  opts: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<SearchResult | ToolError> {
  // Part 1: check the pattern.
  const pattern = input?.pattern;
  if (typeof pattern !== "string" || pattern === "") return { error: "a pattern is required" };
  if (pattern.length > L.searchPatternChars) return { error: `the pattern is longer than ${L.searchPatternChars} characters` };

  const flags = input?.ignoreCase === true ? "i" : ""; // "i" = ignore upper/lower case
  const notes: string[] = []; // messages for the model, added to the result at the end
  let source = pattern;
  try {
    new RegExp(pattern, flags); // just a test: does it compile as a regular expression?
  } catch {
    // The model sent something like "foo(" that isn't a valid expression. Rather than fail,
    // search for it as literal text, and say so.
    source = escapeRegExp(pattern);
    notes.push("The pattern is not a valid regular expression, so it was searched as plain text.");
  }

  // Part 2: decide which files to search.
  let files: WalkedFile[];
  let walkTruncated = false;
  if (input?.path === undefined || (typeof input.path === "string" && isRoot(input.path.trim()))) {
    // No path (or "the top"): search every file in the repository.
    ({ files, truncated: walkTruncated } = walkWorkspace(workspaceRoot));
  } else {
    // A path was given: it must pass the gatekeeper, like any other path.
    const g = guard(workspaceRoot, input.path);
    if ("error" in g) return g;
    let st: fs.Stats;
    try {
      st = fs.statSync(g.abs);
    } catch {
      return { error: `not found: ${g.rel}` };
    }
    // A folder: search everything under it. A single file: search just that file.
    if (st.isDirectory()) ({ files, truncated: walkTruncated } = walkWorkspace(workspaceRoot, g.abs));
    else if (st.isFile()) files = [{ rel: g.rel, abs: g.abs, size: st.size }];
    else return { error: `${g.rel} is not a file or folder` };
  }

  // Part 3: run the search in the worker, passing it the files and the limits.
  const large = files.filter((f) => f.size > L.walkFileBytes).length; // counted so we can tell the model
  const outcome = await runSearchWorker(
    {
      files: files.filter((f) => f.size <= L.walkFileBytes), // files over 1 MB are not searched
      pattern: source,
      flags,
      maxMatches: L.searchMatches,
      lineChars: L.searchLineChars,
      maxBytes: L.walkFileBytes,
      sniffBytes: BINARY_SNIFF_BYTES,
    },
    opts.timeoutMs ?? L.searchTimeoutMs,
    opts.signal,
  );
  // Timed out or cancelled: the model gets an error it can act on (simplify the pattern).
  if (outcome === "timeout") return { error: "the search took too long; try a simpler or more specific pattern" };
  if (outcome === "aborted") return { error: "the search was stopped" };

  // Part 4: build the result, with a note for every way it might be incomplete, so the model
  // never mistakes "I saw part of it" for "I saw everything".
  if (outcome.truncated) notes.push(`Only the first ${L.searchMatches} matches are shown; there are more.`);
  if (walkTruncated) notes.push(`Only the first ${L.walkFiles.toLocaleString("en")} files were searched.`);
  if (large) notes.push(`${large} file(s) over 1 MB were not searched.`);
  if (outcome.matches.length === 0) notes.push("No matches.");
  return {
    matches: outcome.matches,
    // The `...(cond ? {a} : {})` pattern means "add this field only if the condition holds".
    ...(outcome.truncated || walkTruncated ? { truncated: true as const } : {}),
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

// ======================================================================
// TOOL 3: list_files
// ======================================================================

/**
 * list_files: patterns like `src/**\/*.ts` are matched against the walk's file list.
 * There is no filesystem path to guard here, because a pattern only ever filters
 * paths the walk already found inside the workspace; patterns that try to climb out
 * (`../**`, `/etc/*`, `~/*`) are refused up front.
 */
export function listFilesTool(workspaceRoot: string, input: { pattern?: unknown }): ListResult | ToolError {
  // Part 1: check the pattern's shape.
  const raw = input?.pattern;
  if (typeof raw !== "string" || raw.trim() === "") return { error: "a pattern is required" };
  if (raw.length > L.searchPatternChars) return { error: `the pattern is longer than ${L.searchPatternChars} characters` };
  const pattern = raw.trim().replace(/^(\.\/)+/, "");
  // A glob is not a path we open, but refuse ones that name places outside the repo anyway:
  // absolute paths, "~", Windows drive letters, or any ".." part.
  if (path.isAbsolute(pattern) || pattern.startsWith("~") || /^[a-zA-Z]:[\\/]/.test(pattern) || pattern.split(/[\\/]/).includes("..")) {
    return { error: "patterns are relative to the repository root" };
  }
  // Part 2: compile the glob into a "does this path match?" function.
  let isMatch: (p: string) => boolean;
  try {
    // No extended globs: their regular expressions can backtrack badly.
    // `dot: true` lets patterns match files starting with "." (like .env) too.
    isMatch = picomatch(pattern, { dot: true, noextglob: true });
  } catch {
    return { error: "the pattern is not a valid glob" };
  }
  // Part 3: list every file with the shared walk, keep the ones that match.
  // Because the walk already skips hidden folders and links, they can never appear here.
  const { files, truncated: walkTruncated } = walkWorkspace(workspaceRoot);
  const matched = files.map((f) => f.rel).filter((rel) => isMatch(rel));
  // Part 4: cut to the limit and add notes, as search does.
  const notes: string[] = [];
  const truncated = matched.length > L.listPaths;
  if (truncated) notes.push(`Only the first ${L.listPaths} of ${matched.length} paths are shown.`);
  if (walkTruncated) notes.push(`Only the first ${L.walkFiles.toLocaleString("en")} files were looked at.`);
  if (matched.length === 0) notes.push("No files match.");
  return {
    paths: matched.slice(0, L.listPaths),
    ...(truncated || walkTruncated ? { truncated: true as const } : {}),
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

// ======================================================================
// THE TOOL SET HANDED TO THE AI SDK
// ======================================================================

/**
 * The three tools for a full-repo turn, bound to one attempt's workspace.
 *
 * This is what gets handed to the AI SDK. For each tool the SDK sends the model the
 * `description` and the input shape (the zod schema); when the model asks to use a tool,
 * the SDK checks the input against the schema, calls `execute`, and feeds the result
 * back to the model. The description strings are therefore the model's whole manual:
 * what they say is what it will try.
 */
export function createTools(workspaceRoot: string) {
  return {
    read_file: tool({
      // What the model reads to decide when and how to use this tool.
      description:
        "Read a text file in the candidate's repository. `path` is relative to the repository root, for example src/app.ts. " +
        `Returns at most ${L.readChars.toLocaleString("en")} characters.`,
      // The exact input the model must send. The SDK rejects anything that doesn't match this shape.
      inputSchema: z.object({ path: z.string().describe("File path relative to the repository root") }),
      // What runs when the model calls the tool: our own function, tied to this attempt's workspace.
      execute: async (input) => readFileTool(workspaceRoot, input),
    }),
    search: tool({
      description:
        "Search the contents of the repository's text files for a regular expression (JavaScript syntax, matched line by line). " +
        `Returns up to ${L.searchMatches} matching lines with their file and line number.`,
      inputSchema: z.object({
        pattern: z.string().describe("Regular expression to look for"),
        path: z.string().optional().describe("Folder or file to search, relative to the repository root; default the whole repository"),
        ignoreCase: z.boolean().optional().describe("Match regardless of letter case"),
      }),
      // The SDK passes an abort signal that fires if the turn is cancelled; search uses it to stop the worker.
      execute: async (input, { abortSignal }) => searchTool(workspaceRoot, input, { signal: abortSignal }),
    }),
    list_files: tool({
      description:
        "List the repository's files whose paths match a glob pattern, such as **/*.ts or src/**. " +
        `Returns up to ${L.listPaths} paths.`,
      inputSchema: z.object({ pattern: z.string().describe("Glob pattern relative to the repository root") }),
      execute: async (input) => listFilesTool(workspaceRoot, input),
    }),
  };
}
