import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Sandbox as Machine } from "e2b";
import { describe, expect, it, vi } from "vitest";
import type WebSocket from "ws";
import { workspaceDir } from "../src/attempts.js";
import type { E2BSandbox } from "../src/sandbox/E2BSandbox.js";
import { inCloud, liveKey, machinesOf, serve, terminalOf } from "./e2bLive.js";

// Uses E2B and its credit. Skipped unless E2B_LIVE_TEST=1: see e2bLive.ts.
// The minutes of cloudRound.ts are shortened to seconds here.

const live = describe.runIf(liveKey !== undefined);
const SEC = 1000;
const never = 1000 * SEC;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const info = async (machine: string) => Machine.getInfo(machine, { apiKey: liveKey });
const SERVICE = "node -e \"let n=0;require('http').createServer((q,r)=>r.end('answer '+ ++n)).listen(3111,()=>console.log('up'))\"\r";

live("pauses at E2B", () => {
  /** The tests run side by side, so each one removes only what it started. */
  async function round(onTestFinished: (clean: () => Promise<void>) => void, more: Parameters<typeof inCloud>[1]) {
    const open: WebSocket[] = [];
    const s = await serve((store) => inCloud(store, more), []);
    const started: string[] = [];
    onTestFinished(async () => {
      for (const ws of open) if (ws.readyState !== ws.CLOSED) await new Promise((r) => (ws.once("close", r), ws.close()));
      await s.close();
      for (const id of started) expect(await machinesOf(id)).toEqual([]);
    });
    const id = await s.start("movie-watchlist");
    started.push(id);
    const [machine] = await machinesOf(id);
    return { s, id, machine, sandbox: s.sandbox as E2BSandbox, terminal: () => terminalOf(s.host, id, open) };
  }

  it.concurrent("an unused round is paused; typing continues the same shell, and its service still answers", async ({ onTestFinished }) => {
    const { s, id, machine, sandbox, terminal } = await round(onTestFinished, { life: { idleMs: 4 * SEC } });
    const [a, b, c] = [await terminal(), await terminal(), await terminal()];
    a.type(SERVICE);
    await a.see(/\rup\r\n/);
    b.type("KEPT=in-the-shell; curl -s localhost:3111; echo typed > typed.txt\r");
    await b.see(/answer 1/);
    // The files brought here after the last command are use too, and take longer on a busy day.
    await vi.waitFor(async () => {
      await sandbox.tend();
      expect((await info(machine)).state).toBe("paused");
    }, { timeout: 15 * SEC, interval: SEC });
    await a.see(/is paused, because it was not used/);
    await b.see(/is paused, because it was not used/);
    c.ws.close();
    await sleep(3 * SEC);
    expect((await info(machine)).state, "closing a terminal does not wake it").toBe("paused");

    const from = b.screen().length;
    const started = performance.now();
    b.type("echo $KEPT; curl -s localhost:3111\r");
    await b.see(/The sandbox continues[^]*in-the-shell\r\nanswer 2/, from);
    console.log(`continued and answered after ${Math.round(performance.now() - started)} ms`);
    expect(b.screen().slice(from).match(/in-the-shell/g), "sent once").toHaveLength(1);
    expect((await s.call("GET", `/attempts/${id}/file?path=typed.txt`)).body.content).toBe("typed\n");
    await sandbox.stop(id);
    const { cloudUsage } = (await s.store.get(id))!;
    const total = (Date.now() - Date.parse((await s.store.get(id))!.createdAt)) / 1000;
    console.log(`ran ${cloudUsage!.round!.seconds} s of ${Math.round(total)} s`);
    expect(cloudUsage!.round!.seconds, "the pause is not counted").toBeLessThan(total - 3);
  }, 90_000);

  it.concurrent("a round in use is refreshed: same machine, same shell, a new hour, and little waiting", async ({ onTestFinished }) => {
    const { id, machine, sandbox, terminal } = await round(onTestFinished, { life: { refreshMs: 1 * SEC, refreshAtLatestMs: never } });
    const t = await terminal();
    t.type("KEPT=yes; sleep 2.5; echo slept > a.txt\r");
    await sleep(1000);
    await sandbox.tend();
    expect(t.screen(), "not while a command runs").not.toMatch(/Refreshing/);
    await t.see(/slept > a\.txt\r\n[^]*\$ $/);
    await sleep(3200); // nobody types
    const before = (await info(machine)).startedAt;
    const from = t.screen().length;
    const started = performance.now();
    const refreshed = sandbox.tend();
    await sleep(500);
    t.type("echo during-$KEPT\r");
    await refreshed;
    const paused = performance.now() - started;
    await t.see(/Refreshing the sandbox[^]*The sandbox is back[^]*\rduring-yes\r\n/, from);
    console.log(`refreshed in ${Math.round(paused)} ms`);
    expect(paused).toBeLessThan(20 * SEC);
    expect((await info(machine)).startedAt.getTime()).toBeGreaterThan(before.getTime());
    expect(await machinesOf(id)).toEqual([machine]);
  }, 90_000);

  it.concurrent("a round whose server was stopped right after an edit goes on in the next one", async ({ onTestFinished }) => {
    const own = `test-${randomUUID()}`;
    const { s, id, machine, terminal } = await round(onTestFinished, { installation: () => own });
    const t = await terminal();
    t.type("(python3 -m http.server 3222 >/dev/null 2>&1 &); sleep 1; echo last words > edit.txt\r");
    await t.see(/edit\.txt\r\n[^]*\$ $/);
    const copy = path.join(workspaceDir(s.store, id), "edit.txt");
    fs.rmSync(copy, { force: true }); // as if the server had stopped before it was brought here

    const stranger = inCloud(s.store);
    expect(await stranger.cleanupOrphans([])).toBe(0);
    expect((await info(machine)).state).toBe("running");

    const next = inCloud(s.store, { installation: () => own });
    expect(await next.cleanupOrphans([id])).toBe(0);
    await next.pull(id);
    expect(fs.readFileSync(copy, "utf8")).toBe("last words\n");
    expect((await next.exec(id, ["curl", "-s", "localhost:3222"])).exitCode, "what ran in the lost terminal has ended").not.toBe(0);
    const third = inCloud(s.store, { installation: () => own });
    expect(await third.cleanupOrphans([]), "the round has ended meanwhile").toBe(1);
    expect(await machinesOf(id)).toEqual([]);
  }, 90_000);

  it.concurrent("the service pauses a round by itself when no server extends it, and the next use continues it", async ({ onTestFinished }) => {
    const { s, id, machine, sandbox } = await round(onTestFinished, { life: { limitMs: 8 * SEC } });
    await sandbox.exec(id, ["sh", "-c", "echo kept > /workspace/kept.txt"]);
    for (let i = 0; i < 40 && (await info(machine)).state === "running"; i++) await sleep(500);
    expect((await info(machine)).state).toBe("paused");
    expect((await s.call("GET", `/attempts/${id}`)).body.sandbox).toBe("running");
    expect((await info(machine)).state, "looking does not wake it").toBe("paused");
    expect((await s.call("GET", `/attempts/${id}/file?path=kept.txt`)).body.content).toBe("kept\n");
    expect(await machinesOf(id)).toEqual([machine]);
    const { lifecycle } = await info(machine);
    expect(lifecycle).toMatchObject({ onTimeout: "pause", pausedRetentionMs: 7 * 24 * 3600 * SEC });
  }, 90_000);
});
