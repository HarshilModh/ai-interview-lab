import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listChallenges, loadChallenge, lockHash } from "../src/challenges.js";
import { config } from "../src/config.js";
import { HIDDEN } from "../src/protected.js";
import { RUNTIMES } from "../src/runtimes.js";
import { IMAGE_VERSION } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
// Plain JavaScript shared by setup and the verifier; imported by path so it needs no type declarations.
const libPath = path.join(ROOT, "scripts/lib.mjs");
const lib: any = await import(libPath);

/** The lock hash as it was computed before challenges had a runtime. */
function hashBeforeRuntimes(dir: string): string {
  const h = createHash("sha256");
  for (const f of ["package.json", "package-lock.json"]) h.update(fs.readFileSync(path.join(dir, "solution", f)));
  return h.digest("hex").slice(0, 16);
}

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** A challenge folder in a temporary challenges dir, loaded through the normal loader. */
function fakeChallenge(def: Record<string, unknown>, files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-runtime-"));
  made.push(root);
  const dir = path.join(root, "demo");
  fs.mkdirSync(path.join(dir, "solution"), { recursive: true });
  fs.writeFileSync(path.join(dir, "challenge.json"), JSON.stringify({ title: "Demo", stack: "x", mode: "bugfix", bugs: [], ...def }));
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, "solution", f), text);
  const saved = config.challengesDir;
  config.challengesDir = root;
  try {
    return loadChallenge("demo");
  } finally {
    config.challengesDir = saved;
  }
}

describe("challenge runtimes", () => {
  it("existing challenges are Node, mount their packages where they did, and keep their lock hash", () => {
    const all = listChallenges();
    expect(all.length).toBeGreaterThanOrEqual(4);
    for (const c of all.filter((ch) => ch.runtime === "node")) {
      expect(c.depsTarget, c.id).toBe("/workspace/node_modules");
      expect(lockHash(c), c.id).toBe(hashBeforeRuntimes(c.dir));
    }
    for (const id of ["movie-watchlist", "issue-tracker", "loan-service", "community-board"]) {
      expect(loadChallenge(id)!.runtime).toBe("node");
    }
  });

  it("the server and the setup script agree on every runtime and every lock hash", () => {
    for (const [name, rt] of Object.entries(RUNTIMES)) {
      const mirror = lib.RUNTIMES[name];
      expect(mirror, name).toBeTruthy();
      expect({ depsFiles: mirror.depsFiles, hashTag: mirror.hashTag, depsTarget: mirror.depsTarget }, name).toEqual({
        depsFiles: rt.depsFiles, hashTag: rt.hashTag, depsTarget: rt.depsTarget,
      });
    }
    expect(Object.keys(lib.RUNTIMES).sort()).toEqual(Object.keys(RUNTIMES).sort());
    for (const c of listChallenges()) expect(lib.lockHash(c.dir, c.runtime), c.id).toBe(lockHash(c));
  });

  it("a Python challenge mounts a virtual environment and hashes its requirements", () => {
    const c = fakeChallenge({ runtime: "python" }, { "requirements.txt": "django==5.2 --hash=sha256:abc\n" })!;
    expect(c.runtime).toBe("python");
    expect(c.depsTarget).toBe("/opt/venv");
    expect(lockHash(c)).toMatch(/^[0-9a-f]{16}$/);
    expect(lockHash(c)).toBe(lib.lockHash(c.dir, "python"));
    // The tag is part of the hash: a plain hash of the file would not rebuild old volumes.
    const plain = createHash("sha256").update(fs.readFileSync(path.join(c.dir, "solution/requirements.txt"))).digest("hex").slice(0, 16);
    expect(lockHash(c)).not.toBe(plain);
  });

  it("a Java challenge mounts a Maven repository and hashes its pom.xml", () => {
    const c = fakeChallenge({ runtime: "java" }, { "pom.xml": "<project/>\n" })!;
    expect(c).toMatchObject({ runtime: "java", depsTarget: "/opt/m2" });
    expect(lockHash(c)).toMatch(/^[0-9a-f]{16}$/);
    expect(lockHash(c)).toBe(lib.lockHash(c.dir, "java"));
  });

  it("the Spring Boot versions share one pom.xml, so setup downloads their packages once", () => {
    const java = listChallenges().filter((c) => c.runtime === "java");
    expect(java.length).toBeGreaterThan(0);
    expect(new Set(java.map((c) => lockHash(c))).size).toBe(1);
  });

  it("a challenge's own mount point wins over its runtime's", () => {
    const c = fakeChallenge({ runtime: "node", depsTarget: "/deps" }, {})!;
    expect(c.depsTarget).toBe("/deps");
  });

  it("an unknown runtime is refused with its name", () => {
    expect(() => fakeChallenge({ runtime: "cobol" }, {})).toThrow(/unknown runtime "cobol"/);
    expect(() => fakeChallenge({ runtime: "toString" }, {})).toThrow(/unknown runtime/);
  });

  it("the server and the scripts hide the same folders", () => {
    expect([...lib.HIDDEN].sort()).toEqual([...HIDDEN].sort());
  });

  it("the image version is the same everywhere", () => {
    const label = /LABEL lab\.image\.version="(\d+)"/.exec(fs.readFileSync(path.join(ROOT, "sandbox/Dockerfile"), "utf8"));
    expect(Number(label?.[1])).toBe(config.imageVersion);
    expect(lib.IMAGE_VERSION).toBe(config.imageVersion);
    expect(IMAGE_VERSION).toBe(config.imageVersion);
  });
});
