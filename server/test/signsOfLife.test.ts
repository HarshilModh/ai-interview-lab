import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGN_OF_LIFE_MS } from "../src/app.js";
import { SandboxError } from "../src/sandbox/Sandbox.js";
import { PING_EVERY_MS } from "../src/terminal.js";
import { hostedApp, OneRun, reading } from "./hostedApp.js";
import { stubSandbox } from "./helpers.js";
import type { Browser } from "./people.js";

// What is between the browser and the server gives up on a connection on which nothing is sent.
// The clock is a pretend one, the connections are real.

let app: Awaited<ReturnType<typeof hostedApp>>;
let b: Browser;
let run: OneRun;
const used: string[] = [];
beforeAll(async () => {
  const sandbox = stubSandbox();
  // Everything asked of the sandbox is noted. A round is paused when nothing is for 10 minutes.
  const noted = Object.fromEntries(Object.entries(sandbox).map(([k, v]) => [k, typeof v !== "function" ? v : (...a: unknown[]) => (used.push(k), (v as any)(...a))]));
  app = await hostedApp({
    sandbox: {
      ...(noted as any), runOnce: (...a: Parameters<OneRun["runOnce"]>) => run.runOnce(...a),
      openShell: async () => (used.push("openShell"), { onData: () => {}, onExit: () => {}, write: () => used.push("write"), resize: () => used.push("resize"), kill: () => {} }),
    },
  });
  b = await app.signedIn();
});
afterAll(() => app.close());
beforeEach(() => { run = new OneRun(); });
afterEach(() => void vi.useRealTimers());

const pretendClock = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
/** Start the tests of a round, and let the time of the page's request be a pretend one. */
async function testing() {
  const id = await app.round(b);
  pretendClock();
  const answer = b.go(`/api/attempts/${id}/test-runs`, {});
  let answered = false;
  void answer.then(() => { answered = true; });
  await run.begun;
  /** Messages have really arrived. */
  const arrived = () => new Promise((r) => setImmediate(() => setImmediate(r)));
  return { answer, arrived, answered: async () => (await arrived(), answered) };
}

describe("an answer that is sent bit by bit", () => {
  it("says something after every 15 silent seconds, and then gives the result", async () => {
    const { answer, answered } = await testing();
    await vi.advanceTimersByTimeAsync(SIGN_OF_LIFE_MS - 1);
    expect(await answered()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const page = reading(await answer);
    expect(await page.until("\n\n")).toBe(": still working\n\n");
    await vi.advanceTimersByTimeAsync(10_000);
    run.print("one test\n");
    await page.until("one test");
    await vi.advanceTimersByTimeAsync(SIGN_OF_LIFE_MS - 1);
    run.print("two tests\n");
    expect((await page.until("two tests")).split(": still working")).toHaveLength(2); // output counts as a sign
    for (let n = 0; n < 6; n++) await vi.advanceTimersByTimeAsync(SIGN_OF_LIFE_MS); // 90 seconds: here the way to the server would give up
    run.pass();
    const all = await page.until();
    expect(all.split(": still working")).toHaveLength(8);
    expect(all).toMatch(/event: result\ndata: \{"type":"result","status":"scored"/);
  });

  it("an error before the first sign is a normal answer, and one after it arrives as an event", async () => {
    const early = await testing();
    run.fail(new SandboxError("No sandbox is free."));
    const refused = await early.answer;
    expect([refused.status, await refused.json()]).toEqual([503, { error: "No sandbox is free." }]);

    vi.useRealTimers();
    run = new OneRun();
    const late = await testing();
    await vi.advanceTimersByTimeAsync(SIGN_OF_LIFE_MS);
    const page = reading(await late.answer);
    run.fail(new SandboxError("No sandbox is free."));
    expect(await page.until()).toBe(`: still working\n\nevent: error\ndata: {"message":"No sandbox is free."}\n\n`);
  });

  it("nothing is sent any more once the answer is over", async () => {
    const { answer, arrived } = await testing();
    const [set, cleared] = [vi.spyOn(globalThis, "setTimeout"), vi.spyOn(globalThis, "clearTimeout")];
    run.print("one test\n");
    run.pass();
    await (await answer).text();
    await arrived();
    const ours = set.mock.results.filter((_, n) => set.mock.calls[n][1] === SIGN_OF_LIFE_MS).map((r) => r.value);
    expect(ours.length).toBeGreaterThan(0);
    expect(cleared.mock.calls.map(([timer]) => timer)).toEqual(expect.arrayContaining(ours));
    vi.restoreAllMocks();
  });
});

describe("a terminal", () => {
  it("gets a ping every 30 seconds, which is not use: nothing is asked of the sandbox, so it is paused as before", async () => {
    const id = await app.round(b);
    pretendClock();
    const page = await app.terminal(b, id);
    await vi.waitFor(() => expect(used).toContain("openShell"), { interval: 1 });
    await new Promise((r) => setImmediate(r));
    used.length = 0;
    const minutes = 15;
    for (let ms = 0; ms < minutes * 60_000; ms += PING_EVERY_MS) {
      const before: number = page.seen.pings;
      const ping = new Promise((r) => page.ws.once("ping", r));
      await vi.advanceTimersByTimeAsync(PING_EVERY_MS);
      await ping;
      expect(page.seen.pings).toBe(before + 1);
    }
    expect(page.seen.pings).toBe(minutes * 2);
    expect(used).toEqual([]);
    page.ws.send(JSON.stringify({ type: "input", data: "x" }));
    await vi.waitFor(() => expect(used).toEqual(["write"]), { interval: 1 });
    page.ws.close();
    await page.closed;
  });
});
