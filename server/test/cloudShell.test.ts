import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { Deps } from "../src/attempts.js";
import { ROOT } from "../src/config.js";
import { MarkerParser, type Marker } from "../src/markers.js";
import { CloudShell, GONE, readMarkerFile, ShellGone, UNREACHABLE, type Connection, type RemoteShell } from "../src/sandbox/cloudShell.js";
import { SandboxError } from "../src/sandbox/Sandbox.js";
import { FsStore } from "../src/store/FsStore.js";
import { attachTerminals } from "../src/terminal.js";
import { noAssistant, stubSandbox } from "./helpers.js";

/** Long enough for the shell to connect again, or for what was begun to end. */
const settle = () => new Promise((r) => setTimeout(r, 25));
/** Only what was begun: no timer has passed. */
const tick = () => new Promise((r) => setImmediate(r));
const b64 = (s: string) => Buffer.from(s).toString("base64");

/** A shell in the cloud whose connection the test can break. */
class Remote implements RemoteShell {
  n = 0;
  file = "";
  received = "";
  sizes: string[] = [];
  killed = 0;
  open = 0;
  tries = 0;
  /** What the next tries to connect do. */
  refuse: Error | null = null;
  fileFails: Error | null = null;
  writeFails = false;
  /** Holds the marker file back until the test lets go. */
  gate: Promise<void> = Promise.resolve();
  private current: { onData: (d: Buffer) => void; end: () => void; drop: () => void } | null = null;

  connect = async (onData: (d: Buffer) => void): Promise<Connection> => {
    this.tries++;
    if (this.refuse) throw this.refuse;
    let end!: () => void;
    let drop!: () => void;
    const ended = new Promise<void>((resolve, reject) => { end = resolve; drop = () => reject(new Error("dropped")); });
    ended.catch(() => {});
    const own = (this.current = { onData, end, drop });
    this.open++;
    let closed = false;
    return {
      write: async (d) => {
        if (this.writeFails || this.current !== own) throw new Error("cannot send");
        this.received += d.toString();
      },
      resize: async (s) => void this.sizes.push(`${s.cols}x${s.rows}`),
      ended,
      close: () => { if (!closed) this.open--; closed = true; },
    };
  };
  markers = async () => {
    await this.gate;
    if (this.fileFails) throw this.fileFails;
    return this.file;
  };
  kill = async () => void this.killed++;

  /** Printed, if somebody is connected. */
  print(text: string) { this.current?.onData(Buffer.from(text)); }
  mark(kind: string, value: string) {
    this.n++;
    this.file += `${kind};${value};${this.n}\n`;
    this.print(`\x1b]697;${kind};${value};${this.n}\x07`);
  }
  command(text: string) { this.mark("C", b64(text)); }
  done(status = 0) { this.mark("D", String(status)); }
  drop() { const c = this.current; this.current = null; c?.drop(); }
  exit() { this.current?.end(); }
}

const FAST = { delaysMs: [0], giveUpMs: 200 };
async function opened(remote = new Remote()) {
  const shell = await CloudShell.open(remote, { cols: 80, rows: 24 }, remote.connect, FAST);
  const parser = new MarkerParser();
  const seen = { text: "", markers: [] as string[], exits: [] as (string | undefined)[] };
  shell.onData((d) => {
    const { clean, markers } = parser.feed(d);
    seen.text += clean.toString();
    seen.markers.push(...markers.map((m: Marker) => (m.kind === "C" ? `C ${Buffer.from(m.value, "base64")}` : `${m.kind} ${m.value}`)));
  });
  shell.onExit((r) => seen.exits.push(r));
  return { remote, shell, seen };
}

describe("a shell whose connection drops", () => {
  it("shows what follows, and says what happened", async () => {
    const { remote, seen } = await opened();
    remote.print("before");
    remote.drop();
    await settle();
    remote.print("after");
    expect(seen.text).toMatch(/^before[^]*connection to the sandbox was lost. Connecting again[^]*Connected again. Output from the meantime is missing[^]*after$/);
    expect(seen.exits).toEqual([]);
    expect(remote.open).toBe(1);
  });

  it("gives every marker once: those before, those missed, and those after", async () => {
    const { remote, seen } = await opened();
    remote.mark("P", "42");
    remote.command("npm test");
    remote.drop();
    remote.done(1);
    remote.command("ls");
    remote.done(0);
    await settle();
    remote.command("pwd");
    remote.done(0);
    expect(seen.markers).toEqual(["P 42", "C npm test", "D 1", "C ls", "D 0", "C pwd", "D 0"]);
  });

  it("a marker that is in the file and also comes over the new connection counts once, and the order stays", async () => {
    const { remote, seen } = await opened();
    remote.command("one");
    let letGo!: () => void;
    remote.gate = new Promise((r) => (letGo = r));
    remote.drop();
    await settle();
    // Connected, but the file has not been read yet.
    remote.done(0);
    remote.print("output of two");
    remote.command("two");
    expect(seen.markers).toEqual(["C one"]);
    letGo();
    await settle();
    remote.done(5);
    expect(seen.markers).toEqual(["C one", "D 0", "C two", "D 5"]);
    expect(seen.text).toMatch(/Connected again[^]*output of two$/);
  });

  it("half a marker before the drop does not swallow what comes after", async () => {
    const { remote, seen } = await opened();
    remote.command("one");
    remote.print("\x1b]697;D;");
    remote.drop();
    await settle();
    remote.print("visible");
    remote.done(0);
    expect(seen.text).toMatch(/visible$/);
    expect(seen.markers).toEqual(["C one", "D 0"]);
  });

  it("sends what was typed meanwhile, once and in order", async () => {
    const { remote, shell } = await opened();
    shell.write("a");
    remote.drop();
    await tick();
    shell.write("b");
    shell.write("c");
    await settle();
    shell.write("d");
    await settle();
    expect(remote.received).toBe("abcd");
  });

  it("a key that could not be sent is kept, with those typed after it", async () => {
    const { remote, shell } = await opened();
    remote.writeFails = true;
    shell.write("x");
    await tick();
    remote.writeFails = false;
    shell.write("y");
    await settle();
    expect(remote.received).toBe("xy");
  });

  it("says so when more is typed than is kept, and sends nothing after the gap", async () => {
    const { remote, shell, seen } = await opened();
    remote.refuse = new Error("no network");
    remote.drop();
    await tick();
    shell.write("k".repeat(60_000));
    shell.write("z".repeat(10_000));
    shell.write("rm x\r");
    expect(seen.text.match(/is not sent/g)).toHaveLength(1);
    remote.refuse = null;
    await settle();
    expect(remote.received).toBe("k".repeat(60_000));
    shell.write("ok");
    await settle();
    expect(remote.received.slice(60_000)).toBe("ok");
  });

  it("tells the new connection the size", async () => {
    const { remote, shell } = await opened();
    remote.drop();
    shell.resize({ cols: 100, rows: 30 });
    await settle();
    expect(remote.sizes.at(-1)).toBe("100x30");
  });

  it("tries until it works, and says it only once", async () => {
    const { remote, seen } = await opened();
    remote.refuse = new Error("no network");
    remote.drop();
    await vi.waitFor(() => expect(remote.tries).toBeGreaterThan(4));
    remote.refuse = null;
    await vi.waitFor(() => expect(seen.text).toMatch(/Connected again/));
    expect(seen.text.match(/was lost/g)).toHaveLength(1);
    expect(remote.open).toBe(1);
  });

  it("gives up after a while with a reason", async () => {
    const { remote, seen } = await opened();
    remote.refuse = new Error("no network");
    remote.drop();
    await vi.waitFor(() => expect(seen.exits).toEqual([UNREACHABLE]));
    const { tries } = remote;
    await new Promise((r) => setTimeout(r, 30));
    expect(remote.tries).toBe(tries);
  });

  it("says that the sandbox is gone when it is", async () => {
    const { remote, seen } = await opened();
    remote.refuse = new ShellGone();
    remote.fileFails = new Error("sandbox not found");
    remote.drop();
    await settle();
    expect(seen.exits).toEqual([GONE]);
  });

  it("when only the shell ended meanwhile, its last commands still count", async () => {
    const { remote, seen } = await opened();
    remote.command("exit");
    remote.drop();
    remote.done(0);
    remote.refuse = new ShellGone();
    await settle();
    expect(seen.markers).toEqual(["C exit", "D 0"]);
    expect(seen.exits).toEqual([undefined]);
  });

  it("is not connected again once it was closed", async () => {
    const { remote, shell, seen } = await opened();
    remote.drop();
    shell.kill();
    await settle();
    expect(remote.tries).toBe(1);
    expect(remote.killed).toBe(1);
    expect(remote.open).toBe(0);
    expect(seen.exits).toEqual([]);
  });

  it("a connection that is made while it is being closed is closed too", async () => {
    const { remote, shell } = await opened();
    let letGo!: () => void;
    remote.gate = new Promise((r) => (letGo = r));
    remote.drop();
    await settle();
    expect(remote.open).toBe(1);
    shell.kill();
    letGo();
    await settle();
    expect(remote.open).toBe(0);
  });

  it("an exit of the shell is an exit, with nothing said about a connection", async () => {
    const { remote, seen } = await opened();
    remote.exit();
    await settle();
    expect(seen).toMatchObject({ text: "", exits: [undefined] });
  });
});

it("a line of the marker file that is not complete or made up is left out", () => {
  expect(readMarkerFile("P;1;1\nC;bHM=;2\nX;1;3\nD;0\nD;0;x\nD;0;3")).toEqual([{ kind: "P", value: "1", n: 1 }, { kind: "C", value: "bHM=", n: 2 }]);
});

describe("the terminal of a round", () => {
  let root: string;
  let server: http.Server;
  let deps: Deps;
  let remote: Remote;
  let ws: WebSocket | undefined;
  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-shell-"));
    remote = new Remote();
    const store = new FsStore(root);
    const sandbox = { ...stubSandbox(), openShell: async (_: string, size: { cols: number; rows: number }) => CloudShell.open(remote, size, remote.connect, FAST) };
    deps = { sandbox, store, assistant: noAssistant() };
    await store.create({ id: "round1", challengeId: "movie-watchlist", bugIds: [], targetTests: [], status: "active", createdAt: new Date().toISOString(), endedAt: null, lastScore: null } as any);
    server = http.createServer().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    attachTerminals(server, deps);
  });
  afterEach(async () => {
    ws?.terminate();
    await new Promise((r) => server.close(r));
    fs.rmSync(root, { recursive: true, force: true });
  });
  async function connect() {
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    ws = new WebSocket(`ws://${host}/api/attempts/round1/terminal`, { origin: `http://${host}` });
    const got = { screen: "", messages: [] as any[] };
    ws.on("message", (d, binary) => void (binary ? (got.screen += d.toString()) : got.messages.push(JSON.parse(d.toString()))));
    await new Promise((r) => ws!.once("open", r));
    return got;
  }
  const commands = async () => (await deps.store.readEvents("round1")).filter((e: any) => e.type === "terminal-cmd").map((e: any) => [e.data.command, e.data.exitStatus]);

  it("records a command that ended while the connection was down, once", async () => {
    const got = await connect();
    await vi.waitFor(() => expect(remote.tries).toBe(1));
    await settle();
    remote.command("npm test");
    remote.drop();
    remote.done(1);
    await vi.waitFor(() => expect(got.screen).toMatch(/Connected again/));
    remote.command("ls");
    remote.done(0);
    await vi.waitFor(async () => expect(await commands()).toEqual([["npm test", 1], ["ls", 0]]));
    expect(got.messages).toEqual([{ type: "cmd" }, { type: "cmd" }]);
  });

  it("tells the page why it ended when the sandbox is lost, and a new one can be opened", async () => {
    const got = await connect();
    await vi.waitFor(() => expect(remote.tries).toBe(1));
    await settle();
    remote.refuse = new ShellGone();
    remote.fileFails = new Error("gone");
    remote.drop();
    await vi.waitFor(() => expect(got.messages).toEqual([{ type: "exit", message: GONE }]));
    remote = new Remote();
    const again = await connect();
    await vi.waitFor(() => expect(remote.tries).toBe(1));
    await settle();
    remote.print("hello");
    await vi.waitFor(() => expect(again.screen).toBe("hello"));
  });

  it("tells the page why a sandbox could not be started, in the sandbox's words only", async () => {
    deps.sandbox.ensure = async () => { throw new SandboxError("Too many cloud sandboxes are in use. Try again in a few minutes."); };
    expect((await (async () => { const g = await connect(); await vi.waitFor(() => expect(g.messages).toHaveLength(1)); return g; })()).messages[0].message).toMatch(/^Too many cloud/);
    deps.sandbox.ensure = async () => { throw new Error("spawn /secret/path ENOENT"); };
    const g = await connect();
    await vi.waitFor(() => expect(g.messages).toEqual([{ type: "error", message: "The terminal could not be started." }]));
  });
});

describe("the shell's start file", () => {
  // The real one, in this computer's bash when it is new enough (macOS has 3.2, without PS0).
  const run = (env: Record<string, string>) => new Promise<string>((resolve) => {
    const p = spawn("bash", ["--noprofile", "--rcfile", path.join(ROOT, "sandbox/bashrc"), "-i"], { env: { PATH: process.env.PATH, ...env } as any });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.once("close", () => resolve(out));
    p.stdin.end("echo \"[$LAB_MARKERS]\"\nexit\n");
  });
  const kinds = (out: string) => new MarkerParser().feed(Buffer.from(out)).markers;

  it("writes plain markers here, and numbered ones that are also in the file in the cloud", async () => {
    const plain = await run({});
    expect(kinds(plain).map((m) => m.kind)).toContain("P");
    expect(kinds(plain).every((m) => m.n === undefined)).toBe(true);

    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lab-marks-")), "m");
    const out = await run({ LAB_MARKERS: file });
    expect(out, "programs of the candidate are not told where the file is").toContain("[]");
    const printed = kinds(out);
    expect(printed.length).toBeGreaterThan(1);
    const numbers = printed.map((m) => m.n!);
    expect(numbers).toEqual([...new Set(numbers)].sort((a, b) => a - b));
    expect(readMarkerFile(fs.readFileSync(file, "utf8")).map((m) => m.n)).toEqual(numbers);
    fs.rmSync(path.dirname(file), { recursive: true });
  });
});
