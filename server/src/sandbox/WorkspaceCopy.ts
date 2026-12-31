import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { HIDDEN } from "../protected.js";
import { lookInWorkspace, placeFolder, placeInWorkspace, placeLink, removeFromWorkspace } from "../workspace.js";
import type { WorkspaceChange } from "./Sandbox.js";
import {
  checkTotal, maxArchiveBytes, maxListingBytes, readArchive, readListing, WORKSPACE_LIMITS, type Entry, type FileEntry, type FileLimits,
  type Received,
} from "./untrusted.js";

/** The files in a cloud sandbox. Every call rejects when the sandbox cannot be reached. */
export interface RemoteFiles {
  /** What `lab-files.mjs list` prints. Once there is more than `maxBytes`, it stops receiving and returns what it has. */
  list(maxBytes: number): Promise<Buffer>;
  /** What `lab-files.mjs pack` prints for these paths, with the same rule. */
  pack(paths: string[], maxBytes: number): Promise<Buffer>;
  /** Write or delete these files, making folders as needed and keeping a file's permissions. */
  put(changes: WorkspaceChange[]): Promise<void>;
}

/** What `lab-files.mjs` is given as its options. */
export const listingOptions = (limits: FileLimits = WORKSPACE_LIMITS) => JSON.stringify({ hidden: [...HIDDEN], ...limits });

/** Something to put into a sandbox, or to delete there. */
export type Packed =
  | { path: string; type: "dir" | "gone" }
  | { path: string; type: "link"; target: string }
  | { path: string; type: "file"; content: Buffer; exec?: boolean };

/** What `lab-files.mjs unpack` reads. */
export function archiveOf(entries: Packed[]): Buffer {
  const line = (o: object) => Buffer.from(JSON.stringify(o) + "\n");
  const parts = entries.flatMap((e) => {
    if (e.type === "gone") return [line({ path: e.path, gone: true })];
    if (e.type !== "file") return [line(e)];
    return [line({ path: e.path, size: e.content.length, exec: e.exec ?? false }), e.content];
  });
  return Buffer.concat([...parts, line({ end: entries.length })]);
}

/** Everything in a folder of this computer except the hidden folders. Links are taken as links, never followed. */
export function readFolder(root: string): Packed[] {
  const out: Packed[] = [];
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (HIDDEN.has(e.name)) continue;
      const file = path.join(dir, e.name);
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.push({ path: p, type: "dir" });
        walk(file, p);
      } else if (e.isSymbolicLink()) out.push({ path: p, type: "link", target: fs.readlinkSync(file) });
      else if (e.isFile()) out.push({ path: p, type: "file", content: fs.readFileSync(file), exec: (fs.statSync(file).mode & 0o100) !== 0 });
    }
  };
  walk(root, "");
  return out;
}

/** What is known of a path. Null: it is or was there, but what it holds must be looked up. */
type Known = Map<string, Entry | null>;

const same = (a: Entry | null | undefined, b: Entry): boolean => {
  if (!a || a.type !== b.type) return false;
  if (a.type === "file") return a.hash === (b as FileEntry).hash && a.exec === (b as FileEntry).exec;
  return a.type === "link" ? a.target === (b as typeof a).target : true;
};

/** What differs between two lists. A renamed file is one removed and one changed. */
export function compare(before: ReadonlyMap<string, Entry | null>, now: ReadonlyMap<string, Entry>): { removed: string[]; changed: Entry[] } {
  return {
    removed: [...before.keys()].filter((p) => !now.has(p)),
    changed: [...now.values()].filter((e) => !same(before.get(e.path), e)),
  };
}

const sha256 = (content: Buffer) => createHash("sha256").update(content).digest("hex");

/**
 * The server's copy of the workspace of one cloud sandbox.
 *
 * It remembers what the sandbox held after the last pull, so a pull fetches only what differs.
 * That memory may be incomplete, and everything still comes out right: what is not known for
 * certain is compared with the copy itself. So a new server, or one whose last call failed half
 * way, needs nothing but the copy.
 *
 * Calls must not overlap. sync.ts sees to that.
 */
export class WorkspaceCopy {
  /** Null: nothing is known, so the copy is looked through. */
  private known: Known | null = null;
  /** The folder that `known` is about. One that was made again under the same name is another one. */
  private folder = "";

  constructor(
    private readonly root: string,
    private readonly remote: RemoteFiles,
    private readonly limits: FileLimits = WORKSPACE_LIMITS,
  ) {}

  private forgetAnotherFolder(): void {
    const { ino, birthtimeMs } = fs.statSync(this.root);
    const folder = `${ino} ${birthtimeMs}`;
    if (folder !== this.folder) this.known = null;
    this.folder = folder;
  }

  /** Put changes into the sandbox. The caller writes them to the copy, before or after. */
  async push(changes: WorkspaceChange[]): Promise<void> {
    // Whether they arrive, and whether the caller's own write succeeds, is seen at the next pull.
    for (const c of changes) {
      const parts = c.path.split("/");
      for (let i = 1; i <= parts.length; i++) {
        const p = parts.slice(0, i).join("/");
        if (i === parts.length || !this.known?.has(p)) this.known?.set(p, null);
      }
    }
    await this.remote.put(changes);
  }

  /** Bring the sandbox's changes into the copy. The copy is changed only when everything has arrived and was checked. */
  async pull(): Promise<void> {
    this.forgetAnotherFolder();
    const now = readListing(await this.remote.list(maxListingBytes(this.limits)), this.limits);
    const before = this.known ?? this.lookThrough();
    const { removed, changed } = compare(before, now);
    if (removed.length === 0 && changed.length === 0) {
      this.known = now;
      return;
    }

    // What the copy already holds need not be fetched. Only for a path known by this very name: on
    // some computers "readme" also finds "README", which is about to be removed.
    const here = new Map(changed.flatMap((e) => {
      const content = e.type === "file" && before.has(e.path) ? this.contentHere(e) : undefined;
      return content ? [[e.path, content] as const] : [];
    }));
    const wanted = changed.filter((e) => e.type === "file" && !here.has(e.path)).map((e) => e.path);
    const got: Map<string, Received | null> = wanted.length
      ? readArchive(await this.remote.pack(wanted, maxArchiveBytes(this.limits)), wanted, this.limits)
      : new Map();
    // A file may have changed between the two calls, so what arrived counts, not what was listed.
    for (const [p, file] of got) {
      if (file) now.set(p, { path: p, type: "file", size: file.content.length, hash: sha256(file.content), exec: file.exec });
      else now.delete(p);
    }
    checkTotal(now.values(), this.limits);

    this.known = null; // if writing fails half way
    for (const p of removed) removeFromWorkspace(this.root, p);
    for (const e of changed) {
      const entry = now.get(e.path);
      if (!entry) removeFromWorkspace(this.root, e.path);
      else if (entry.type === "dir") placeFolder(this.root, entry.path);
      else if (entry.type === "link") placeLink(this.root, entry.path, entry.target);
      else placeInWorkspace(this.root, entry.path, got.get(entry.path)?.content ?? here.get(entry.path)!, entry.exec);
    }
    this.known = now;
  }

  /** The copy's own content of a listed file, if it is the same. */
  private contentHere(e: FileEntry): Buffer | undefined {
    const found = lookInWorkspace(this.root, e.path);
    if (!found?.stat.isFile() || found.stat.size !== e.size) return undefined;
    const content = fs.readFileSync(found.file);
    return sha256(content) === e.hash ? content : undefined;
  }

  /** Every path of the copy, with its folder before it. */
  private lookThrough(): Known {
    const known: Known = new Map();
    const walk = (dir: string, rel: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (HIDDEN.has(e.name)) continue;
        const p = rel ? `${rel}/${e.name}` : e.name;
        known.set(p, null);
        if (e.isDirectory()) walk(path.join(dir, e.name), p);
      }
    };
    walk(this.root, "");
    return known;
  }
}
