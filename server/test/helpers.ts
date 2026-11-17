import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DockerSandbox } from "../src/sandbox/DockerSandbox.js";
import type { SandboxSpec } from "../src/sandbox/Sandbox.js";

export const IMAGE = "interview-sandbox";

export const IMAGE_VERSION = 2;

function probe(args: string[]): boolean {
  try {
    execFileSync("docker", args, { stdio: "ignore", timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

/** True when the engine answers and the sandbox image exists. */
export const dockerReady = probe(["info"]) && probe(["image", "inspect", IMAGE]);
if (!dockerReady) {
  console.warn("\n[notice] Docker engine or sandbox image not available: sandbox tests are SKIPPED. Run `npm run setup`.\n");
}

export function rid(n = 8): string {
  return randomBytes(n).toString("hex").slice(0, n * 2).replace(/[^a-z0-9]/g, "a");
}

/** A sandbox with its own label and prefix so tests never touch real attempts. */
export function testSandbox() {
  const tag = rid(4);
  return new DockerSandbox({
    image: IMAGE,
    label: `ai-interview-lab-test=${tag}`,
    containerPrefix: `labtest-${tag}-`,
    imageVersion: IMAGE_VERSION,
  });
}

export function tmpSpec(deps: SandboxSpec["deps"] = []): SandboxSpec {
  // realpath: on macOS os.tmpdir() is a symlink, and bind mounts need the real path.
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-")));
  const workspaceDir = path.join(base, "workspace");
  fs.mkdirSync(workspaceDir);
  return { attemptId: rid(6), workspaceDir, deps };
}
