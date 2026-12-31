import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import * as e2b from "e2b";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { requireAttempt, workspaceDir } from "../src/attempts.js";
import { listChallenges, loadChallenge, packagesOf } from "../src/challenges.js";
import { clock } from "../src/clock.js";
import { finishAttempt, writeReport } from "../src/finish.js";
import { getHealth } from "../src/health.js";
import { imageName } from "../src/sandbox/cloudImage.js";
import { E2BSandbox, type E2BSandboxOptions } from "../src/sandbox/E2BSandbox.js";
import { SandboxError, type SandboxSpec } from "../src/sandbox/Sandbox.js";
import { ensureSandbox, glanceAtFiles, pullFiles, withFiles } from "../src/sandbox/sync.js";
import { FsStore } from "../src/store/FsStore.js";
import { forgetAlerts } from "../src/alert.js";
import { fakeE2B } from "./fakeE2B.js";
import { noAssistant } from "./helpers.js";

const KEY = "e2b_made_up_for_this_test";
const packages = packagesOf(loadChallenge("movie-watchlist")!);
const ID = "attempt1";
let tmp: string;
let cloud: ReturnType<typeof fakeE2B>;
let sandbox: E2BSandbox;
let spec: SandboxSpec;
let log: ReturnType<typeof vi.spyOn>;
const make = (more: Partial<E2BSandboxOptions> = {}) => new E2BSandbox({ apiKey: KEY, workspaceDir: () => spec.workspaceDir, installation: () => "home", library: cloud.library, ...more });
const here = (...p: string[]) => path.join(spec.workspaceDir, ...p);
const offline = () => new e2b.SandboxUnreachableError("fetch failed");

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-e2b-")));
  spec = { attemptId: ID, workspaceDir: path.join(tmp, "workspace"), deps: [packages] };
  fs.mkdirSync(here("src"), { recursive: true });
  fs.writeFileSync(here("src/a.js"), "one\n");
  cloud = fakeE2B();
  forgetAlerts();
  sandbox = make();
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  cloud.remove();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("starting", () => {
  it("makes a closed machine with a time limit, from the image of these packages", async () => {
    await sandbox.start(spec);
    const [m] = cloud.machines;
    expect(m.image).toBe(imageName(packages));
    expect(m.options).toMatchObject({
      apiKey: KEY, timeoutMs: 900_000, lifecycle: { onTimeout: "pause", pausedRetentionMs: 604_800_000 }, allowInternetAccess: false,
      network: { allowPublicTraffic: false }, metadata: { app: "rehearse", installation: "home", kind: "round", attempt: ID },
    });
    expect(JSON.stringify(m.options.envs), "the key stays outside").not.toContain(KEY);
    expect(await sandbox.status(ID)).toBe("running");
  });

  it("puts everything of the workspace there, except hidden folders", async () => {
    fs.writeFileSync(here("run.sh"), "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(here("bytes.bin"), Buffer.from([0, 10, 255, 13]));
    fs.symlinkSync("src/a.js", here("link"));
    fs.symlinkSync("/etc/hosts", here("outside"));
    fs.mkdirSync(here("empty/inner"), { recursive: true });
    fs.mkdirSync(here("node_modules/x"), { recursive: true });
    await sandbox.start(spec);
    const [m] = cloud.machines;
    expect(fs.readdirSync(m.at()).sort()).toEqual(["bytes.bin", "empty", "link", "outside", "run.sh", "src"]);
    expect(fs.readFileSync(m.at("src/a.js"), "utf8")).toBe("one\n");
    expect([...fs.readFileSync(m.at("bytes.bin"))]).toEqual([0, 10, 255, 13]);
    expect(fs.statSync(m.at("run.sh")).mode & 0o100).toBeTruthy();
    expect(fs.statSync(m.at("src/a.js")).mode & 0o100).toBe(0);
    expect(fs.readlinkSync(m.at("link"))).toBe("src/a.js");
    expect(fs.readlinkSync(m.at("outside")), "a link stays a link").toBe("/etc/hosts");
    expect(fs.statSync(m.at("empty/inner")).isDirectory()).toBe(true);
    expect(fs.readdirSync(path.join(m.dir, "uploads"))).toEqual([]);
  });

  it("only the upload is done as root, never writing in the workspace", async () => {
    await sandbox.start(spec);
    await sandbox.push(ID, [{ path: "b.js", content: Buffer.from("x") }]);
    await sandbox.pull(ID);
    const asRoot = cloud.calls.filter((c) => c.startsWith("run as root"));
    expect(asRoot).toHaveLength(2);
    for (const c of asRoot) expect(c).toMatch(/^run as root: runuser -u sandbox -- \S+ \S+ unpack \/workspace < \/var\/lib\/lab\/[\w-]+; status=\$\?; rm -f \/var\/lib\/lab\/[\w-]+; exit \$status$/);
  });

  it("removes the machine when the files cannot be sent", async () => {
    cloud.fail.command = { has: "unpack", error: offline() };
    await expect(sandbox.start(spec)).rejects.toThrow("The cloud sandbox could not be reached. Try again in a moment.");
    expect(cloud.alive()).toEqual([]);
  });

  it.each([
    [new e2b.AuthenticationError("Unauthorized"), /E2B refused the key. Correct E2B_API_KEY/],
    [new e2b.RateLimitError("too many"), /Too many cloud sandboxes are in use/],
    [new e2b.TemplateNotFoundError("no"), /npm run setup:hosted/],
    [new Error(`something with /a/path`), /^The cloud sandbox could not be reached. Try again in a moment.$/],
  ])("says why it could not start: %s", async (error, message) => {
    cloud.fail.create = error;
    await expect(sandbox.start(spec)).rejects.toThrow(message);
  });

  it("a refused start reaches the page as a reason, and leaves no attempt and no machine", async () => {
    const store = new FsStore(path.join(tmp, "attempts"));
    const deps = { sandbox: new E2BSandbox({ apiKey: KEY, workspaceDir: (id) => workspaceDir(store, id), installation: () => "home", library: cloud.library }), store, assistant: noAssistant() };
    const server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const start = () => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/attempts`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challengeId: "movie-watchlist" }),
    });
    try {
      for (const c of listChallenges()) cloud.images.add(imageName(packagesOf(c)));
      cloud.fail.create = new e2b.RateLimitError("too many");
      const res = await start();
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "Too many cloud sandboxes are in use. Try again in a few minutes." });
      expect(await store.list()).toEqual([]);
      expect(cloud.alive()).toEqual([]);
      cloud.fail.create = undefined;
      expect((await start()).status).toBe(201);
    } finally {
      (server as http.Server).closeAllConnections();
      server.close();
    }
  });
});

describe("the files", () => {
  beforeEach(() => sandbox.start(spec));

  it("go there and come back", async () => {
    const [m] = cloud.machines;
    await sandbox.push(ID, [{ path: "new/deep.js", content: Buffer.from("saved\n") }, { path: "src/a.js", content: null }]);
    expect(fs.readFileSync(m.at("new/deep.js"), "utf8")).toBe("saved\n");
    expect(fs.existsSync(m.at("src/a.js"))).toBe(false);
    fs.writeFileSync(m.at("made there é.txt"), "there\n");
    await sandbox.pull(ID);
    expect(fs.readFileSync(here("made there é.txt"), "utf8")).toBe("there\n");
    expect(fs.existsSync(here("src/a.js"))).toBe(false);
  });

  it("a saved file keeps the permissions it has there", async () => {
    const [m] = cloud.machines;
    fs.chmodSync(m.at("src/a.js"), 0o755);
    await sandbox.push(ID, [{ path: "src/a.js", content: Buffer.from("two\n") }]);
    expect(fs.statSync(m.at("src/a.js")).mode & 0o777).toBe(0o755);
  });

  it("a file the candidate made unwritable gives that reason", async () => {
    fs.chmodSync(cloud.machines[0].at("src/a.js"), 0o444);
    await expect(sandbox.push(ID, [{ path: "src/a.js", content: Buffer.from("two\n") }])).rejects.toThrow(/does not allow it to be written/);
  });

  it("a full disk gives that reason", async () => {
    cloud.fail.command = { has: "unpack", error: new e2b.CommandExitError({ exitCode: 1, stdout: "ENOSPC\n", stderr: "" }) };
    await expect(sandbox.push(ID, [{ path: "b", content: Buffer.from("x") }])).rejects.toThrow(/disk is full/);
  });

  it("a lost connection changes nothing here, and is not taken for an empty workspace", async () => {
    fs.writeFileSync(cloud.machines[0].at("b.js"), "b");
    for (const has of [" list ", " pack "]) {
      cloud.fail.command = { has, error: offline() };
      await expect(sandbox.pull(ID)).rejects.toThrow(/could not be reached/);
      expect(fs.readdirSync(here())).toEqual(["src"]);
    }
    cloud.fail.command = undefined;
    await sandbox.pull(ID);
    expect(fs.existsSync(here("b.js"))).toBe(true);
  });

  it("more than is allowed is refused without receiving it all", async () => {
    const [m] = cloud.machines;
    for (let i = 0; i < 7; i++) fs.writeFileSync(m.at(`big${i}`), Buffer.alloc(9 * 1024 * 1024));
    await expect(sandbox.pull(ID)).rejects.toThrow(/larger than 50 MB together/);
    expect(fs.readdirSync(here())).toEqual(["src"]);
  });

  it("a save during the start of a new sandbox is in it", async () => {
    await cloud.machines[0].kill();
    const starting = ensureSandbox(sandbox, spec);
    const saving = withFiles(sandbox, ID, async ({ push }) => {
      await push([{ path: "src/a.js", content: Buffer.from("saved meanwhile\n") }]);
      fs.writeFileSync(here("src/a.js"), "saved meanwhile\n");
    });
    await Promise.all([starting, saving]);
    await sandbox.pull(ID);
    expect(fs.readFileSync(here("src/a.js"), "utf8")).toBe("saved meanwhile\n");
  });
});

describe("a sandbox that is lost", () => {
  beforeEach(() => sandbox.start(spec));

  it("is noticed, and a new one starts from the copy", async () => {
    await cloud.machines[0].kill();
    expect(await sandbox.status(ID)).toBe("missing");
    fs.writeFileSync(here("src/a.js"), "the copy\n");
    await sandbox.ensure(spec);
    expect(cloud.alive()).toHaveLength(1);
    expect(fs.readFileSync(cloud.alive()[0].at("src/a.js"), "utf8")).toBe("the copy\n");
    expect(await sandbox.status(ID)).toBe("running");
  });

  it("has nothing to bring here or to send, and the copy stays", async () => {
    await cloud.machines[0].kill();
    await sandbox.pull(ID);
    await sandbox.push(ID, [{ path: "b", content: Buffer.from("x") }]);
    expect(fs.readFileSync(here("src/a.js"), "utf8")).toBe("one\n");
    await expect(sandbox.exec(ID, ["true"])).rejects.toThrow("no longer exists");
  });

  it("is not replaced while the service cannot say whether it is gone: its files may be the only ones", async () => {
    await cloud.machines[0].kill();
    cloud.fail.getInfo = offline();
    await expect(sandbox.ensure(spec)).rejects.toThrow(/could not be reached/);
    await expect(sandbox.pull(ID)).rejects.toThrow(/could not be reached/);
    expect(await sandbox.status(ID)).toBe("running");
    expect(cloud.machines).toHaveLength(1);
  });

  it("a running one is left as it is", async () => {
    await sandbox.ensure(spec);
    expect(cloud.machines).toHaveLength(1);
  });

  it("a new server finds the running one, once", async () => {
    fs.writeFileSync(cloud.machines[0].at("typed.txt"), "typed\n");
    const again = make();
    await again.ensure(spec);
    await again.pull(ID);
    expect(cloud.machines).toHaveLength(1);
    expect(fs.readFileSync(here("typed.txt"), "utf8")).toBe("typed\n");
    expect(cloud.calls.filter((c) => c === "list")).toHaveLength(1);
  });

  it("a removed one that is still on the list is not taken for the running one", async () => {
    await cloud.machines[0].kill();
    cloud.ghosts.push(cloud.machines[0].sandboxId);
    expect(await make().status(ID)).toBe("missing");
    await sandbox.ensure(spec);
    fs.writeFileSync(cloud.machines[1].at("typed.txt"), "typed\n");
    await make().pull(ID);
    expect(fs.readFileSync(here("typed.txt"), "utf8")).toBe("typed\n");
  });

  it("a new server that cannot ask does not start a second one", async () => {
    cloud.fail.list = offline();
    const again = make();
    await expect(again.ensure(spec)).rejects.toThrow(/could not be reached/);
    expect(await again.status(ID)).toBe("missing");
    cloud.fail.list = undefined;
    expect(await again.status(ID)).toBe("running");
  });

  it("stopping removes it, also by a new server, and never fails", async () => {
    await make().stop(ID);
    expect(cloud.alive()).toEqual([]);
    await sandbox.stop(ID);
    expect(await sandbox.status(ID)).toBe("missing");
    cloud.fail.list = offline();
    await make().stop(ID);
  });
});

it("a sandbox that could not be removed is tried again", async () => {
  await sandbox.start(spec);
  for (const broken of ["kill", "list"] as const) {
    const server = broken === "kill" ? sandbox : make(); // a new server has to look for it first
    cloud.fail[broken] = offline();
    await server.stop(ID);
    expect(cloud.alive()).toHaveLength(1);
    cloud.fail[broken] = undefined;
    await server.tend();
    expect(cloud.alive(), "not at once").toHaveLength(1);
    const at = clock.now() + 31_000;
    clock.now = () => at;
    await server.tend();
    clock.now = () => Date.now();
    expect(cloud.alive()).toEqual([]);
    await make().start(spec);
  }
});

describe("a scored run", () => {
  let outDir: string;
  const run = (script: string, timeoutMs = 20_000, onOutput?: (t: string) => void) =>
    sandbox.runOnce({ attemptId: ID, runId: "r1", workDir: spec.workspaceDir, outDir, deps: [packages] }, ["sh", "-c", script], { timeoutMs, onOutput });
  beforeEach(() => fs.mkdirSync((outDir = path.join(tmp, "out"))));

  it("has a machine of its own, gives output as it comes and the report, and leaves nothing", async () => {
    await sandbox.start(spec);
    fs.writeFileSync(cloud.machines[0].at("src/a.js"), "changed in the round\n");
    let seen = "";
    const r = await run("cat src/a.js; echo problem >&2; echo '{}' > /out/jest.json; exit 1", 20_000, (t) => (seen += t));
    expect(r).toMatchObject({ exitCode: 1, timedOut: false });
    expect(r.output.split("\n").sort()).toEqual(["", "one", "problem"]);
    expect(seen).toBe(r.output);
    expect(fs.readFileSync(path.join(outDir, "jest.json"), "utf8")).toBe("{}\n");
    expect(cloud.alive(), "the round goes on").toEqual([cloud.machines[0]]);
    expect(cloud.machines[1].options).toMatchObject({ timeoutMs: 80_000, metadata: { kind: "run", attempt: ID }, allowInternetAccess: false });
  });

  it("is ended at its time limit", async () => {
    const started = Date.now();
    expect(await run("echo begun; sleep 30", 700)).toEqual({ exitCode: null, timedOut: true, output: "begun\n" });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(cloud.alive()).toEqual([]);
  });

  it("is ended at once when it is cancelled, also before its machine is there", async () => {
    for (const wait of [300, 0]) {
      const control = new AbortController();
      const started = Date.now();
      const running = sandbox.runOnce({ attemptId: ID, runId: "r", workDir: spec.workspaceDir, outDir, deps: [packages] }, ["sleep", "30"], { signal: control.signal });
      setTimeout(() => control.abort(new SandboxError("cancelled")), wait);
      await expect(running).rejects.toThrow("cancelled");
      expect(Date.now() - started).toBeLessThan(5000);
      expect(cloud.alive()).toEqual([]);
    }
  });

  it("arguments arrive as they are", async () => {
    const r = await sandbox.runOnce({ attemptId: ID, runId: "r", workDir: spec.workspaceDir, outDir, deps: [packages] }, ["printf", "%s|", "it's", "$HOME `id`", "a  b", '"']);
    expect(r.output).toBe("it's|$HOME `id`|a  b|\"|");
  });

  it("a report that is far too large gives no report, and says so", async () => {
    const r = await run("head -c 11000000 /dev/zero > /out/jest.json");
    expect(r.exitCode).toBe(0);
    expect(r.output).toMatch(/test report cannot be used/);
    expect(fs.readdirSync(outDir)).toEqual([]);
  });

  it("endless output is cut", async () => {
    const r = await run("head -c 9000000 /dev/zero | tr '\\0' x");
    expect(r.output.length).toBeLessThan(5.1 * 1024 * 1024);
    expect(r.output).toMatch(/more output than can be shown\.\]\n$/);
  });

  it("a machine that is lost during the run is an error, not a result", async () => {
    cloud.fail.command = { has: "exec 'sh'", error: offline() };
    await expect(run("true")).rejects.toThrow(/could not be reached/);
    expect(cloud.alive()).toEqual([]);
  });

  it("a report that cannot be fetched is an error, not a failed run", async () => {
    cloud.fail.command = { has: "list /out", error: offline() };
    await expect(run("echo '{}' > /out/jest.json")).rejects.toThrow(/could not be reached/);
    expect(cloud.alive()).toEqual([]);
  });
});

describe("what the page is told", () => {
  it("without a key: which setting, and nothing is asked of the service", async () => {
    for (const apiKey of [undefined, ""]) {
      const none = new E2BSandbox({ apiKey, workspaceDir: () => "", installation: () => "home", library: cloud.library });
      const { engine, todo } = await none.available();
      expect(engine).toBe(false);
      expect(todo?.message).toMatch(/set E2B_API_KEY in \.env/);
      await expect(none.start(spec)).rejects.toThrow(/E2B_API_KEY/);
    }
    expect(cloud.calls).toEqual([]);
  });

  it("a refused key and a service that does not answer are told apart, and the key is never shown", async () => {
    cloud.fail.list = new e2b.AuthenticationError(`Unauthorized: ${KEY}`);
    const refused = await make().available();
    expect(refused.todo?.message).toMatch(/E2B refused the key. Correct E2B_API_KEY/);
    cloud.fail.list = offline();
    const away = await make().available();
    cloud.fail.create = new Error(`bad request with ${KEY}`);
    await expect(sandbox.start(spec)).rejects.toThrow(/could not be reached/);
    expect(away.todo?.message).toMatch(/does not answer/);
    expect(JSON.stringify([refused, away]) + JSON.stringify(log.mock.calls)).not.toContain(KEY);
  });

  it("the service is asked once in 30 seconds", async () => {
    let now = 1_000_000;
    vi.spyOn(clock, "now").mockImplementation(() => now);
    await Promise.all([sandbox.available(), sandbox.available()]);
    now += 29_000;
    await sandbox.available();
    expect(cloud.calls).toEqual(["list"]);
    now += 1_000;
    await sandbox.available();
    expect(cloud.calls).toEqual(["list", "list"]);
  });

  it("an image that is ready is asked for once; a missing one again after a while", async () => {
    let now = 1_000_000;
    vi.spyOn(clock, "now").mockImplementation(() => now);
    expect(await sandbox.depsReady(packages)).toBe(false);
    cloud.images.add(imageName(packages));
    expect(await sandbox.depsReady(packages)).toBe(false);
    now += 30_000;
    expect(await sandbox.depsReady(packages)).toBe(true);
    now += 3_600_000;
    expect(await sandbox.depsReady(packages)).toBe(true);
    expect(cloud.calls).toEqual(["image", "image"]);
  });

  it("no answer about an image is not taken for a missing one, and is asked again after a while", async () => {
    let now = 1_000_000;
    vi.spyOn(clock, "now").mockImplementation(() => now);
    cloud.fail.template = new e2b.RateLimitError("slow down");
    expect(await getHealth(sandbox)).toMatchObject({ ready: true, depsMissing: [], action: null });
    cloud.fail.template = undefined;
    expect(await sandbox.depsReady(packages)).toBe(true);
    now += 30_000;
    expect(await sandbox.depsReady(packages), "now it is known to be missing").toBe(false);
    expect((await getHealth(sandbox)).action).toMatch(/npm run setup:hosted/);
  });
});

describe("over time", () => {
  let now: number;
  const MIN = 60_000;
  beforeEach(async () => {
    now = Date.parse("2026-01-01T10:00:00Z");
    vi.spyOn(clock, "now").mockImplementation(() => now);
    await sandbox.start(spec);
  });
  const pass = async (minutes: number, of = sandbox) => {
    for (const end = now + minutes * MIN; now < end; ) {
      now += MIN / 4;
      await of.tend();
    }
  };

  it("a paused round is there, is not woken by the page asking, and goes on with its files", async () => {
    const [m] = cloud.machines;
    fs.writeFileSync(m.at("typed.txt"), "typed\n");
    await pass(10);
    expect(m.paused).toBe(true);
    expect(await sandbox.status(ID)).toBe("running");
    expect(m.paused).toBe(true);
    await sandbox.pull(ID);
    expect(fs.readFileSync(here("typed.txt"), "utf8")).toBe("typed\n");
    await pass(10);
    await sandbox.push(ID, [{ path: "saved.txt", content: Buffer.from("saved") }]);
    expect(fs.readFileSync(m.at("saved.txt"), "utf8")).toBe("saved");
    expect(cloud.machines).toHaveLength(1);
  });

  it("the page looking by itself brings changes, but neither keeps a round awake nor wakes it", async () => {
    const [m] = cloud.machines;
    fs.writeFileSync(m.at("made.txt"), "made\n");
    await glanceAtFiles(sandbox, ID);
    expect(fs.readFileSync(here("made.txt"), "utf8")).toBe("made\n");
    for (let minute = 0; minute < 10; minute++) {
      expect(m.paused, `minute ${minute}`).toBe(false);
      await pass(1);
      await glanceAtFiles(sandbox, ID);
    }
    expect(m.paused).toBe(true);
    // Together with someone who opens a file, in either order, that one is served as ever.
    for (const both of [[glanceAtFiles, pullFiles], [pullFiles, glanceAtFiles]]) {
      await Promise.all(both.map((look) => look(sandbox, ID)));
      expect(m.paused).toBe(false);
      await pass(10);
      expect(m.paused).toBe(true);
    }
    // Paused at the service, which this server has not noticed yet.
    await sandbox.pull(ID);
    m.pause();
    await glanceAtFiles(sandbox, ID);
    expect(m.paused).toBe(true);
  });

  it("one that was paused by its limit, unknown to the server, goes on too", async () => {
    now += 16 * MIN;
    fs.writeFileSync(cloud.machines[0].at("typed.txt"), "typed\n");
    await sandbox.pull(ID);
    expect(fs.existsSync(here("typed.txt"))).toBe(true);
    cloud.machines[0].pause(); // by hand, on the service's page
    await sandbox.pull(ID);
    expect(cloud.machines).toHaveLength(1);
    expect(cloud.machines[0].paused).toBe(false);
  });

  it("a paused one that was deleted is replaced from the copy", async () => {
    await pass(10);
    await cloud.machines[0].kill();
    expect(await sandbox.status(ID)).toBe("missing");
    await sandbox.ensure(spec);
    expect(cloud.alive()).toHaveLength(1);
  });

  it("a paused one is not replaced while the service does not answer", async () => {
    await pass(10);
    cloud.fail.connect = offline();
    await expect(sandbox.ensure(spec)).rejects.toThrow(/could not be reached/);
    expect(cloud.machines).toHaveLength(1);
    cloud.fail.connect = undefined;
    await sandbox.ensure(spec);
    expect(cloud.machines).toHaveLength(1);
  });

  it("a paused one is removed with its round", async () => {
    await pass(10);
    await sandbox.stop(ID);
    expect(cloud.alive()).toEqual([]);
  });

  describe("the server starts again", () => {
    it("open rounds go on with what was typed last; ended and unknown ones, and runs, are removed", async () => {
      const add = (id: string, kind: "round" | "run") => (sandbox as any).create([packages], kind, id, 15 * MIN);
      await add("ended1", "round");
      await add(ID, "run");
      fs.writeFileSync(cloud.machines[0].at("typed.txt"), "typed as it stopped\n");
      const again = make();
      expect(await again.cleanupOrphans([ID])).toBe(2);
      expect(cloud.alive()).toEqual([cloud.machines[0]]);
      await again.pull(ID);
      expect(fs.readFileSync(here("typed.txt"), "utf8")).toBe("typed as it stopped\n");
    });

    it("a round that nobody comes back to is paused", async () => {
      const again = make();
      await again.cleanupOrphans([ID]);
      await pass(10, again);
      expect(cloud.machines[0].paused).toBe(true);
      expect(await again.status(ID)).toBe("running");
    });

    it("a paused round is left asleep", async () => {
      await pass(10);
      const again = make();
      expect(await again.cleanupOrphans([ID])).toBe(0);
      expect(cloud.machines[0].paused).toBe(true);
      await again.ensure(spec);
      expect(cloud.machines).toHaveLength(1);
    });

    it("what this server started meanwhile stays", async () => {
      const again = make();
      await again.start({ ...spec, attemptId: "new1" });
      expect(await again.cleanupOrphans([])).toBe(1);
      expect(cloud.alive()).toEqual([cloud.machines[1]]);
    });

    it("another installation's machines are neither found nor removed", async () => {
      const other = make({ installation: () => "office" });
      expect(await other.cleanupOrphans([])).toBe(0);
      expect(await other.status(ID)).toBe("missing");
      expect(cloud.alive()).toHaveLength(1);
      expect(await sandbox.status(ID)).toBe("running");
    });

    it("without a key, or without an answer, nothing happens", async () => {
      expect(await make({ apiKey: undefined }).cleanupOrphans([])).toBe(0);
      cloud.fail.kill = offline();
      expect(await make().cleanupOrphans([])).toBe(0);
    });
  });

  it("the time it ran is told, without the time it was paused, also across a restart", async () => {
    const store = new FsStore(path.join(tmp, "attempts"));
    await store.create({ id: ID, challengeId: "movie-watchlist", bugIds: [], targetTests: [], status: "active", createdAt: "", endedAt: null, lastScore: null });
    const onUse: E2BSandboxOptions["onUse"] = ({ attemptId, kind, ...ran }) => store.addCloudUse(attemptId, kind, ran);
    const usage = async () => (await store.get(ID))!.cloudUsage;
    await sandbox.stop(ID);
    const first = make({ onUse });
    await first.start(spec);
    await pass(10, first); // paused after 10
    now += 60 * MIN;
    await first.pull(ID);
    now += 5 * MIN;
    await first.tend();
    const counted = (await usage())!.round!;
    expect(counted).toMatchObject({ seconds: 900, vcpuSeconds: 1800, gibSeconds: 1800 });
    // The server stops here. Its machine is paused by its limit 15 minutes later.
    now += 60 * MIN;
    const second = make({ onUse });
    await second.cleanupOrphans([ID]);
    expect((await usage())!.round!.seconds).toBe(1800);
    const outDir = path.join(tmp, "out");
    fs.mkdirSync(outDir);
    await second.runOnce({ attemptId: ID, runId: "1", workDir: spec.workspaceDir, outDir, deps: [packages] }, ["true"], { onOutput: () => {} });
    await second.stop(ID);
    expect((await usage())!.round!.seconds, "paused when it was removed").toBe(1800);
    expect((await usage())!.runs).toMatchObject({ seconds: 0 });
  });
});

describe("limits", () => {
  const blocked = () => Object.assign(new e2b.SandboxError("403: team is blocked: credits exhausted"), { statusCode: 403 });

  it("over HTTP: a round too many is refused with the reason and leaves nothing; a final run waits", async () => {
    const store = new FsStore(path.join(tmp, "attempts"));
    const own = make({ maxSandboxes: 2, workspaceDir: (id) => workspaceDir(store, id), onUse: ({ attemptId, kind, ...ran }) => store.addCloudUse(attemptId, kind, ran) });
    for (const c of listChallenges()) cloud.images.add(imageName(packagesOf(c)));
    const deps = { sandbox: own, store, assistant: noAssistant() };
    const server = createApp(deps).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const call = async (method: string, url: string, body?: unknown) => {
      const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${url}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, text: await r.text() };
    };
    try {
      const first = await call("POST", "/attempts", { challengeId: "movie-watchlist" });
      expect(first.status).toBe(201);
      const { id } = JSON.parse(first.text);
      const refused = await call("POST", "/attempts", { challengeId: "movie-watchlist" });
      expect(refused.status).toBe(503);
      expect(JSON.parse(refused.text).error).toMatch(/cloud sandboxes for rounds are in use[^]*Try again later/);
      expect((await store.list()).map((r) => r.id)).toEqual([id]);
      expect(fs.readdirSync(store.attemptDir(id) + "/..")).toEqual([id]);
      expect(cloud.alive()).toHaveLength(1);

      // What the page asks by itself is no use of the round; what the candidate opens is.
      const pull = vi.spyOn(own, "pull");
      for (const url of ["tree?auto=1", "file?path=package.json&auto=1", "tree", "file?path=package.json"]) {
        expect((await call("GET", `/attempts/${id}/${url}`)).status).toBe(200);
      }
      expect(pull.mock.calls.map(([, opts]) => !!opts?.glance)).toEqual([true, true, false, false]);
      pull.mockRestore();

      // Both places are taken: an ordinary run is refused, the final one waits.
      const places = (own as any).places;
      const other = await places.run();
      const run = await call("POST", `/attempts/${id}/test-runs`);
      expect(run.status).toBe(503);
      expect(run.text).toMatch(/All cloud sandboxes are in use/);
      const more = await places.run().catch(() => null);
      expect(more).toBeNull();
      const { rec, challenge } = await requireAttempt(deps, id);
      let done = false;
      const takenByRound = () => places.round(true); // as if another round had its place at once
      const stop = own.stop.bind(own);
      let hold: (() => void) | undefined;
      own.stop = async (x) => { await stop(x); hold ??= takenByRound(); };
      const finishing = finishAttempt(deps, rec, challenge, () => {}).then(() => (done = true));
      await new Promise((r) => setTimeout(r, 200));
      expect(done).toBe(false);
      other();
      await finishing;
      expect((await store.readEvents(id)).some((e) => e.type === "test-run")).toBe(true);
      expect(cloud.alive()).toEqual([]);

      const recorded = (await store.get(id))!.cloudUsage!;
      expect(recorded.round!.seconds).toBeGreaterThan(0);
      expect(recorded.runs!.seconds).toBeGreaterThan(0);
      for (const url of [`/attempts/${id}`, `/attempts/${id}/final-run`]) {
        const shown = await call("GET", url);
        expect(shown.status).toBe(200);
        expect(shown.text).not.toMatch(/cloudUsage|vcpu|gibSeconds/i);
      }
      expect(first.text).not.toMatch(/cloudUsage|vcpu/i);

      // The report does not change with it, and does not show it.
      const after = (await store.get(id))!;
      const withUse = await writeReport(deps, after, challenge, "finished");
      const without = await writeReport(deps, { ...after, cloudUsage: undefined }, challenge, "finished");
      expect({ ...withUse, generatedAt: "" }).toEqual({ ...without, generatedAt: "" });
      expect(JSON.stringify(withUse)).not.toMatch(/cloudUsage|vcpu|gibSeconds/i);
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  }, 30_000);

  it("used-up credit is named, and the files of the round are kept", async () => {
    await sandbox.start(spec);
    cloud.fail.create = cloud.fail.connect = cloud.fail.pause = cloud.fail.extend = blocked();
    await expect(sandbox.start({ ...spec, attemptId: "new1" })).rejects.toThrow(/its credit is used up/);
    expect(log.mock.calls.flat().filter((l: unknown) => String(l).startsWith("[alert]")), "the owner is told, once").toEqual([expect.stringContaining("E2B runs no more sandboxes")]);
    const now = Date.now() + 11 * 60_000;
    vi.spyOn(clock, "now").mockImplementation(() => now);
    await sandbox.tend();
    cloud.machines[0].pause();
    await expect(sandbox.pull(ID)).rejects.toThrow(/its credit is used up[^]*files of your rounds are kept/);
    expect(await sandbox.status(ID)).toBe("running");
    expect(fs.readFileSync(here("src/a.js"), "utf8")).toBe("one\n");
    expect(cloud.machines).toHaveLength(1);
  });

  it("a place is given back when the start fails", async () => {
    const own = make({ maxSandboxes: 2 });
    for (const error of [offline(), blocked(), new e2b.RateLimitError("too many")]) {
      cloud.fail.create = error;
      await expect(own.start(spec)).rejects.toThrow();
    }
    cloud.fail.create = undefined;
    await own.start(spec);
  });
});
