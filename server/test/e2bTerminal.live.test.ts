import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { Shell } from "../src/sandbox/Sandbox.js";
import { inCloud, liveKey, machinesOf, serve } from "./e2bLive.js";

// Uses E2B and its credit. Skipped unless E2B_LIVE_TEST=1: see e2bLive.ts.

const live = describe.runIf(liveKey !== undefined);

live("a terminal at E2B", () => {
  let s: Awaited<ReturnType<typeof serve>>;
  let id: string;
  /** The shells opened by the server, to break their connection from here. */
  const shells: any[] = [];
  const open: WebSocket[] = [];
  afterEach(async () => {
    for (const ws of open.splice(0)) if (ws.readyState !== ws.CLOSED) await new Promise((r) => (ws.once("close", r), ws.close()));
  });
  beforeAll(async () => {
    s = await serve((store) => {
      const sandbox = inCloud(store);
      const open = sandbox.openShell.bind(sandbox);
      sandbox.openShell = async (...a): Promise<Shell> => {
        const shell = await open(...a);
        shells.push(shell);
        return shell;
      };
      return sandbox;
    }, []);
    id = await s.start("movie-watchlist");
  }, 60_000);
  afterAll(async () => {
    await s?.close();
    expect(await machinesOf(id)).toEqual([]);
  }, 60_000);

  async function connect(cols = 80, rows = 24) {
    const ws = new WebSocket(`ws://${s.host}/api/attempts/${id}/terminal?cols=${cols}&rows=${rows}`, { origin: `http://${s.host}` });
    open.push(ws);
    let screen = "";
    const messages: any[] = [];
    ws.on("message", (data, binary) => void (binary ? (screen += data.toString()) : messages.push(JSON.parse(data.toString()))));
    await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
    const t = {
      ws, messages,
      screen: () => screen,
      type: (data: string) => ws.send(JSON.stringify({ type: "input", data })),
      /** Wait for something new on the screen. Returns how long it took. */
      async see(pattern: RegExp, from = 0, ms = 15_000): Promise<number> {
        const started = performance.now();
        while (!pattern.test(screen.slice(from))) {
          if (performance.now() - started > ms) throw new Error(`no ${pattern} in ${JSON.stringify(screen.slice(from).slice(-600))}`);
          await new Promise((r) => setTimeout(r, 5));
        }
        return performance.now() - started;
      },
    };
    await t.see(/\$ $/);
    return t;
  }
  const commands = async () =>
    (await s.store.readEvents(id)).filter((e: any) => e.type === "terminal-cmd").map((e: any) => `${e.data.command} = ${e.data.exitStatus}`);
  const until = async (check: () => Promise<boolean>, ms = 10_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await check()) return;
  };

  it("types, records commands, brings files here, and interrupts", async () => {
    const t = await connect();
    expect(t.screen(), "no markers or messages of the login shell").toMatch(/^\S*\/workspace\S* \$ $/);
    const delays: number[] = [];
    for (const key of "echo speed of typing") {
      const from = t.screen().length;
      t.type(key);
      delays.push(await t.see(/./s, from));
    }
    delays.sort((a, b) => a - b);
    console.log(`key to echo: median ${Math.round(delays[10])} ms, slowest ${Math.round(delays.at(-1)!)} ms`);
    let from = t.screen().length;
    t.type("\r");
    await t.see(/speed of typing\r\n[^]*\$ $/, from);

    t.type("echo from-the-terminal > typed.txt; false\r");
    await until(async () => t.messages.filter((m) => m.type === "cmd").length === 2);
    expect(JSON.stringify((await s.call("GET", `/attempts/${id}/tree`)).body)).toContain("typed.txt");

    from = t.screen().length;
    t.type("sleep 100\r");
    await t.see(/sleep 100\r\n/, from);
    t.type("\x03");
    await t.see(/\^C[^]*\$ $/, from);
    await until(async () => (await commands()).length === 3);
    expect(await commands()).toEqual(["echo speed of typing = 0", "echo from-the-terminal > typed.txt; false = 1", "sleep 100 = 130"]);
  }, 60_000);

  it("follows the size, and finds the tools and packages", async () => {
    const t = await connect(100, 30);
    t.type("stty size; ulimit -u; which jest python mvn\r");
    await t.see(/30 100\r\n512\r\n\/workspace\/node_modules\/.bin\/jest\r\n[^]*\/usr\/local\/bin\/mvn/);
    t.ws.send(JSON.stringify({ type: "resize", cols: 61, rows: 17 }));
    await new Promise((r) => setTimeout(r, 500));
    t.type("stty size\r");
    await t.see(/17 61\r\n/);
  }, 40_000);

  it("keeps a service running that a second terminal can use, and ends it with its terminal", async () => {
    const a = await connect();
    const b = await connect();
    a.type("node -e \"require('http').createServer((q,r)=>r.end('it answers')).listen(3111,()=>console.log('up'))\"\r");
    await a.see(/\rup\r\n/);
    b.type("curl -s localhost:3111\r");
    await b.see(/it answers/);
    a.ws.close();
    const answers = async () => (await s.sandbox.exec(id, ["curl", "-s", "localhost:3111"])).exitCode === 0;
    await until(async () => !(await answers()));
    expect(await answers()).toBe(false);
  }, 40_000);

  it("connects again after its connection dropped, and records what ended meanwhile once", async () => {
    const t = await connect();
    const before = (await commands()).length;
    t.type("sleep 2; echo while-away; (exit 7)\r");
    await t.see(/sleep 2;[^]*\r\n/);
    const shell = shells.at(-1);
    // Reconnecting has to wait until the command has ended.
    const again = shell.remote.connect;
    shell.remote.connect = async (onData: unknown) => {
      await new Promise((r) => setTimeout(r, 3000));
      return again(onData);
    };
    shell.dropped(shell.generation);
    await t.see(/connection to the sandbox was lost/);
    t.type("echo typed-meanwhile\r");
    await t.see(/Connected again[^]*\rtyped-meanwhile\r\n/);
    await until(async () => (await commands()).length === before + 2);
    expect((await commands()).slice(before)).toEqual(["sleep 2; echo while-away; (exit 7) = 7", "echo typed-meanwhile = 0"]);
  }, 40_000);

  it("says so when the sandbox is gone, and a new terminal has the files", async () => {
    const t = await connect();
    t.type("echo keep > kept.txt\r");
    await until(async () => t.messages.some((m) => m.type === "cmd"));
    await s.sandbox.stop(id);
    await until(async () => t.messages.some((m) => m.type === "exit"), 20_000);
    expect(t.messages.at(-1)).toEqual({ type: "exit", message: "The sandbox no longer exists. Reconnect to get a new one with your files." });
    const n = await connect();
    n.type("cat kept.txt\r");
    await n.see(/\rkeep\r\n/);
  }, 60_000);
});
