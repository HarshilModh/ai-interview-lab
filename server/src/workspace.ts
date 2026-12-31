import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { HttpError } from "./errors.js";
import { HIDDEN } from "./protected.js";

const MAX_FILE_BYTES = 1024 * 1024;

export interface TreeNode {
  name: string;
  /** Path relative to the workspace root, with forward slashes. */
  path: string;
  type: "file" | "dir";
  children?: TreeNode[];
}

function isInside(root: string, target: string): boolean {
  return target === root || target.startsWith(root + path.sep);
}

/**
 * Where a path really leads. Asked of the operating system, because Node's own fs.realpathSync
 * shortens "folder/.." in a link's target before it looks whether that folder is a link itself:
 * it can answer with a place inside the workspace while reading and writing go outside.
 */
export const realPath = (p: string): string => fs.realpathSync.native(p);

/**
 * Path guard. Resolves a candidate-supplied relative path to an absolute path
 * inside the workspace, or throws. Symbolic links are followed, so a link that
 * points outside the workspace is rejected, as is a new file under such a link.
 */
export function resolveInside(workspaceRoot: string, relPath: unknown): string {
  if (typeof relPath !== "string" || relPath === "" || relPath.includes("\0")) {
    throw new HttpError(400, "path is required");
  }
  if (path.isAbsolute(relPath) || /^[a-zA-Z]:[\\/]/.test(relPath) || relPath.startsWith("~")) {
    throw new HttpError(400, "path must be relative to the workspace");
  }
  const root = fs.realpathSync(workspaceRoot);
  const target = path.resolve(root, relPath);
  if (!isInside(root, target) || target === root) {
    throw new HttpError(400, "path is outside the workspace");
  }
  // Follow links on the deepest part of the path that already exists.
  let existing = target;
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  // existsSync is false for a dangling link; lstat catches that case.
  try {
    if (fs.lstatSync(target).isSymbolicLink()) existing = target;
  } catch {
    /* target does not exist */
  }
  let real: string;
  try {
    real = realPath(existing);
  } catch {
    throw new HttpError(400, "path is outside the workspace");
  }
  if (!isInside(realPath(workspaceRoot), real)) {
    throw new HttpError(400, "path is outside the workspace");
  }
  for (const part of path.relative(root, target).split(path.sep)) {
    if (HIDDEN.has(part)) throw new HttpError(400, "path is not editable");
  }
  return target;
}

export function readTree(workspaceRoot: string): TreeNode[] {
  const walk = (dir: string, rel: string): TreeNode[] => {
    const nodes: TreeNode[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (HIDDEN.has(entry.name)) continue;
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        nodes.push({ name: entry.name, path: relPath, type: "dir", children: walk(path.join(dir, entry.name), relPath) });
      } else {
        // Links are listed as files and never followed here; reads go through the guard.
        nodes.push({ name: entry.name, path: relPath, type: "file" });
      }
    }
    return nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
  };
  return walk(workspaceRoot, "");
}

/** Identifies a file's content, so the browser can tell whether it changed on disk. */
export function versionOf(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

export function readWorkspaceFile(workspaceRoot: string, relPath: unknown): { content: string; version: string } {
  const target = resolveInside(workspaceRoot, relPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new HttpError(404, "file not found");
  }
  if (!stat.isFile()) throw new HttpError(400, "not a file");
  if (stat.size > MAX_FILE_BYTES) throw new HttpError(413, "file is too large to open");
  const content = fs.readFileSync(target, "utf8");
  return { content, version: versionOf(content) };
}

export interface WriteOptions {
  /**
   * The version the browser last read. A string must match the file on disk;
   * null means the browser believes the file does not exist. Omitted: no check.
   */
  baseVersion?: string | null;
  /** Overwrite even when the file changed on disk. */
  force?: boolean;
}

export interface CheckedWrite {
  /** Where the file really is in the workspace, with forward slashes. Not the path asked for when that leads through a link. */
  path: string;
  content: string;
  /** The version the file will have. */
  version: string;
  /** A file that had changed on disk is overwritten. */
  overwroteChange: boolean;
  write(): void;
}

/** Check a save without writing anything. Throws when it must be refused. */
export function checkWorkspaceWrite(workspaceRoot: string, relPath: unknown, content: unknown, opts: WriteOptions = {}): CheckedWrite {
  if (typeof content !== "string") throw new HttpError(400, "content must be a string");
  if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new HttpError(413, "file is too large");
  const target = resolveInside(workspaceRoot, relPath);
  const exists = fs.existsSync(target);
  if (exists && !fs.statSync(target).isFile()) throw new HttpError(400, "not a file");
  let overwroteChange = false;
  if (opts.baseVersion !== undefined) {
    const current = exists ? versionOf(fs.readFileSync(target)) : null;
    // Nothing is lost when the file already holds this very text, for example because an earlier
    // try of the same save arrived and only its answer was lost.
    if (current !== opts.baseVersion && current !== versionOf(content)) {
      if (!opts.force) {
        throw new HttpError(
          409,
          current === null ? "the file was deleted on disk since you opened it" : "the file changed on disk since you opened it",
          { conflict: true, currentVersion: current },
        );
      }
      overwroteChange = true;
    }
  }
  let there = target;
  while (!fs.existsSync(there)) there = path.dirname(there);
  const real = path.join(realPath(there), path.relative(there, target));
  return {
    path: path.relative(realPath(workspaceRoot), real).split(path.sep).join("/"),
    content,
    version: versionOf(content),
    overwroteChange,
    write: () => {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    },
  };
}

/** Returns the new version and whether a changed file was overwritten. */
export function writeWorkspaceFile(
  workspaceRoot: string,
  relPath: unknown,
  content: unknown,
  opts: WriteOptions = {},
): { version: string; overwroteChange: boolean } {
  const { write, version, overwroteChange } = checkWorkspaceWrite(workspaceRoot, relPath, content, opts);
  write();
  return { version, overwroteChange };
}

// ======================================================================
// CHANGING THE WORKSPACE WITHOUT FOLLOWING LINKS
// ======================================================================
//
// For files that do not come from the editor: a stage's, and those brought here from a cloud
// sandbox. The candidate controls the workspace, so any folder on the way may be a link to
// somewhere else on this computer. No link is ever followed.

const kindOf = (p: string) => fs.lstatSync(p, { throwIfNoEntry: false });

function partsOf(relPath: string): string[] {
  const parts = relPath.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) throw new Error(`not a path in the workspace: ${relPath}`);
  return parts;
}

/** Make sure these folders exist and are real. A link or a file where a folder should be is removed, never what it points at. */
function realFolder(root: string, parts: string[]): string {
  let dir = root;
  for (const part of parts) {
    dir = path.join(dir, part);
    const st = kindOf(dir);
    if (st && !st.isDirectory()) fs.unlinkSync(dir);
    if (!st?.isDirectory()) fs.mkdirSync(dir);
  }
  return dir;
}

/** Replace whatever is at the path. `create` makes the new thing at a free name, which is then renamed into place. */
function replaceWith(workspaceRoot: string, relPath: string, create: (tmp: string) => void): void {
  const parts = partsOf(relPath);
  const dir = realFolder(fs.realpathSync(workspaceRoot), parts.slice(0, -1));
  const target = path.join(dir, parts[parts.length - 1]);
  if (kindOf(target)?.isDirectory()) fs.rmSync(target, { recursive: true });
  const tmp = path.join(dir, `.${randomBytes(8).toString("hex")}.tmp`);
  // A program in the sandbox can change folders at any moment, so look again right before writing.
  if (fs.realpathSync(dir) !== dir) throw new Error(`a folder of ${relPath} was replaced by a link`);
  try {
    create(tmp);
    fs.renameSync(tmp, target);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** Put a file into the workspace, replacing whatever is there: also a link, instead of writing through it. */
export function placeInWorkspace(workspaceRoot: string, relPath: string, content: Buffer, exec = false): void {
  replaceWith(workspaceRoot, relPath, (tmp) => fs.writeFileSync(tmp, content, { flag: "wx", mode: exec ? 0o777 : 0o666 }));
}

/** Put a link into the workspace as it is, wherever it points. Reading through it is refused by the path guard. */
export function placeLink(workspaceRoot: string, relPath: string, linkTarget: string): void {
  replaceWith(workspaceRoot, relPath, (tmp) => fs.symlinkSync(linkTarget, tmp));
}

export function placeFolder(workspaceRoot: string, relPath: string): void {
  realFolder(fs.realpathSync(workspaceRoot), partsOf(relPath));
}

/** What is at the path itself. Undefined when there is nothing, or when the way there leads through a link. */
export function lookInWorkspace(workspaceRoot: string, relPath: string): { file: string; stat: fs.Stats } | undefined {
  let file = fs.realpathSync(workspaceRoot);
  let stat = fs.lstatSync(file);
  for (const part of partsOf(relPath)) {
    if (!stat.isDirectory()) return undefined;
    file = path.join(file, part);
    const next = kindOf(file);
    if (!next) return undefined;
    stat = next;
  }
  return { file, stat };
}

/** Remove a file, a link or a folder with all it holds. Nothing there is fine. */
export function removeFromWorkspace(workspaceRoot: string, relPath: string): void {
  const found = lookInWorkspace(workspaceRoot, relPath);
  if (found) fs.rmSync(found.file, { recursive: true, force: true });
}
