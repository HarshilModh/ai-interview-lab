import { afterEach, describe, expect, it, vi } from "vitest";
import { stopServer } from "../src/stop.js";
import { INTERRUPTED, RESTARTING } from "../src/work.js";
import { hostedApp, OneRun, reading } from "./hostedApp.js";
import { stubSandbox } from "./helpers.js";

// Each test starts a database and a server, which takes long while other tests run.
vi.setConfig({ testTimeout: 30_000 });

/** The server stops, for a new version for example. */

let app: Awaited<ReturnType<typeof hostedApp>> | undefined;
let logged: string[] = [];
const begin = async (run = new OneRun()) => {
  logged = [];
  vi.spyOn(console, "error").mockImplementation((...a) => void logged.push(a.join(" ")));
  app = await hostedApp({ sandbox: { ...stubSandbox(), runOnce: run.runOnce } });
  const b = await app.signedIn();
  const id = await app.round(b);
  return { ...app, run, b, id, at: `/api/attempts/${id}`, stop: (withinMs: number) => stopServer(app!.server, app!.deps, app!.terminals, withinMs) };
};
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.restoreAllMocks();
});
const types = async (s: Awaited<ReturnType<typeof begin>>) => (await s.deps.store.readEvents(s.id)).map((e) => e.type);

describe("stopping", () => {
  it("is quick when nothing goes on", async () => {
    const s = await begin();
    const from = Date.now();
    await s.stop(40_000);
    expect(Date.now() - from).toBeLessThan(1000);
    await expect(fetch(`http://${s.host}/api/health/live`)).rejects.toThrow();
  });

  it("entries that wait for a slow database are stored, with those of the terminals it closes", async () => {
    const s = await begin();
    const events = `${s.at}/events`;
    s.database.away = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    const entries = ["one", "two", "three"].map((data) => s.deps.store.appendEvent(s.id, data, {}));
    let over = false;
    const stopped = s.stop(20_000).then(() => { over = true; });
    await new Promise((r) => setTimeout(r, 1000));
    expect(over).toBe(false);
    const refused = await s.b.go(events, {});
    expect([refused.status, await refused.json()]).toEqual([503, { error: RESTARTING, restarting: true }]);
    s.database.away = null;
    await stopped;
    await Promise.all(entries);
    expect((await types(s)).slice(-3)).toEqual(["one", "two", "three"]);
  }, 30_000);

  it("a test run that ends in time gives its result, and is stored", async () => {
    const s = await begin();
    const answer = s.b.go(`${s.at}/test-runs`, {});
    await s.run.begun;
    const stopped = s.stop(20_000);
    setTimeout(() => s.run.pass(), 300);
    expect(await (await answer).text()).toContain(`"status":"scored"`);
    await stopped;
    expect(await types(s)).toContain("test-run");
  });

  it("one that does not is reported as interrupted and not counted, also when it would still have ended", async () => {
    const s = await begin();
    const before = (await s.deps.store.get(s.id))!.lastScore;
    const answer = s.b.go(`${s.at}/test-runs`, {});
    await s.run.begun;
    s.run.print("one test\n");
    const page = reading(await answer);
    await page.until("one test");
    const stopped = s.stop(2000);
    expect(await page.until()).toContain(`event: error\ndata: ${JSON.stringify({ message: INTERRUPTED })}`);
    s.run.pass();
    await stopped;
    await new Promise((r) => setTimeout(r, 100));
    expect(await types(s)).not.toContain("test-run");
    expect(await s.deps.store.lastRun(s.id)).toBe(0);
    expect((await s.deps.store.get(s.id))!.lastScore).toEqual(before);
    expect(logged).toEqual([]);
  });

  it("an interrupted final run leaves the round frozen, for the next start to score", async () => {
    const s = await begin();
    const answer = s.b.go(`${s.at}/finish`, {});
    await s.run.begun;
    await s.stop(1000);
    expect((await answer).status).toBe(503);
    expect((await s.deps.store.get(s.id))!.status).toBe("finishing");
    // The next server, with the same database.
    s.deps.work = undefined;
    const { requireAttempt } = await import("../src/attempts.js");
    const { resumeFinalRun } = await import("../src/finish.js");
    const again = new OneRun();
    s.deps.sandbox.runOnce = again.runOnce;
    const { rec, challenge } = await requireAttempt(s.deps, s.id);
    resumeFinalRun(s.deps, rec, challenge, await s.deps.store.readEvents(s.id));
    await again.begun;
    again.pass();
    await vi.waitFor(async () => expect(await types(s)).toContain("test-run"));
  });

  it("does not wait for ever for a database that is away, and says so", async () => {
    const s = await begin();
    s.database.away = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    const late = s.deps.store.appendEvent(s.id, "late", {});
    const from = Date.now();
    await s.stop(1000);
    expect(Date.now() - from).toBeLessThan(2000);
    expect(logged.join("\n")).toMatch(/\[stop\] stopped before everything was stored/);
    s.database.away = null;
    await late; // nothing may still use the database when it is closed
  });
});

describe("open terminals", () => {
  it("are told to connect again (1012), and a page that tries while the server stops is told the same", async () => {
    const s = await begin();
    const page = await s.terminal(s.b, s.id);
    await vi.waitFor(() => expect(s.terminals.count(s.id)).toBe(1));
    s.deps.work!.begin(); // something keeps the server from ending at once
    const stopped = s.stop(1500);
    expect(await page.closed).toBe(1012);
    expect(page.seen.messages).toEqual([{ type: "exit", message: RESTARTING }]);
    const again = await s.terminal(s.b, s.id);
    expect(await again.closed).toBe(1012);
    expect(again.seen.messages).toEqual([{ type: "error", message: RESTARTING }]);
    await stopped;
    expect((await s.deps.store.get(s.id))!.status, "the round goes on").toBe("active");
  });
});
