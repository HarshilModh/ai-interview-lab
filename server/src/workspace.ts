import { createHash } from "node:crypto";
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
    real = fs.realpathSync(existing);
  } catch {
    throw new HttpError(400, "path is outside the workspace");
  }
  if (!isInside(root, real)) {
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

/** Returns the new version and whether a changed file was overwritten. */
export function writeWorkspaceFile(
  workspaceRoot: string,
  relPath: unknown,
  content: unknown,
  opts: WriteOptions = {},
): { version: string; overwroteChange: boolean } {
  if (typeof content !== "string") throw new HttpError(400, "content must be a string");
  if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new HttpError(413, "file is too large");
  const target = resolveInside(workspaceRoot, relPath);
  const exists = fs.existsSync(target);
  if (exists && !fs.statSync(target).isFile()) throw new HttpError(400, "not a file");
  let overwroteChange = false;
  if (opts.baseVersion !== undefined) {
    const current = exists ? versionOf(fs.readFileSync(target)) : null;
    if (current !== opts.baseVersion) {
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
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  return { version: versionOf(content), overwroteChange };
}
