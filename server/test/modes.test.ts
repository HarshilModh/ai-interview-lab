import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { loadChallenge, packagesOf } from "../src/challenges.js";
import { config, ROOT } from "../src/config.js";
import { DockerSandbox } from "../src/sandbox/DockerSandbox.js";
import { createServices, readMode } from "../src/services.js";
import type { AttemptRecord } from "../src/store/Store.js";
import { rid } from "./helpers.js";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-modes-")));
const saved = { attemptsDir: config.attemptsDir, hostedAttemptsDir: config.hostedAttemptsDir };
const children: ChildProcess[] = [];
afterEach(() => void Object.assign(config, saved));
afterAll(() => {
  children.forEach((c) => c.kill("SIGKILL"));
  fs.rmSync(tmp, { recursive: true, force: true });
});
vi.setConfig({ testTimeout: 30_000 });

const packages = [packagesOf(loadChallenge("movie-watchlist")!)];

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

/** Start the real server as its own program. Its containers and rounds are kept apart from the developer's. */
async function launch(env: Record<string, string>) {
  const port = await freePort();
  const tag = rid(4);
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: path.join(ROOT, "server"),
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME,
      VITEST: "1", // leaves the developer's .env unread
      API_PORT: String(port), ATTEMPTS_DIR: path.join(tmp, tag),
      SANDBOX_LABEL: `ai-interview-lab-test=${tag}`, SANDBOX_PREFIX: `labtest-${tag}-`,
      REHEARSE_CREDENTIALS_FILE: path.join(tmp, "none.json"),
      ...env,
    },
  });
  children.push(child);
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  const exit = new Promise<number | null>((r) => child.once("exit", r));
  const listening = async () => {
    for (let i = 0; i < 400 && !/listening/.test(out); i++) await new Promise((r) => setTimeout(r, 50));
    expect(out).toMatch(/listening/);
  };
  return { port, exit, listening, out: () => out };
}

describe("choosing the mode", () => {
  it("is local unless hosted is asked for", () => {
    expect(readMode({})).toBe("local");
    expect(readMode({ REHEARSE_MODE: "" })).toBe("local");
    expect(readMode({ REHEARSE_MODE: "local" })).toBe("local");
    expect(readMode({ REHEARSE_MODE: "hosted" })).toBe("hosted");
  });

  it("a mode that does not exist is refused, and both that do are named", () => {
    expect(() => readMode({ REHEARSE_MODE: "hostd" })).toThrow('REHEARSE_MODE is "hostd", but it must be "local" or "hosted".');
  });

  it("a server started with a mistyped mode stops with the message", async () => {
    const s = await launch({ REHEARSE_MODE: "hostd" });
    expect(await s.exit).toBe(1);
    expect(s.out()).toMatch(/must be "local" or "hosted"/);
    expect(s.out()).not.toMatch(/listening/);
  });

  it("both start commands set the mode themselves, so a line in .env does not count", () => {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    expect(scripts.dev).toBe("node scripts/dev.mjs local");
    expect(scripts["dev:hosted"]).toBe("node scripts/dev.mjs hosted");
  });
});

describe("local mode", () => {
  it("runs code in Docker, whatever cloud key is set", async () => {
    vi.stubEnv("E2B_API_KEY", "not-a-real-key");
    try {
      expect((await createServices("local")).sandbox).toBeInstanceOf(DockerSandbox);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("loads nothing of the cloud service: no file imports it at the top", () => {
    const files = fs.readdirSync(path.join(ROOT, "server/src"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(20);
    const cloud = /^E2BSandbox\.ts$/; // the one file that may use the library
    for (const f of files.filter((x) => !cloud.test(path.basename(x)))) {
      expect(fs.readFileSync(path.join(ROOT, "server/src", f), "utf8"), f).not.toMatch(/^import (?!type).*["'](e2b|.*E2BSandbox\.js)["']/m);
    }
  });
});

describe("hosted mode", () => {
  it("runs code at E2B and uses no Docker: without a key it says which setting is missing", async () => {
    const { sandbox } = await createServices("hosted", {});
    expect(sandbox.constructor.name).toBe("E2BSandbox");
    const a = await sandbox.available();
    expect(a.engine).toBe(false);
    expect(a.todo?.message).toMatch(/set E2B_API_KEY in \.env/);
    expect(sandbox.setupTodo.message).toMatch(/npm run setup:hosted/);
    expect(JSON.stringify([a, sandbox.setupTodo])).not.toMatch(/docker/i);
    await expect(sandbox.runOnce({ attemptId: "abcdef", runId: "1", workDir: tmp, outDir: tmp, deps: packages }, ["true"])).rejects.toThrow(/E2B_API_KEY/);
    await expect(sandbox.start({ attemptId: "abcdef", workspaceDir: tmp, deps: packages })).rejects.toThrow(/E2B_API_KEY/);
  });

  it("offers connections by API key only", async () => {
    const { assistant } = await createServices("hosted", {});
    expect(assistant.providers().map((p) => p.id)).toEqual(["gemini", "claude"]);
  });

  it("starts without Docker, and answers on this computer only", async () => {
    // As on a computer whose Docker is stopped, or that has none.
    const s = await launch({ REHEARSE_MODE: "hosted", E2B_API_KEY: "", PATH: path.join(tmp, "no-programs"), DOCKER_HOST: "unix:///nowhere.sock" });
    await s.listening();
    expect(s.out()).toMatch(/hosted mode/);
    const health = await (await fetch(`http://127.0.0.1:${s.port}/api/health`)).json();
    expect(health).toMatchObject({ ready: false, title: "Add your E2B key" });
    const other = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === "IPv4" && !n.internal);
    if (!other) return; // a computer without a network has no other address to try
    const answer = await new Promise((resolve) => {
      const c = net.connect({ host: other.address, port: s.port, timeout: 3000 });
      c.once("connect", () => (c.destroy(), resolve("connected")));
      c.once("error", () => resolve("refused"));
      c.once("timeout", () => (c.destroy(), resolve("refused")));
    });
    expect(answer).toBe("refused");
  });
});

it("each mode has only its own rounds, and leaves the other's alone", async () => {
  config.attemptsDir = path.join(tmp, "local");
  config.hostedAttemptsDir = path.join(tmp, "hosted");
  const [local, hosted] = [await createServices("local"), await createServices("hosted", {})];
  const rec = (id: string) => ({ id, challengeId: "x", bugIds: [], targetTests: [], status: "active", createdAt: new Date().toISOString(), endedAt: null, lastScore: null }) as unknown as AttemptRecord;
  await local.store.create(rec("localround"));
  await hosted.store.create(rec("hostedround"));
  expect((await local.store.list()).map((r) => r.id)).toEqual(["localround"]);
  expect((await hosted.store.list()).map((r) => r.id)).toEqual(["hostedround"]);
  expect(await hosted.store.get("localround")).toBeNull();
  await hosted.sandbox.cleanupOrphans(["hostedround"]);
  expect((await local.store.get("localround"))?.status).toBe("active");
});

it("git ignores the rounds of both modes", () => {
  const lines = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8").split("\n");
  expect(lines).toEqual(expect.arrayContaining(["attempts/", "attempts-hosted/"]));
  expect(saved.hostedAttemptsDir).toBe(path.join(ROOT, "attempts-hosted"));
});
