import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { archiveOf, readFolder } from "./sandbox/WorkspaceCopy.js";
import { maxArchiveBytes, maxListingBytes, readArchive, readListing, WORKSPACE_LIMITS } from "./sandbox/untrusted.js";
import { placeFolder, placeInWorkspace, placeLink, realPath } from "./workspace.js";

// ======================================================================
// THE FILES A ROUND STARTED WITH, AS ONE VALUE
// ======================================================================
//
// For a store that is not on this computer's disk. One line with the length of the listing, then
// a listing and an archive in the two formats of sandbox/lab-files.mjs. So reading it back makes
// the same checks as for files from a cloud sandbox: nothing outside the folder, no name twice,
// nothing too large, and every content is the one that was listed.

const MAX_FIRST_LINE = 100;
/** The most such a value may have. */
export const MAX_STARTING_BYTES = MAX_FIRST_LINE + maxListingBytes(WORKSPACE_LIMITS) + maxArchiveBytes(WORKSPACE_LIMITS);

/** Everything in a folder, except the hidden folders. Keeps links and which files can be run. */
export function packFolder(root: string): Buffer {
  const entries = readFolder(root);
  const lines = entries.map((e) => e.type !== "file" ? e : {
    path: e.path, type: "file", size: e.content.length, hash: createHash("sha256").update(e.content).digest("hex"), exec: e.exec ?? false,
  });
  const listing = Buffer.from([...lines, { end: lines.length }].map((l) => JSON.stringify(l) + "\n").join(""));
  return Buffer.concat([Buffer.from(JSON.stringify({ listing: listing.length }) + "\n"), listing, archiveOf(entries.filter((e) => e.type === "file"))]);
}

/** Where a link leads, by its text alone. */
const leadsOutside = (link: string, target: string) => {
  const to = path.posix.normalize(path.posix.join(path.posix.dirname(link), target));
  return path.posix.isAbsolute(target) || target.includes("\\") || to === ".." || to.startsWith("../");
};

/** Write what `packFolder` made into a folder that is empty. Throws when any of it cannot be right; what was written then is of no use. */
export function unpackInto(bytes: Buffer, root: string): void {
  const nl = bytes.subarray(0, MAX_FIRST_LINE).indexOf(0x0a);
  const length = nl === -1 ? undefined : JSON.parse(bytes.toString("utf8", 0, nl))?.listing;
  if (!Number.isSafeInteger(length) || length < 0) throw new Error("not an archive of starting files");
  const from = nl + 1;
  const listing = readListing(bytes.subarray(from, from + length), WORKSPACE_LIMITS);
  const files = [...listing.values()].flatMap((e) => (e.type === "file" ? [e.path] : []));
  const contents = readArchive(bytes.subarray(from + length), files, WORKSPACE_LIMITS);
  // Everything is checked before anything is written.
  for (const e of listing.values()) {
    if (e.type === "link" && leadsOutside(e.path, e.target)) throw new Error(`a link leads outside: ${e.path}`);
    if (e.type !== "file") continue;
    const got = contents.get(e.path);
    if (!got || got.exec !== e.exec || createHash("sha256").update(got.content).digest("hex") !== e.hash) throw new Error(`not the content that was listed: ${e.path}`);
  }
  for (const e of listing.values()) {
    if (e.type === "dir") placeFolder(root, e.path);
    else if (e.type === "link") placeLink(root, e.path, e.target);
    else placeInWorkspace(root, e.path, contents.get(e.path)!.content, e.exec);
  }
  // Links that lead through each other can still end outside.
  const real = realPath(root);
  for (const e of listing.values()) {
    if (e.type !== "link") continue;
    let to: string;
    try {
      to = realPath(path.join(real, e.path));
    } catch {
      continue; // leads to nothing
    }
    if (to !== real && !to.startsWith(real + path.sep)) throw new Error(`a link leads outside: ${e.path}`);
  }
}
