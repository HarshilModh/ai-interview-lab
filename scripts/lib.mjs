// Shared helpers for setup and verify scripts (plain Node, no dependencies).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const IMAGE = process.env.SANDBOX_IMAGE ?? "interview-sandbox";
/** Must match imageVersion in server/src/config.ts and the label in sandbox/Dockerfile. */
export const IMAGE_VERSION = 2;
export const CHALLENGES_DIR = path.join(ROOT, "challenges");

export function docker(args, opts = {}) {
  return spawnSync("docker", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
}

export function engineRunning() {
  const r = docker(["info", "--format", "{{.ServerVersion}}"]);
  return r.status === 0 && r.stdout.trim() !== "";
}

export function listChallenges() {
  if (!fs.existsSync(CHALLENGES_DIR)) return [];
  return fs
    .readdirSync(CHALLENGES_DIR)
    .filter((d) => fs.existsSync(path.join(CHALLENGES_DIR, d, "challenge.json")))
    .map((id) => ({
      id,
      dir: path.join(CHALLENGES_DIR, id),
      ...JSON.parse(fs.readFileSync(path.join(CHALLENGES_DIR, id, "challenge.json"), "utf8")),
    }));
}

export function depsVolume(challengeId) {
  return `lab-deps-${challengeId}`;
}

/** Hash of the dependency manifest; the volume is rebuilt when it changes. */
export function lockHash(challengeDir) {
  const h = createHash("sha256");
  for (const f of ["package.json", "package-lock.json"]) {
    h.update(fs.readFileSync(path.join(challengeDir, "solution", f)));
  }
  return h.digest("hex").slice(0, 16);
}

export function volumeHash(volume) {
  const r = docker(["volume", "inspect", "-f", '{{index .Labels "lab.lockhash"}}', volume]);
  return r.status === 0 ? r.stdout.trim() : null;
}

/** True when the image exists and was built at the version this code needs. */
export function imageCurrent() {
  const r = docker(["image", "inspect", "--format", '{{index .Config.Labels "lab.image.version"}}', IMAGE]);
  return r.status === 0 && Number(r.stdout.trim()) >= IMAGE_VERSION;
}
