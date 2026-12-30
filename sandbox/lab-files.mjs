#!/usr/bin/env node
// Runs inside a cloud sandbox, as the candidate's user. Tells the server which files the
// workspace holds, sends the ones it asks for, and puts there what the server sends. The server
// trusts nothing printed here.
//
//   lab-files.mjs list <folder> <options>   one JSON object per line, folders before their content:
//       {"path":"src","type":"dir"}
//       {"path":"src/a.js","type":"file","size":12,"hash":"<sha256>","exec":false}
//       {"path":"b.js","type":"link","target":"src/a.js"}
//       {"path":"c","problem":"name" | "unreadable"}
//       {"end":3}                             how many lines came before; without it, some are missing
//
//   lab-files.mjs pack <folder> <options>   reads a JSON list of paths, and prints for each a line
//       {"path":"src/a.js","size":12,"exec":false}   followed by exactly that many bytes
//       {"path":"src/a.js","gone":true}              when it is no longer a file
//       {"end":2}
//
//   lab-files.mjs unpack <folder>           reads the same, and also {"path":"src","type":"dir"} and
//       {"path":"b.js","type":"link","target":"src/a.js"}. "gone" deletes. A file that exists keeps
//       its permissions. Nothing is changed unless all of it arrived. When something cannot be
//       written it ends with status 1 and prints the reason's code, such as ENOSPC.
//
// <options> is JSON: hidden (folder names to leave out), fileBytes, totalBytes, entries (limits).
// Past a limit, a file is listed without its hash and packed without its bytes, so a huge file
// costs nothing, and the server names the limit.
import { createHash } from "node:crypto";
import fs from "node:fs";

const [command, folder, optionsJson] = process.argv.slice(2);
const options = JSON.parse(optionsJson ?? "{}");
const hidden = new Set(options.hidden);

const print = (data) => {
  let rest = Buffer.from(data);
  while (rest.length) {
    try {
      rest = rest.subarray(fs.writeSync(1, rest));
    } catch (e) {
      if (e.code !== "EAGAIN") throw e; // a full pipe: try again
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
};
const line = (o) => print(JSON.stringify(o) + "\n");
const vanished = (e) => e.code === "ENOENT" || e.code === "ENOTDIR";

/** A file's size, and its bytes when it is within `max`. Null when it is not a file (any more). Never follows a link or waits for a pipe. */
function readFile(file, max) {
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  } catch (e) {
    if (vanished(e) || e.code === "ELOOP" || e.code === "ENXIO") return null;
    throw e;
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return null;
    const exec = (st.mode & 0o100) !== 0;
    if (st.size > max) return { size: st.size, exec, bytes: null };
    // Never more than its size now, so a file that keeps growing ends too.
    const bytes = Buffer.alloc(st.size);
    let n = 0;
    while (n < bytes.length) {
      const got = fs.readSync(fd, bytes, n, bytes.length - n, n);
      if (got === 0) break;
      n += got;
    }
    return { size: n, exec, bytes: bytes.subarray(0, n) };
  } finally {
    fs.closeSync(fd);
  }
}

function list() {
  const out = [];
  let left = options.totalBytes;
  const full = () => out.length > options.entries;
  // Names are read as bytes, because a name on Linux need not be valid text.
  const walk = (dir, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true, encoding: "buffer" });
    } catch (e) {
      if (!vanished(e)) out.push({ path: rel || ".", problem: "unreadable" });
      return;
    }
    for (const e of entries) {
      if (full()) return;
      const name = e.name.toString("utf8");
      if (hidden.has(name)) continue;
      const path = rel ? `${rel}/${name}` : name;
      const file = Buffer.concat([dir, Buffer.from("/"), e.name]);
      if (!Buffer.from(name).equals(e.name)) {
        out.push({ path, problem: "name" });
      } else if (e.isDirectory()) {
        out.push({ path, type: "dir" });
        walk(file, path);
      } else if (e.isSymbolicLink()) {
        try {
          const target = fs.readlinkSync(file, { encoding: "buffer" });
          const text = target.toString("utf8");
          out.push(Buffer.from(text).equals(target) ? { path, type: "link", target: text } : { path, problem: "name" });
        } catch (err) {
          if (!vanished(err) && err.code !== "EINVAL") out.push({ path, problem: "unreadable" });
        }
      } else if (e.isFile()) {
        try {
          const f = readFile(file, Math.min(options.fileBytes, left));
          if (!f) continue;
          left -= f.bytes ? f.size : 0;
          out.push({ path, type: "file", size: f.size, hash: f.bytes && createHash("sha256").update(f.bytes).digest("hex"), exec: f.exec });
        } catch {
          out.push({ path, problem: "unreadable" });
        }
      } // Sockets, pipes and devices are not files of the repository: left out.
    }
  };
  walk(Buffer.from(folder), "");
  print([...out, { end: out.length }].map((o) => JSON.stringify(o) + "\n").join(""));
}

function pack() {
  const paths = JSON.parse(fs.readFileSync(0, "utf8"));
  for (const path of paths) {
    const f = readFile(`${folder}/${path}`, options.fileBytes);
    if (!f) line({ path, gone: true });
    else {
      line({ path, size: f.size, exec: f.exec });
      if (f.bytes) print(f.bytes);
    }
  }
  line({ end: paths.length });
}

function unpack() {
  const bytes = fs.readFileSync(0);
  const entries = [];
  for (let at = 0; ; ) {
    const nl = bytes.indexOf(10, at);
    if (nl === -1) throw new Error("incomplete");
    const o = JSON.parse(bytes.subarray(at, nl).toString("utf8"));
    at = nl + 1;
    if ("end" in o) break;
    if (o.size !== undefined) {
      if (at + o.size > bytes.length) throw new Error("incomplete");
      o.bytes = bytes.subarray(at, at + o.size);
      at += o.size;
    }
    entries.push(o);
  }
  const kindOf = (p) => fs.lstatSync(p, { throwIfNoEntry: false });
  const makeFolder = (parts) => {
    let dir = folder;
    for (const part of parts) {
      dir += `/${part}`;
      const st = kindOf(dir);
      if (st?.isDirectory()) continue;
      if (st) fs.unlinkSync(dir);
      fs.mkdirSync(dir);
    }
  };
  for (const o of entries) {
    const file = `${folder}/${o.path}`;
    if (o.gone) {
      fs.rmSync(file, { recursive: true, force: true });
      continue;
    }
    const parts = o.path.split("/");
    makeFolder(o.type === "dir" ? parts : parts.slice(0, -1));
    if (o.type === "dir") continue;
    const st = kindOf(file);
    if (o.type !== "link" && st?.isFile()) {
      fs.writeFileSync(file, o.bytes);
      continue;
    }
    if (st) fs.rmSync(file, { recursive: true });
    if (o.type === "link") fs.symlinkSync(o.target, file);
    else fs.writeFileSync(file, o.bytes, { mode: o.exec ? 0o777 : 0o666 });
  }
}

if (command === "list") list();
else if (command === "pack") pack();
else if (command === "unpack") {
  try {
    unpack();
  } catch (e) {
    print(e.code ?? e.message);
    process.exitCode = 1;
  }
} else throw new Error("use list, pack or unpack");
