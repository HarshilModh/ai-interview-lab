import fs from "node:fs";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import * as e2b from "e2b";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { listChallenges, loadChallenge, packagesOf } from "../src/challenges.js";
import { clock } from "../src/clock.js";
import { config } from "../src/config.js";
import { finishForTimeUp, regenerateReport } from "../src/finish.js";
import { installationIn } from "../src/installation.js";
import { imageName } from "../src/sandbox/cloudImage.js";
import { E2BSandbox } from "../src/sandbox/E2BSandbox.js";
import type { Shell } from "../src/sandbox/Sandbox.js";
import { loadStage } from "../src/stages.js";
import { databaseOn, type Db } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { PgStore } from "../src/store/PgStore.js";
import type { AttemptRecord } from "../src/store/Store.js";
import { attachTerminals } from "../src/terminal.js";
import { fakeE2B } from "./fakeE2B.js";
import { noAssistant, treeOf } from "./helpers.js";
import { pglitePool } from "./pglitePool.js";
import { addOwners, OWNERS } from "./storeContract.js";

// The whole server in hosted mode: rounds in Postgres (PGlite), files in a stand-in for the cloud.
// "Again" is another server on the same database and cloud whose disk is empty.

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-empty-")));
const shipped = config.challengesDir;
const staged = path.join(import.meta.dirname, "fixtures/staged");
let pg: PGlite, db: Db;
let cloud: ReturnType<typeof fakeE2B>;
let errors: string[] = [];
const servers: http.Server[] = [];
vi.setConfig({ testTimeout: 30_000 });

/** These tests are not about signing in (gate.test.ts is), so rounds get their owner here. */
class OwnedStore extends PgStore {
  create = (rec: AttemptRecord, start?: Buffer) => PgStore.prototype.create.call(this, { ...rec, owner: OWNERS[0] }, start);
}
/** Tests pass for every stage whose file is there, and a terminal prints what the test says. */
class Cloud extends E2BSandbox {
  print: (text: string) => void = () => {};
  runOnce: E2BSandbox["runOnce"] = async (spec) => {
    const c = loadChallenge("word-tools")!;
    const names = [1, 2, 3].filter((n) => fs.existsSync(path.join(spec.workDir, `tests/test_stage_${n}.py`))).flatMap((n) => loadStage(c, n).tests);
    const cases = names.map((n) => `<testcase classname="${n.split(" ")[0]}" name="${n.split(" ")[1]}" time="0"/>`);
    fs.writeFileSync(path.join(spec.outDir, "junit.xml"), `<testsuites><testsuite name="pytest" tests="${names.length}">${cases.join("")}</testsuite></testsuites>`);
    return { exitCode: 0, timedOut: false, output: "ran" };
  };
  openShell = async (): Promise<Shell> => ({
    onData: (listener) => { this.print = (text) => listener(Buffer.from(text)); }, onExit: () => {}, write: () => {}, resize: () => {}, kill: () => {},
  });
}

let disks = 0;
/** A server on an empty disk. */
async function serve() {
  const root = path.join(tmp, `disk${++disks}`);
  const store = new OwnedStore(db, root);
  const sandbox = new Cloud({ apiKey: "e2b_made_up", workspaceDir: (id) => path.join(root, id, "workspace"), installation: installationIn(db), library: cloud.library });
  const deps: Deps = { sandbox, store, assistant: noAssistant() };
  const server = createApp(deps).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const terminals = attachTerminals(server, deps);
  deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(`http://${host}/api${url}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, body: text.startsWith("{") ? JSON.parse(text) : null };
  };
  const ok = async (method: string, url: string, body?: unknown) => {
    const r = await call(method, url, body);
    expect(r.status, `${method} ${url}: ${r.text}`).toBeLessThan(300);
    return r;
  };
  return {
    root, store, sandbox, deps, host, call, ok,
    start: async (challengeId: string, more: object = {}): Promise<string> => (await ok("POST", "/attempts", { challengeId, assistant: { enabled: false }, ...more })).body.id,
    save: (id: string, file: string, content: string) => ok("PUT", `/attempts/${id}/file?path=${file}`, { content }),
    read: async (id: string, file: string) => (await ok("GET", `/attempts/${id}/file?path=${file}`)).body.content as string,
    view: async (id: string) => (await ok("GET", `/attempts/${id}`)).body,
    at: (id: string, ...p: string[]) => path.join(root, id, ...p),
    trees: (id: string) => [treeOf(path.join(root, id, "baseline")), treeOf(path.join(root, id, "workspace"))],
    /** Everything the replay shows, at every step. */
    replay: async (id: string) => {
      const timeline = (await ok("GET", `/attempts/${id}/replay`)).body;
      const steps = [];
      for (const { seq } of timeline.steps) {
        const { files } = (await ok("GET", `/attempts/${id}/replay/files?at=${seq}`)).body;
        const contents = [];
        for (const f of files) contents.push((await call("GET", `/attempts/${id}/replay/file?at=${seq}&path=${encodeURIComponent(f.path)}`)).body);
        steps.push({ seq, files, contents });
      }
      return { timeline, steps };
    },
    report: async (id: string) => {
      const { generatedAt: _, ...report } = (await regenerateReport(deps, (await store.get(id))!, loadChallenge((await store.get(id))!.challengeId)!)) as any;
      return report;
    },
    types: async (id: string) => (await store.readEvents(id)).map((e) => e.type),
  };
}
type Server = Awaited<ReturnType<typeof serve>>;
const machine = () => cloud.alive().at(-1)!;
const offline = () => new e2b.SandboxUnreachableError("fetch failed");
const rounds = async () => (await db.query<{ id: string }>("select id from rounds")).length;

beforeAll(async () => {
  pg = new PGlite();
  db = databaseOn(pglitePool(pg));
  await migrate(db);
  await addOwners(db);
});
beforeEach(() => {
  config.challengesDir = staged;
  cloud = fakeE2B();
  for (const dir of [shipped, staged]) {
    config.challengesDir = dir;
    for (const c of listChallenges()) cloud.images.add(imageName(packagesOf(c)));
  }
  errors = [];
  vi.spyOn(console, "error").mockImplementation((...a) => void errors.push(a.join(" ")));
});
afterEach(() => {
  clock.now = () => Date.now();
  vi.restoreAllMocks();
  cloud.remove();
});
afterAll(async () => {
  config.challengesDir = shipped;
  for (const s of servers) { s.closeAllConnections(); s.close(); }
  await pg.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A staged round that is played to its end: a save, a new file, a deleted one, and an edit in the terminal. */
async function playStaged(s: Server): Promise<string> {
  const id = await s.start("word-tools");
  await s.save(id, "words/text.py", "# one\n");
  await s.ok("POST", `/attempts/${id}/test-runs`);
  await s.save(id, "words/text.py", "# two\n");
  await s.save(id, "notes/new.md", "é\n");
  fs.rmSync(machine().at("words/__init__.py"));
  fs.writeFileSync(machine().at("terminal.txt"), "typed there\n");
  return id;
}

describe("a round that is over", () => {
  it("staged: files, report and replay are the same, also when the challenge was changed since", async () => {
    const s = await serve();
    const id = await playStaged(s);
    await s.ok("POST", `/attempts/${id}/finish`);
    await s.ok("POST", `/attempts/${id}/explanations`, { skip: true });
    const before = { trees: s.trees(id), replay: await s.replay(id), report: await s.report(id) };
    expect(before.trees[1]).toMatchObject({ "terminal.txt": expect.anything(), "notes/new.md": expect.anything() });
    expect(before.trees[1]["words/__init__.py"]).toBeUndefined();
    expect(before.trees[0]["tests/test_stage_2.py"], "a stage was unlocked").toBeDefined();

    // Every file of the challenge that a round is made of is another one now.
    const changed = path.join(tmp, "changed");
    fs.cpSync(staged, changed, { recursive: true });
    for (const f of ["solution/requirements.txt", "solution/tests/test_base.py", "stages/longest-word/files/tests/test_stage_2.py"]) {
      fs.appendFileSync(path.join(changed, "word-tools", f), "# changed\n");
    }
    config.challengesDir = changed;
    const again = await serve();
    expect(await again.replay(id)).toEqual(before.replay);
    expect(again.trees(id)).toEqual(before.trees);
    config.challengesDir = staged;
    expect(await again.report(id)).toEqual(before.report);
    expect((await again.view(id)).filesRestored).toBeNull();
    expect(await again.types(id)).toEqual(await s.types(id));
    expect(errors).toEqual([]);
  });

  it("bug fixing, ended early: also what was changed in the terminal at the very end", async () => {
    config.challengesDir = shipped;
    const s = await serve();
    const id = await s.start("movie-watchlist");
    const [file] = Object.keys(treeOf(s.at(id, "workspace"))).filter((p) => /^src\/.*\.ts$/.test(p));
    await s.save(id, file, "// mine\n");
    fs.appendFileSync(machine().at(file), "// and from the terminal\n");
    await s.ok("DELETE", `/attempts/${id}`);
    const before = { trees: s.trees(id), replay: await s.replay(id), report: await s.report(id) };
    const again = await serve();
    expect(await again.replay(id)).toEqual(before.replay);
    expect(again.trees(id)).toEqual(before.trees);
    expect(await again.report(id)).toEqual(before.report);
    expect(fs.readFileSync(again.at(id, "workspace", file), "utf8")).toBe("// mine\n// and from the terminal\n");
  });
});

describe("a round that goes on", () => {
  it("comes back with what was saved and what was changed in the terminal, and nothing is lost", async () => {
    const s = await serve();
    const id = await playStaged(s);
    fs.writeFileSync(machine().at("run.sh"), "#!/bin/sh\n", { mode: 0o755 });
    const again = await serve();
    expect(await again.sandbox.cleanupOrphans((await again.store.unfinished()).map((r) => r.id)), "its sandbox is kept").toBe(0);
    const view = await again.view(id);
    expect(view).toMatchObject({ status: "active", sandbox: "running", filesRestored: null });
    expect(await again.read(id, "terminal.txt")).toBe("typed there\n");
    expect(await again.read(id, "words/text.py")).toBe("# two\n");
    expect(treeOf(again.at(id, "workspace"))).toEqual(treeOf(machine().at()));
    expect(cloud.machines).toHaveLength(1);
    // And it goes on: a save reaches the same sandbox, and the round can be finished.
    await again.save(id, "words/text.py", "# three\n");
    expect(fs.readFileSync(machine().at("words/text.py"), "utf8")).toBe("# three\n");
    await again.ok("POST", `/attempts/${id}/finish`);
    await again.ok("POST", `/attempts/${id}/explanations`, { skip: true });
    expect(await again.types(id)).not.toContain("files-restored");
    expect(cloud.alive()).toEqual([]);
  });

  it("without its sandbox: the last saved versions, a notice, a new sandbox, and a note in the report", async () => {
    const s = await serve();
    const id = await playStaged(s);
    await machine().kill();
    const again = await serve();
    const view = await again.view(id);
    expect(view.sandbox).toBe("running");
    expect(Date.parse(view.filesRestored)).toBeGreaterThan(Date.now() - 60_000);
    expect(await again.read(id, "words/text.py")).toBe("# two\n");
    expect(await again.read(id, "notes/new.md")).toBe("é\n");
    expect((await again.call("GET", `/attempts/${id}/file?path=terminal.txt`)).status).toBe(404);
    expect(treeOf(machine().at()), "the new one starts from them").toEqual(treeOf(again.at(id, "workspace")));
    expect((await again.types(id)).filter((t) => t === "files-restored")).toHaveLength(1);
    await again.ok("POST", `/attempts/${id}/finish`);
    await again.ok("POST", `/attempts/${id}/explanations`, { skip: true });
    expect((await again.ok("GET", `/attempts/${id}/report`)).text).toContain("The files were restored from the last saved versions");
    expect((await again.view(id)).filesRestored).toBeNull();
  });

  it("while its sandbox cannot be reached: no new one, no old files taken for new ones, and all is there afterwards", async () => {
    const s = await serve();
    const id = await playStaged(s);
    const again = await serve();
    cloud.fail.list = offline();
    expect((await again.call("GET", `/attempts/${id}/file?path=words/text.py`)).status).toBe(503);
    expect((await again.call("GET", `/attempts/${id}/tree?auto=1`)).status, "not even when the page looks by itself").toBe(503);
    expect((await again.call("POST", `/attempts/${id}/test-runs`)).text).not.toContain('"status":"scored"');
    cloud.fail.list = undefined;
    expect(await again.read(id, "terminal.txt")).toBe("typed there\n");
    expect((await again.view(id)).filesRestored).toBeNull();
    expect(cloud.machines).toHaveLength(1);
  });

  it("paused and not to be continued now: the page looking by itself is not shown the older files as if they were all", async () => {
    const s = await serve();
    const id = await playStaged(s);
    machine().pause();
    const again = await serve();
    cloud.fail.connect = offline();
    expect((await again.call("GET", `/attempts/${id}/tree?auto=1`)).status).toBe(503);
    cloud.fail.connect = undefined;
    expect((await again.ok("GET", `/attempts/${id}/tree?auto=1`)).text).toContain("terminal.txt");
  });

  it("a sandbox found missing only after it could not be reached still counts as lost", async () => {
    const s = await serve();
    const id = await playStaged(s);
    await machine().kill();
    const again = await serve();
    vi.spyOn(again.sandbox, "pull").mockRejectedValueOnce(offline());
    expect(await again.view(id)).toMatchObject({ sandbox: "missing", filesRestored: null });
    expect(cloud.alive(), "no new one yet, which would hide it").toEqual([]);
    expect(await again.view(id)).toMatchObject({ sandbox: "running", filesRestored: expect.any(String) });
  });

  it("finished right after its sandbox answered again: nothing is said to be lost", async () => {
    const s = await serve();
    const id = await playStaged(s);
    const again = await serve();
    vi.spyOn(again.sandbox, "pull").mockRejectedValueOnce(offline());
    await again.ok("POST", `/attempts/${id}/finish`);
    await again.view(id);
    await again.ok("POST", `/attempts/${id}/explanations`, { skip: true });
    expect(await again.types(id)).not.toContain("files-restored");
    expect(await again.store.readEvents(id).then((e) => JSON.stringify(e.at(-1)))).toContain("terminal.txt");
  });

  it("time ran out while there was no server: it is finished with the terminal's last edit", async () => {
    const s = await serve();
    const id = await s.start("word-tools");
    await s.store.update(id, { deadline: new Date(Date.now() + 45 * 60_000).toISOString() });
    fs.writeFileSync(machine().at("late.txt"), "late\n");
    const late = Date.now() + 46 * 60_000;
    clock.now = () => late;
    const again = await serve();
    await finishForTimeUp(again.deps, id);
    expect((await again.store.get(id))!.status).not.toBe("active");
    expect(fs.readFileSync(again.at(id, "workspace/late.txt"), "utf8")).toBe("late\n");
    expect(await again.types(id)).not.toContain("files-restored");
    expect(cloud.alive()).toEqual([]);
  });

  it("the disk is emptied while the server runs: the same", async () => {
    const s = await serve();
    const id = await playStaged(s);
    await s.read(id, "terminal.txt");
    fs.rmSync(s.root, { recursive: true });
    expect(await s.read(id, "terminal.txt")).toBe("typed there\n");
    expect(treeOf(s.at(id, "workspace"))).toEqual(treeOf(machine().at()));
  });
});

describe("making the folders", () => {
  it("many requests at the same moment make them once", async () => {
    const s = await serve();
    const id = await playStaged(s);
    const again = await serve();
    const asked = vi.spyOn(again.store, "getStart");
    await Promise.all([again.view(id), again.ok("GET", `/attempts/${id}/tree`), again.read(id, "terminal.txt"), again.view(id)]);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("what an interrupted server left half made is made again", async () => {
    const s = await serve();
    const id = await playStaged(s);
    const again = await serve();
    for (const half of ["baseline.building", "workspace.building"]) {
      fs.mkdirSync(again.at(id, half), { recursive: true });
      fs.writeFileSync(again.at(id, half, "half.txt"), "half");
    }
    fs.writeFileSync(again.at(id, "workspace.unchecked"), "");
    await again.view(id);
    expect(treeOf(again.at(id, "workspace"))).toEqual(treeOf(machine().at()));
    expect(fs.readdirSync(again.at(id)).filter((f) => f.startsWith("workspace") || f.startsWith("baseline")).sort()).toEqual(["baseline", "workspace"]);
  });

  it("starting files that were tampered with are refused", async () => {
    const s = await serve();
    const id = await playStaged(s);
    await db.query("update round_start set archive = $2 where round = $1", [id, gzipSync('{"listing":1}\nx')]);
    const again = await serve();
    const r = await again.call("GET", `/attempts/${id}`);
    expect(r).toMatchObject({ status: 500, body: { error: "The starting files of this round cannot be read." } });
    expect(fs.existsSync(again.at(id, "workspace"))).toBe(false);
  });
});

describe("starting a round", () => {
  it("leaves nothing in the database when the sandbox does not start", async () => {
    const s = await serve();
    const before = await rounds();
    cloud.fail.create = new e2b.RateLimitError("too many");
    expect((await s.call("POST", "/attempts", { challengeId: "word-tools", assistant: { enabled: false } })).status).toBe(503);
    expect(await rounds()).toBe(before);
  });
  it("leaves no sandbox when it cannot be stored", async () => {
    const s = await serve();
    s.store.create = () => Promise.reject(new Error("no"));
    expect((await s.call("POST", "/attempts", { challengeId: "word-tools", assistant: { enabled: false } })).status).toBe(500);
    expect(cloud.machines).toEqual([]);
  });
});

describe("what belongs to the server", () => {
  it("its name is in the database, one for all servers there", async () => {
    const name = installationIn(db);
    const names = await Promise.all([name(), name(), installationIn(db)(), installationIn(db)()]);
    expect(new Set(names).size).toBe(1);
    expect(names[0]).toMatch(/^[\w-]{36}$/);
  });
  it("is asked for again after the database did not answer", async () => {
    let down = true;
    const name = installationIn({ query: (...a) => (down ? Promise.reject(new Error("away")) : db.query(...a)) } as Db);
    await expect(name()).rejects.toThrow("away");
    down = false;
    expect(await name()).toBe(await installationIn(db)());
  });
  it("what a terminal prints is kept nowhere, and its commands are", async () => {
    const s = await serve();
    const id = await s.start("word-tools");
    const ws = new WebSocket(`ws://${s.host}/api/attempts/${id}/terminal?cols=80&rows=24`, { origin: `http://${s.host}` });
    let screen = "";
    let told = "";
    ws.on("message", (d, binary) => void (binary ? (screen += d.toString()) : (told += d.toString())));
    await new Promise((r, no) => ws.once("open", r).once("error", no));
    await vi.waitFor(() => { s.sandbox.print("PRINTED-SECRET\r\n"); expect(screen).toContain("PRINTED-SECRET"); });
    s.sandbox.print(`\x1b]697;C;${Buffer.from("cat private.txt").toString("base64")}\x07PRINTED-SECRET\x1b]697;D;0\x07`);
    await vi.waitFor(async () => expect((await s.store.readEvents(id)).find((e) => e.type === "terminal-cmd")?.data).toMatchObject({ command: "cat private.txt", exitStatus: 0 }));
    await vi.waitFor(() => expect(told).toContain('"cmd"')); // the files were asked for as well
    ws.close();
    const tables = await db.query<{ name: string }>("select tablename as name from pg_tables where schemaname = 'public'");
    expect(tables.length).toBeGreaterThan(8);
    for (const { name } of tables) expect(JSON.stringify(await db.query(`select t::text as row from "${name}" t`)), name).not.toContain("PRINTED-SECRET");
    expect(fs.readdirSync(s.root, { recursive: true }).filter((f) => String(f).includes("terminal"))).toEqual([]);
  });
});
