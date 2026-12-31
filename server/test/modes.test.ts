import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loadChallenge, packagesOf } from "../src/challenges.js";
import { config, listenHost, readHostedSettings, ROOT } from "../src/config.js";
import { DockerSandbox } from "../src/sandbox/DockerSandbox.js";
import { assistantFor } from "../src/assistant/AIProvider.js";
import { createServices, readMode } from "../src/services.js";
import { databaseOn } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { rid } from "./helpers.js";
import { pglitePool } from "./pglitePool.js";
import { addOwners, record } from "./storeContract.js";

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
    for (let i = 0; i < 400 && !/listening/.test(out) && child.exitCode === null; i++) await new Promise((r) => setTimeout(r, 50));
    expect(out).toMatch(/listening/);
  };
  return { port, exit, listening, out: () => out, kill: (signal: NodeJS.Signals) => child.kill(signal) };
}

/** Every setting of hosted mode. The programs started here reach a Postgres in this test process. */
const hostedEnv = (databasePort: number) => ({
  DATABASE_URL: `postgresql://a-user:a-password@localhost:${databasePort}/a-name`, E2B_API_KEY: "e2b_made_up",
  GITHUB_CLIENT_ID: "github-id", GITHUB_CLIENT_SECRET: "github-secret", REHEARSE_SECRET: "s".repeat(43),
});
let prepared: PGlite, empty: PGlite;
const postgres: PGLiteSocketServer[] = [];
let ports: { prepared: number; empty: number };
beforeAll(async () => {
  [prepared, empty] = [new PGlite(), new PGlite()];
  await migrate(databaseOn(pglitePool(prepared)));
  await addOwners(databaseOn(pglitePool(prepared)));
  const listen = async (db: PGlite) => {
    const port = await freePort();
    const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 10 });
    await server.start();
    postgres.push(server);
    return port;
  };
  ports = { prepared: await listen(prepared), empty: await listen(empty) };
});
afterAll(async () => {
  for (const s of postgres) await s.stop();
  await prepared.close();
  await empty.close();
});
/** Without a key for the cloud service, so that nothing is asked of the real one. */
const hostedServices = () => createServices("hosted", { ...hostedEnv(1), E2B_API_KEY: "" }, { pool: pglitePool(prepared) });

/** Makes a server write down which of the hosted libraries it loads. */
const NOTE_LOADS = `data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from "node:module";
  registerHooks({ resolve(name, context, next) {
    const found = next(name, context);
    const m = /node_modules\\/(e2b|pg|better-auth)\\//.exec(found.url);
    if (m) console.error("loads " + m[1]);
    return found;
  } });`)}`;
const loads = (out: string) => [...new Set(out.match(/loads \S+/g))].sort();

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

  it("loads nothing of the cloud service, the database or the sign-in: no file imports them at the top", () => {
    const files = fs.readdirSync(path.join(ROOT, "server/src"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(20);
    const hosted = /^(E2BSandbox|db|PgStore|auth|accountKeys)\.ts$/; // the files that may use the libraries
    for (const f of files.filter((x) => !hosted.test(path.basename(x)))) {
      expect(fs.readFileSync(path.join(ROOT, "server/src", f), "utf8"), f).not.toMatch(/^import (?!type).*["'](e2b|pg|better-auth.*|.*\/(E2BSandbox|db|PgStore|auth|accountKeys)\.js)["']/m);
    }
  });
});

/** Whether another address of this computer connects. Null: it has no network, so there is none to try. */
async function reachable(port: number): Promise<boolean | null> {
  const other = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === "IPv4" && !n.internal);
  if (!other) return null;
  return new Promise((resolve) => {
    const c = net.connect({ host: other.address, port, timeout: 3000 });
    c.once("connect", () => (c.destroy(), resolve(true)));
    c.once("error", () => resolve(false));
    c.once("timeout", () => (c.destroy(), resolve(false)));
  });
}

describe("who can connect", () => {
  const publicly = { ...hostedEnv(1), PUBLIC_SERVICE: "on", PUBLIC_URL: "https://rehearse.example" };

  it("others only when hosted mode is a public service at an encrypted address", () => {
    expect(listenHost("hosted", publicly)).toBe("0.0.0.0");
    expect(listenHost("hosted", { ...publicly, PUBLIC_SERVICE: undefined })).toBe("127.0.0.1");
    expect(listenHost("hosted", { ...publicly, PUBLIC_SERVICE: "off" })).toBe("127.0.0.1");
    expect(listenHost("hosted", hostedEnv(1))).toBe("127.0.0.1");
    expect(listenHost("local", publicly)).toBe("127.0.0.1");
    expect(listenHost("local", { PUBLIC_SERVICE: "nonsense" })).toBe("127.0.0.1");
    expect(() => listenHost("hosted", { ...publicly, PUBLIC_SERVICE: "yes" })).toThrow('PUBLIC_SERVICE must be "on" or "off"');
  });

  it("a public service without encryption does not start, and the setting is named", async () => {
    const s = await launch({ ...hostedEnv(ports.prepared), REHEARSE_MODE: "hosted", PUBLIC_SERVICE: "on", PUBLIC_URL: "http://localhost:5173" });
    expect(await s.exit).toBe(1);
    expect(s.out()).toMatch(/PUBLIC_SERVICE is on, but PUBLIC_URL is not an https address/);
    expect(s.out()).not.toMatch(/listening/);
  });

  it("local mode ignores the setting", async () => {
    const s = await launch({ ...publicly, REHEARSE_MODE: "local" });
    await s.listening();
    expect(s.out()).toContain("http://127.0.0.1:");
    expect(await reachable(s.port)).not.toBe(true);
  });
});

describe("local mode with every hosted setting in place", () => {
  it("asks nobody to sign in, loads none of the hosted libraries and contacts no service", async () => {
    let contacted = 0;
    const database = net.createServer((c) => (contacted++, c.destroy())).listen(0, "127.0.0.1");
    await new Promise((r) => database.once("listening", r));
    const settings = hostedEnv((database.address() as net.AddressInfo).port);
    const s = await launch({ ...settings, NODE_OPTIONS: `--import ${NOTE_LOADS}` });
    await s.listening();
    expect(s.out()).toMatch(/local mode/);
    expect(await (await fetch(`http://127.0.0.1:${s.port}/api/me`)).json()).toEqual({ mode: "local" });
    expect((await fetch(`http://127.0.0.1:${s.port}/api/challenges`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${s.port}/api/auth/get-session`)).status).toBe(404);
    expect(loads(s.out())).toEqual([]);
    expect(contacted).toBe(0);
    database.close();
  });
});

describe("hosted mode", () => {
  it.each(["DATABASE_URL", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "REHEARSE_SECRET"])("does not start without %s, and says so", async (name) => {
    const s = await launch({ ...hostedEnv(ports.prepared), [name]: "", REHEARSE_MODE: "hosted" });
    expect(await s.exit).toBe(1);
    expect(s.out()).toContain(`Hosted mode needs ${name} in .env. See "Hosted mode" in .env.example`);
    expect(s.out()).not.toMatch(/listening|a-password|github-secret|sssss|    at /);
  });

  it("lets new people in only when it was told to", () => {
    const signUps = (value?: string) => readHostedSettings({ ...hostedEnv(1), ...(value === undefined ? {} : { SIGN_UPS: value }) }).signUps;
    expect([signUps(), signUps(" "), signUps("closed"), signUps("open")]).toEqual([false, false, false, true]);
    expect(() => signUps("yes")).toThrow("SIGN_UPS");
  });

  it("does not start on a database that is not prepared, names the command, and changes nothing in it", async () => {
    const s = await launch({ ...hostedEnv(ports.empty), REHEARSE_MODE: "hosted" });
    expect(await s.exit).toBe(1);
    expect(s.out()).toMatch(/The database is not prepared yet.*npm run setup:hosted/);
    expect(s.out()).not.toMatch(/listening|    at /);
    expect((await empty.query("select 1 from information_schema.tables where table_schema = 'public'")).rows).toEqual([]);
  });

  it("does not start when the database does not answer, and does not show its address", async () => {
    const s = await launch({ ...hostedEnv(await freePort()), REHEARSE_MODE: "hosted" });
    expect(await s.exit).toBe(1);
    expect(s.out()).toMatch(/\[database\] ECONNREFUSED/);
    expect(s.out()).toMatch(/Check DATABASE_URL in \.env/);
    expect(s.out()).not.toMatch(/listening|a-user|a-password|a-name|localhost|    at /);
  });

  it("runs code at E2B and uses no Docker: without a key it says which setting is missing", async () => {
    const { sandbox } = await hostedServices();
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
    const assistant = await assistantFor(await hostedServices(), "account-a");
    expect(assistant.providers().map((p) => p.id)).toEqual(["gemini", "claude"]);
  });

  it("starts without Docker, and answers on this computer only", async () => {
    // As on a computer whose Docker is stopped, or that has none.
    const s = await launch({ ...hostedEnv(ports.prepared), E2B_API_KEY: "", NODE_OPTIONS: `--import ${NOTE_LOADS}`, REHEARSE_MODE: "hosted", PATH: path.join(tmp, "no-programs"), DOCKER_HOST: "unix:///nowhere.sock" });
    await s.listening();
    expect(s.out()).toMatch(/hosted mode/);
    expect(await (await fetch(`http://127.0.0.1:${s.port}/api/me`)).json()).toEqual({ mode: "hosted", user: null });
    expect((await fetch(`http://127.0.0.1:${s.port}/api/health`)).status).toBe(401);
    expect(loads(s.out()), "the check in local mode sees what is loaded").toEqual(["loads better-auth", "loads e2b", "loads pg"]);
    expect(await reachable(s.port)).not.toBe(true);
    // Asked to stop, it does so by itself and in good order.
    s.kill("SIGTERM");
    expect(await s.exit).toBe(0);
  });
});

it("each mode has only its own rounds, and leaves the other's alone", async () => {
  config.attemptsDir = path.join(tmp, "local");
  config.hostedAttemptsDir = path.join(tmp, "hosted");
  const [local, hosted] = [await createServices("local"), await hostedServices()];
  await local.store.create(record("localround"));
  await hosted.store.create(record("hostedround"));
  expect((await local.store.unfinished()).map((r) => r.id)).toEqual(["localround"]);
  expect((await hosted.store.unfinished()).map((r) => r.id)).toEqual(["hostedround"]);
  expect(await hosted.store.get("localround")).toBeNull();
  await hosted.sandbox.cleanupOrphans(["hostedround"]);
  expect((await local.store.get("localround"))?.status).toBe("active");
  expect([local.accounts, local.onSignOut]).toEqual([undefined, undefined]);
  expect(fs.existsSync(path.join(tmp, "hosted")), "no round is a file").toBe(false);
});

it("git ignores the rounds of both modes", () => {
  const lines = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8").split("\n");
  expect(lines).toEqual(expect.arrayContaining(["attempts/", "attempts-hosted/"]));
  expect(saved.hostedAttemptsDir).toBe(path.join(ROOT, "attempts-hosted"));
});
