import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DockerSandbox } from "../src/sandbox/DockerSandbox.js";
import type { Sandbox, SandboxSpec } from "../src/sandbox/Sandbox.js";
import { readAssistantConfig, type AssistantConfig } from "../src/config.js";
import type { AssistantService } from "../src/assistant/AIProvider.js";
import { assistantFrom } from "../src/assistant/select.js";
import { fakeProvider, type FakeOptions, type FakeProvider } from "../src/assistant/providers/fake.js";

export const IMAGE = "interview-sandbox";

/**
 * The six movie-watchlist bugs the challenge shipped with before bug pools. Tests that
 * look for a particular bug pin their attempt's draw to these (Deps.bugDraw).
 */
export const ORIGINAL_SIX = ["missing-list-500", "duplicate-item", "remove-noop", "recs-include-listed", "create-status", "page-off-by-one"];

export const IMAGE_VERSION = 4;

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

/** Assistant configuration for tests: the defaults, with a credentials file that doesn't exist. */
export function testAssistantConfig(over: Partial<AssistantConfig> = {}): AssistantConfig {
  return {
    ...readAssistantConfig({ REHEARSE_CREDENTIALS_FILE: path.join(os.tmpdir(), `lab-no-creds-${rid(6)}.json`) }),
    ...over,
  };
}

/** An assistant whose provider is never usable, for tests that do not exercise the assistant. */
export function noAssistant(): AssistantService {
  const provider = fakeProvider({ status: { usable: false, reason: "no assistant in tests" } });
  const cfg = testAssistantConfig();
  return assistantFrom(() => [provider], () => cfg);
}

/**
 * An assistant backed by a scripted fake provider. `config` overrides the budget, token
 * cap and so on; it can be changed later through the returned `cfg` object.
 */
export function fakeAssistant(
  opts: FakeOptions & { config?: Partial<AssistantConfig> } = {},
): AssistantService & { fake: FakeProvider; cfg: AssistantConfig } {
  const fake = fakeProvider(opts);
  const cfg = testAssistantConfig(opts.config);
  return { ...assistantFrom(() => [fake], () => cfg), fake, cfg };
}

/**
 * A sandbox that pretends everything is ready and runs nothing, for API tests of the
 * assistant that don't need Docker. Running tests through it is an error.
 */
export function stubSandbox(): Sandbox {
  return {
    available: async () => ({ engine: true, image: "current", todo: null }),
    setupTodo: { title: "Finish setup", message: "Set up the stub.", short: "Set up the stub" },
    depsReady: async () => true,
    start: async () => {},
    ensure: async () => {},
    exec: async () => ({ exitCode: 0, timedOut: false, output: "" }),
    runOnce: async () => {
      throw new Error("the stub sandbox cannot run tests");
    },
    openShell: async () => ({ onData: () => {}, onExit: () => {}, write: () => {}, resize: () => {}, kill: () => {} }),
    push: async () => {},
    pull: async () => {},
    tidy: async () => {},
    stop: async () => {},
    status: async () => "running",
    cleanupOrphans: async () => 0,
  };
}

export function tmpSpec(deps: SandboxSpec["deps"] = []): SandboxSpec {
  // realpath: on macOS os.tmpdir() is a symlink, and bind mounts need the real path.
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-")));
  const workspaceDir = path.join(base, "workspace");
  fs.mkdirSync(workspaceDir);
  return { attemptId: rid(6), workspaceDir, deps };
}

/** Everything in a folder: what it is, whether it can be run, and its content or target. */
export function treeOf(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      const at = path.join(root, p);
      if (e.isSymbolicLink()) out[p] = `link ${fs.readlinkSync(at)}`;
      else if (e.isDirectory()) {
        out[p] = "dir";
        walk(p);
      } else out[p] = `file ${fs.statSync(at).mode & 0o100 ? "x" : "-"} ${fs.readFileSync(at).toString("base64")}`;
    }
  };
  walk("");
  return out;
}
