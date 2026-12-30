import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { loadChallenge, type Challenge } from "../src/challenges.js";
import { clock } from "../src/clock.js";
import { config } from "../src/config.js";
import { finishForTimeUp } from "../src/finish.js";
import { getHealth } from "../src/health.js";
import { SandboxError, type Sandbox, type Todo } from "../src/sandbox/Sandbox.js";
import { UnusableFiles } from "../src/sandbox/untrusted.js";
import { loadStage } from "../src/stages.js";
import { FsStore } from "../src/store/FsStore.js";
import { attachTerminals } from "../src/terminal.js";
import { fakeAssistant, stubSandbox } from "./helpers.js";

// A sandbox with files of its own, played by a stand-in that writes down every call. What a
// command "in the sandbox" changed waits in `there` and reaches the server only with a pull.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-sync-")));
const savedDir = config.challengesDir;
vi.setConfig({ testTimeout: 30_000 });

const REASON = "The connection was lost.";
let calls: string[] = [];
let there: Record<string, string> = {};
let broken: { pull?: boolean; push?: boolean } = {};
let pullMs = 0;
let atPush: () => void = () => {};
let todo: Todo | null = null;
/** Prints into the terminal that was opened last. */
let print: (text: string) => void = () => {};

const workspace = (id: string, ...p: string[]) => path.join(root, id, "workspace", ...p);
const sandbox: Sandbox = {
  ...stubSandbox(),
  available: async () => ({ engine: !todo, image: todo ? "missing" : "current", todo }),
  pull: async (id) => {
    if (pullMs) await new Promise((r) => setTimeout(r, pullMs));
    calls.push("pull");
    if (broken.pull) throw new SandboxError(REASON);
    for (const [file, content] of Object.entries(there)) fs.writeFileSync(workspace(id, file), content);
    there = {};
  },
  push: async (_id, changes) => {
    calls.push(`push ${changes.map((c) => c.path).join(" ")}`);
    atPush();
    if (broken.push) throw new SandboxError(REASON);
  },
  stop: async () => void calls.push("stop"),
  runOnce: async (spec) => {
    calls.push(`run ${fs.readFileSync(path.join(spec.workDir, "words/text.py"), "utf8").trim().split("\n").at(-1)}`);
    const names = [1, 2, 3].filter((n) => fs.existsSync(path.join(spec.workDir, `tests/test_stage_${n}.py`))).flatMap((n) => loadStage(challenge, n).tests);
    const cases = names.map((n) => `<testcase classname="${n.split(" ")[0]}" name="${n.split(" ")[1]}" time="0"></testcase>`);
    fs.writeFileSync(path.join(spec.outDir, "junit.xml"), `<testsuites><testsuite name="pytest" tests="${names.length}">${cases.join("")}</testsuite></testsuites>`);
    return { exitCode: 0, timedOut: false, output: "" };
  },
  openShell: async () => {
    calls.push("openShell");
    return {
      onData: (listener) => { print = (text) => listener(Buffer.from(text)); },
      onExit: () => {}, write: () => {}, resize: () => {}, kill: () => void calls.push("kill"),
    };
  },
};

let challenge: Challenge;
let assistant: ReturnType<typeof fakeAssistant>;
let deps: Deps;
let server: http.Server;
let base: string;

const api = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(`${base}/api${url}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, body: text.startsWith("{") ? JSON.parse(text) : null };
};
const start = async (extra: object = {}): Promise<string> => {
  const r = await api("POST", "/attempts", { challengeId: "word-tools", assistant: { enabled: true, context: "full-repo" }, ...extra });
  expect(r.status, r.text).toBe(201);
  calls = [];
  return r.body.id;
};
const save = (id: string, content: string, baseVersion?: string | null) => api("PUT", `/attempts/${id}/file?path=words/text.py`, { content, baseVersion });
const read = (id: string) => api("GET", `/attempts/${id}/file?path=words/text.py`);
const types = async (id: string) => (await deps.store.readEvents(id)).map((e) => e.type);
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
  for (let i = 0; i < 200; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
};
const refused = (r: { status: number; body: any }) => {
  expect(r.status).toBe(503);
  expect(r.body.error).toBe(`The files could not be brought in step with the sandbox. ${REASON}`);
};
const connect = async (id: string) => {
  const ws = new WebSocket(`${base.replace("http", "ws")}/api/attempts/${id}/terminal?cols=80&rows=24`, { headers: { Origin: base } });
  const got: any[] = [];
  ws.on("message", (d, binary) => got.push(binary ? d.toString() : JSON.parse(d.toString())));
  await new Promise((r, no) => (ws.once("open", r), ws.once("error", no)));
  return { ws, got };
};
/** What the sandbox's shell prints around a command. */
const command = (text: string, exit = 0) => `\x1b]697;C;${Buffer.from(text).toString("base64")}\x07\x1b]697;D;${exit}\x07`;

beforeAll(async () => {
  config.challengesDir = path.join(import.meta.dirname, "fixtures/staged");
  challenge = loadChallenge("word-tools")!;
  assistant = fakeAssistant();
  deps = { sandbox, store: new FsStore(root), assistant };
  server = createApp(deps).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const terminals = attachTerminals(server, deps);
  deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  calls = [];
  there = {};
  broken = {};
  pullMs = 0;
  atPush = () => {};
  todo = null;
});
afterEach(() => {
  clock.now = () => Date.now();
  vi.restoreAllMocks();
});
afterAll(() => {
  config.challengesDir = savedDir;
  server?.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("what the sandbox changed is seen", () => {
  it("by the file tree and the editor", async () => {
    const id = await start();
    there = { "made-there.txt": "x" };
    expect((await api("GET", `/attempts/${id}/tree`)).body.tree.map((n: any) => n.name)).toContain("made-there.txt");
    there = { "words/text.py": "changed there" };
    expect((await read(id)).body.content).toBe("changed there");
    expect(calls).toEqual(["pull", "pull"]);
  });

  it("by the check for a stale save", async () => {
    const id = await start();
    const { version } = (await read(id)).body;
    there = { "words/text.py": "changed there" };
    calls = [];
    expect(await save(id, "mine", version)).toMatchObject({ status: 409, body: { conflict: true } });
    expect(calls).toEqual(["pull"]); // refused, so nothing went to the sandbox
    expect(fs.readFileSync(workspace(id, "words/text.py"), "utf8")).toBe("changed there");
  });

  it("by a scored run", async () => {
    const id = await start();
    there = { "words/text.py": "fixed there" };
    await api("POST", `/attempts/${id}/test-runs`);
    expect(calls.slice(0, 2)).toEqual(["pull", "run fixed there"]);
  });

  it("by the assistant, before its first word", async () => {
    const id = await start();
    there = { "words/text.py": "written there" };
    let seen = "";
    vi.spyOn(console, "error").mockImplementation(() => {}); // the scripted model has no answer; none is needed
    vi.spyOn(deps.store, "appendEvent").mockImplementationOnce(async function (this: any, ...a: any[]) {
      seen = fs.readFileSync(workspace(id, "words/text.py"), "utf8"); // the prompt's own log entry comes first
      return FsStore.prototype.appendEvent.apply(deps.store, a as any);
    });
    await api("POST", `/attempts/${id}/assistant/turns`, { text: "What does the code say?" });
    expect(calls).toEqual(["pull"]);
    expect(seen).toBe("written there");
  });

  it("by the report of a round that is ended without finishing", async () => {
    const id = await start();
    there = { "words/text.py": "last words" };
    expect((await api("DELETE", `/attempts/${id}`)).body.status).toBe("ended");
    expect(calls).toEqual(["pull", "stop"]);
    expect(fs.readFileSync(workspace(id, "words/text.py"), "utf8")).toBe("last words");
  });

  it("by the final run, and after it nothing is asked of a sandbox that is gone", async () => {
    const id = await start();
    there = { "words/text.py": "final words" };
    await api("POST", `/attempts/${id}/finish`);
    expect(calls).toEqual(["pull", "stop", "run final words"]);
    calls = [];
    expect((await read(id)).body.content).toBe("final words");
    expect((await api("GET", `/attempts/${id}/tree`)).status).toBe(200);
    expect(calls).toEqual([]);
  });

  it("by the final run when the time ran out", async () => {
    const id = await start({ assistant: undefined, templateId: "staged-build" });
    there = { "words/text.py": "in the last second" };
    const late = Date.now() + 46 * 60_000;
    clock.now = () => late;
    await finishForTimeUp(deps, id);
    expect(calls).toEqual(["pull", "stop", "run in the last second"]);
  });
});

describe("what the server changed is in the sandbox", () => {
  it("before a save is confirmed, and before the server's copy has it", async () => {
    const id = await start();
    let copy = "";
    atPush = () => { copy = fs.readFileSync(workspace(id, "words/text.py"), "utf8"); };
    expect((await save(id, "edited here")).status).toBe(200);
    expect(calls).toEqual(["pull", "push words/text.py"]);
    expect(copy).not.toBe("edited here");
    expect(fs.readFileSync(workspace(id, "words/text.py"), "utf8")).toBe("edited here");
  });

  it("when a stage unlocks", async () => {
    const id = await start();
    expect((await api("POST", `/attempts/${id}/test-runs`)).text).toContain('"unlocked":{"number":2');
    expect(calls).toEqual(["pull", expect.stringMatching(/^run /), "push tasks/stage-2.md tests/test_stage_2.py"]);
  });
});

describe("the terminal", () => {
  it("tells the page to read the files again only once they are here", async () => {
    const id = await start();
    const { ws, got } = await connect(id);
    await until(() => calls.includes("openShell"), "the shell");
    await new Promise((r) => setTimeout(r, 50));
    pullMs = 200;
    there = { "words/text.py": "by a command" };
    print(command("make"));
    await new Promise((r) => setTimeout(r, 100));
    expect(got).toEqual([]);
    await until(() => got.length > 0, "the message");
    expect(got).toEqual([{ type: "cmd" }]);
    expect(fs.readFileSync(workspace(id, "words/text.py"), "utf8")).toBe("by a command");
    ws.close();
    await until(() => calls.includes("kill"), "the shell to close");
  });

  it("logs the command and still tells the page when the files cannot be read; the page then gets the reason", async () => {
    const id = await start();
    const { ws, got } = await connect(id);
    await until(() => calls.includes("openShell"), "the shell");
    await new Promise((r) => setTimeout(r, 50));
    broken = { pull: true };
    print(command("make", 2));
    await until(() => got.length > 0, "the message");
    refused(await api("GET", `/attempts/${id}/tree`));
    expect((await deps.store.readEvents(id)).at(-1)).toMatchObject({ type: "terminal-cmd", data: { command: "make", exitStatus: 2 } });
    ws.close();
  });
});

describe("when the files cannot be brought in step, the action is refused with the reason", () => {
  it("reading", async () => {
    const id = await start();
    broken = { pull: true };
    refused(await read(id));
    refused(await api("GET", `/attempts/${id}/tree`));
  });

  it("saving: nothing is written, and the same save works once the sandbox is back", async () => {
    const id = await start();
    const { version, content } = (await read(id)).body;
    for (const b of [{ pull: true }, { push: true }]) {
      broken = b;
      refused(await save(id, "edited here", version));
      expect(fs.readFileSync(workspace(id, "words/text.py"), "utf8")).toBe(content);
    }
    expect(await types(id)).toEqual(["attempt-start"]);
    broken = {};
    expect((await save(id, "edited here", version)).status).toBe(200);
  });

  it("a test run: nothing runs, the score stays, and the next run may start", async () => {
    const id = await start();
    broken = { pull: true };
    refused(await api("POST", `/attempts/${id}/test-runs`));
    expect(calls).toEqual(["pull"]);
    expect((await deps.store.get(id))!.lastScore).toBeNull();
    broken = {};
    expect((await api("POST", `/attempts/${id}/test-runs`)).text).toContain('"status":"scored"');
  });

  it("a prompt: it is not logged and costs no message", async () => {
    const id = await start();
    broken = { pull: true };
    refused(await api("POST", `/attempts/${id}/assistant/turns`, { text: "Hello" }));
    expect(await types(id)).toEqual(["attempt-start"]);
    expect((await deps.store.get(id))!.assistantUsage!.messagesUsed).toBe(0);
  });

  it("finishing and ending: the round goes on", async () => {
    const id = await start();
    broken = { pull: true };
    refused(await api("POST", `/attempts/${id}/finish`));
    refused(await api("DELETE", `/attempts/${id}`));
    expect(calls).toEqual(["pull", "pull"]);
    expect((await deps.store.get(id))!.status).toBe("active");
    broken = {};
    expect((await api("POST", `/attempts/${id}/finish`)).text).toContain('"status":"scored"');
  });

  it("time running out: the round is frozen, its sandbox is kept, and the final run waits for the files", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const id = await start({ assistant: undefined, templateId: "staged-build" });
    there = { "words/text.py": "in the last second" };
    broken = { pull: true };
    const late = Date.now() + 46 * 60_000;
    clock.now = () => late;
    await finishForTimeUp(deps, id);
    expect(calls).toEqual(["pull"]);
    expect((await deps.store.get(id))!.status).toBe("finishing");
    broken = {};
    await api("GET", `/attempts/${id}`);
    await until(async () => (await types(id)).includes("test-run"), "the final run");
    expect(calls).toEqual(["pull", "pull", "stop", "run in the last second"]);
  });

  it("time running out with files that can never be taken: the round finishes without them, and says so", async () => {
    const id = await start({ assistant: undefined, templateId: "staged-build" });
    await api("GET", `/attempts/${id}/tree`);
    calls = [];
    vi.spyOn(sandbox, "pull").mockRejectedValue(new UnusableFiles('"big.bin" is larger than 10 MB, the most one file may have.'));
    // While the candidate can still correct it, it is refused with the reason.
    const r = await api("POST", `/attempts/${id}/finish`);
    expect(r).toMatchObject({ status: 503, body: { error: expect.stringContaining('"big.bin" is larger than 10 MB') } });
    const late = Date.now() + 46 * 60_000;
    clock.now = () => late;
    await finishForTimeUp(deps, id);
    expect(calls[0]).toBe("stop");
    expect(calls[1]).toMatch(/^run /);
    expect((await types(id)).slice(1, 4)).toEqual(["finish", "files-left", "test-run"]);
    await api("POST", `/attempts/${id}/explanations`, { skip: true });
    const report = (await api("GET", `/attempts/${id}/report`)).body;
    expect(JSON.stringify(report)).toContain("The last files could not be taken from the sandbox");
  });

  it("a stage: the run counts, and the stage arrives with the next request", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const id = await start();
    broken = { push: true };
    const result = (await api("POST", `/attempts/${id}/test-runs`)).text;
    expect(result).toContain('"status":"scored"');
    expect(result).toContain("The next stage could not be added. Run the tests again.");
    broken = {};
    calls = [];
    expect((await api("GET", `/attempts/${id}`)).body.stages.unlocked).toHaveLength(2);
    expect(calls).toEqual(["push tasks/stage-2.md tests/test_stage_2.py"]);
    expect(await types(id)).toEqual(["attempt-start", "test-run", "stage-unlock"]);
  });

  it("an unexpected error is not shown to the candidate", async () => {
    const id = await start();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(sandbox, "pull").mockRejectedValueOnce(new Error("token abc123 refused at /home/me"));
    const r = await read(id);
    expect(r.status).toBe(503);
    expect(r.text).not.toMatch(/abc123|home/);
  });
});

it("two Finish requests at once make one final run", async () => {
  const id = await start();
  pullMs = 100;
  const both = await Promise.all([1, 2].map(() => api("POST", `/attempts/${id}/finish`)));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(calls.filter((c) => c.startsWith("run"))).toHaveLength(1);
});

it("a sandbox that is not ready speaks for itself everywhere", async () => {
  const id = await start();
  todo = { title: "Wake the engine", message: "The engine sleeps. Please wake it.", short: "The engine sleeps. Wake it" };
  expect(await getHealth(sandbox)).toMatchObject({ ready: false, title: "Wake the engine", action: "The engine sleeps. Please wake it." });
  expect(await api("POST", `/attempts/${id}/test-runs`)).toMatchObject({ status: 503, body: { error: "The engine sleeps. Wake it, then try again." } });
  expect(await api("POST", "/attempts", { challengeId: "word-tools" })).toMatchObject({ status: 503, body: { error: "The engine sleeps. Please wake it." } });
  const { got } = await connect(id);
  await until(() => got.length > 0, "the terminal's answer");
  expect(got).toEqual([{ type: "error", message: "The engine sleeps. Wake it, then reconnect." }]);
  // Dependencies are checked by the shared code, but what to do is still the sandbox's to say.
  todo = null;
  expect(await getHealth({ ...sandbox, depsReady: async () => false })).toMatchObject({ ready: false, title: "Finish setup", action: "Set up the stub." });
});

describe("one line for each round's files", () => {
  it("two saves of one file from the same version: one is written, the other is told of the conflict", async () => {
    const id = await start();
    const { version } = (await read(id)).body;
    pullMs = 30;
    const both = await Promise.all(["one", "two"].map((t) => save(id, t, version)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await read(id)).body.content).toBe(both[0].status === 200 ? "one" : "two");
    expect((await types(id)).filter((t) => t === "file-save")).toHaveLength(1);
  });

  it("a save during a pull waits for it, and sees what it brought", async () => {
    const id = await start();
    const { version } = (await read(id)).body;
    calls = [];
    pullMs = 100;
    there = { "words/text.py": "changed there" };
    const reading = api("GET", `/attempts/${id}/tree`);
    await new Promise((r) => setTimeout(r, 30));
    expect((await save(id, "mine", version)).status).toBe(409);
    await reading;
    expect(calls).toEqual(["pull", "pull"]);
  });

  it("a save whose answer was lost can simply be repeated", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const id = await start();
    const { version } = (await read(id)).body;
    // It arrives in the sandbox, but the server never hears so.
    vi.spyOn(sandbox, "push").mockImplementationOnce(async (_id, changes) => {
      there = { "words/text.py": changes[0].content!.toString() };
      throw new Error("socket hang up");
    });
    expect((await save(id, "mine", version)).status).toBe(503);
    expect((await save(id, "mine", version)).status).toBe(200);
    expect(await save(id, "other", version)).toMatchObject({ status: 409 });
  });

  it("a save that waited until the round was over reaches neither side", async () => {
    const id = await start();
    const before = fs.readFileSync(workspace(id, "words/text.py"), "utf8");
    pullMs = 150;
    const reading = api("GET", `/attempts/${id}/tree`);
    await new Promise((r) => setTimeout(r, 40));
    const saving = save(id, "too late");
    await new Promise((r) => setTimeout(r, 40));
    await deps.store.update(id, { status: "finishing" });
    await reading;
    expect((await saving).status).toBe(409);
    expect(calls).toEqual(["pull"]);
    // The same when it ends while the save is on its way: the server's copy stays as it was scored.
    await deps.store.update(id, { status: "active" });
    pullMs = 0;
    vi.spyOn(sandbox, "push").mockImplementationOnce(async () => void (await deps.store.update(id, { status: "finishing" })));
    expect((await save(id, "too late")).status).toBe(409);
    expect(fs.readFileSync(workspace(id, "words/text.py"), "utf8")).toBe(before);
  });

  it("a save that is still waiting when the round is finished is refused, and never reaches the sandbox", async () => {
    const id = await start();
    pullMs = 80;
    const finishing = api("POST", `/attempts/${id}/finish`);
    await until(async () => (await deps.store.get(id))!.status !== "active" || calls.length > 0, "the finish to begin");
    pullMs = 0;
    const late = await save(id, "too late");
    await finishing;
    if (late.status !== 200) expect(late.status).toBe(409);
    // Either it was in time and is part of the final run, or it changed nothing.
    const ran = calls.find((c) => c.startsWith("run "))!;
    expect(ran === "run too late").toBe(late.status === 200);
    expect(calls.indexOf("push words/text.py")).toBeLessThan(calls.indexOf("stop"));
  });
});
