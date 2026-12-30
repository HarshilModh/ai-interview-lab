import { HIDDEN } from "../protected.js";
import { SandboxError } from "./Sandbox.js";

// ======================================================================
// WHAT A CLOUD SANDBOX SENDS
// ======================================================================
//
// The candidate controls the machine that sends these bytes, so any of them may be made up.
// Here they are only read and checked, in memory; nothing is written. sandbox/lab-files.mjs
// describes the two formats.

const MB = 1024 * 1024;

export interface FileLimits {
  /** The most one file may have. */
  fileBytes: number;
  /** The most all files of a workspace may have together. */
  totalBytes: number;
  /** The most files, folders and links a workspace may have. */
  entries: number;
}
export const WORKSPACE_LIMITS: FileLimits = { fileBytes: 10 * MB, totalBytes: 50 * MB, entries: 5000 };

const MAX_PATH = 500;
const MAX_LINK = 4096;
/** Longer than any line about one entry can be. */
const MAX_LINE = 16 * 1024;

/** The most a listing or an archive may have. Far more than any real one: about 2 KB for each entry's line. */
export const maxListingBytes = (l: FileLimits) => (l.entries + 10) * 2048;
export const maxArchiveBytes = (l: FileLimits) => l.totalBytes + maxListingBytes(l);

/**
 * The workspace itself is the reason its files cannot be taken: too much, or a name that cannot
 * be used. Trying again does not help; the candidate must change something in the terminal.
 */
export class UnusableFiles extends SandboxError {}

const brokeOff = () => new SandboxError("The connection to the sandbox broke off. Try again.");
const madeUp = () => new UnusableFiles("The sandbox described its files in a way that cannot be right.");
const tooMuch = (what: string) => new UnusableFiles(`${what} Delete what is not needed in the terminal, then try again.`);

/** A name as it may be shown: short, and without characters that could disturb the text. */
const shown = (p: string) => {
  const clean = p.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "?");
  return clean.length > 80 ? `${clean.slice(0, 77)}...` : clean;
};
const count = (n: number) => n.toLocaleString("en-US");
const size = (bytes: number) => (bytes >= MB ? `${Math.floor(bytes / MB)} MB` : `${count(bytes)} bytes`);
const fileTooLarge = (p: string, l: FileLimits) => tooMuch(`"${shown(p)}" is larger than ${size(l.fileBytes)}, the most one file may have.`);
const allTooLarge = (l: FileLimits) => tooMuch(`The files are larger than ${size(l.totalBytes)} together, the most a workspace may have.`);

export type Entry =
  | { path: string; type: "dir" }
  | { path: string; type: "link"; target: string }
  | { path: string; type: "file"; size: number; hash: string; exec: boolean };
export type FileEntry = Extract<Entry, { type: "file" }>;

/** Text that a file system can keep exactly as it is. */
const plainText = (s: unknown, max: number): s is string =>
  typeof s === "string" && s !== "" && s.length <= max && !s.includes("\0") && Buffer.from(s).toString() === s;

/** Inside the workspace, not in a hidden folder. A backslash separates folders on some computers, so it is no part of a name. */
const usablePath = (p: unknown): p is string =>
  plainText(p, MAX_PATH) && !p.includes("\\") && p.split("/").every((x) => x !== "" && x !== "." && x !== ".." && !HIDDEN.has(x));

const isSize = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

function parseObject(text: string): Record<string, unknown> {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw madeUp();
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) throw madeUp();
  return o as Record<string, unknown>;
}

function decode(bytes: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw madeUp();
  }
}

/**
 * Read a listing. Every path in the result is inside the workspace, comes after its folder, and
 * is there once. Throws UnusableFiles when the files cannot be taken, and a plain SandboxError
 * when a part of the listing is missing.
 */
export function readListing(bytes: Buffer, limits: FileLimits): Map<string, Entry> {
  if (bytes.length > maxListingBytes(limits)) throw tooMuch("The names of the files are too long.");
  // Before decoding, because the cut may be in the middle of a letter.
  if (bytes.at(-1) !== 0x0a) throw brokeOff();
  const lines = decode(bytes).split("\n").slice(0, -1).map(parseObject);
  const end = lines.pop();
  if (!end || !("end" in end)) throw brokeOff();
  if (end.end !== lines.length) throw madeUp();

  // Limits first: past one of them, other lines are incomplete.
  if (lines.length > limits.entries) throw tooMuch(`The workspace holds more than ${count(limits.entries)} files and folders.`);
  let total = 0;
  for (const o of lines) {
    if (o.type !== "file") continue;
    if (!isSize(o.size)) throw madeUp();
    if (o.size > limits.fileBytes) throw fileTooLarge(String(o.path), limits);
    total += o.size;
  }
  if (total > limits.totalBytes) throw allTooLarge(limits);

  const entries = new Map<string, Entry>();
  // Some computers take "Readme" and "README" for one name, and then one file would replace the other.
  // This also finds a path that is listed twice.
  const spelled = new Map<string, string>();
  for (const o of lines) {
    const p = o.path;
    if (o.problem === "unreadable") throw new UnusableFiles(`"${shown(String(p))}" cannot be read. Correct its permissions in the terminal, then try again.`);
    if (o.problem !== undefined || !usablePath(p)) {
      throw new UnusableFiles(`The name "${shown(String(p))}" cannot be used here. Rename or delete it in the terminal, then try again.`);
    }
    const folder = p.slice(0, Math.max(0, p.lastIndexOf("/")));
    if (folder && entries.get(folder)?.type !== "dir") throw madeUp(); // under a link or a file, or under nothing
    const folded = p.normalize("NFC").toLowerCase();
    const twin = spelled.get(folded);
    if (twin !== undefined) {
      throw new UnusableFiles(`"${shown(twin)}" and "${shown(p)}" differ only in how they are spelled. Rename one of them in the terminal, then try again.`);
    }
    spelled.set(folded, p);

    if (o.type === "dir") entries.set(p, { path: p, type: "dir" });
    else if (o.type === "link" && plainText(o.target, MAX_LINK)) entries.set(p, { path: p, type: "link", target: o.target });
    else if (o.type === "file" && typeof o.hash === "string" && /^[0-9a-f]{64}$/.test(o.hash) && typeof o.exec === "boolean") {
      entries.set(p, { path: p, type: "file", size: o.size as number, hash: o.hash, exec: o.exec });
    } else throw madeUp();
  }
  return entries;
}

export interface Received {
  content: Buffer;
  exec: boolean;
}

/**
 * Read an archive of the files in `asked`. Only those are accepted, each once. Null stands for a
 * file that no longer existed when it was packed. Throws when any of them is missing.
 */
export function readArchive(bytes: Buffer, asked: Iterable<string>, limits: FileLimits): Map<string, Received | null> {
  if (bytes.length > maxArchiveBytes(limits)) throw allTooLarge(limits);
  const open = new Set(asked);
  const files = new Map<string, Received | null>();
  let at = 0;
  for (;;) {
    const nl = bytes.indexOf(0x0a, at);
    if (nl === -1 && bytes.length - at <= MAX_LINE) throw brokeOff();
    if (nl === -1 || nl - at > MAX_LINE) throw madeUp();
    const o = parseObject(decode(bytes.subarray(at, nl)));
    at = nl + 1;
    if ("end" in o) {
      if (o.end !== files.size || open.size > 0 || at !== bytes.length) throw madeUp();
      return files;
    }
    if (typeof o.path !== "string" || !open.delete(o.path)) throw madeUp(); // not asked for, or sent twice
    if (o.gone === true) {
      files.set(o.path, null);
      continue;
    }
    if (!isSize(o.size) || typeof o.exec !== "boolean") throw madeUp();
    if (o.size > limits.fileBytes) throw fileTooLarge(o.path, limits); // it grew after it was listed
    if (at + o.size > bytes.length) throw brokeOff();
    files.set(o.path, { content: bytes.subarray(at, at + o.size), exec: o.exec });
    at += o.size;
  }
}

/** Refuse when the workspace would be too large with what was received. */
export function checkTotal(entries: Iterable<Entry>, limits: FileLimits): void {
  let total = 0;
  for (const e of entries) if (e.type === "file") total += e.size;
  if (total > limits.totalBytes) throw allTooLarge(limits);
}
