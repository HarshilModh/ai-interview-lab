import { describe, expect, it, vi } from "vitest";
import { SandboxError, type Sandbox } from "../src/sandbox/Sandbox.js";
import { pullFiles, stopSandbox, takeLastFiles, withFiles } from "../src/sandbox/sync.js";
import { UnusableFiles } from "../src/sandbox/untrusted.js";
import { stubSandbox } from "./helpers.js";

/** A sandbox whose calls end only when told, so every order can be tried without waiting. */
function slow() {
  const log: string[] = [];
  const open: { name: string; end: (e?: Error) => void }[] = [];
  const call = (name: string) => () => {
    log.push(name);
    return new Promise<void>((resolve, reject) => open.push({ name, end: (e) => (log.push(`${name} ${e ? "failed" : "done"}`), e ? reject(e) : resolve()) }));
  };
  const sandbox: Sandbox = { ...stubSandbox(), pull: (id) => call(`pull ${id}`)(), push: (id) => call(`push ${id}`)(), stop: (id) => call(`stop ${id}`)() };
  const settle = () => new Promise<void>((r) => setImmediate(r));
  /** End the oldest open call. */
  const next = async (e?: Error) => {
    await settle();
    open.shift()!.end(e);
    await settle();
  };
  return { sandbox, log, open, next, settle };
}
const change = [{ path: "a", content: null }];

describe("the line of one round", () => {
  it("runs one call after another, in the order they were asked for", async () => {
    const s = slow();
    const all = [
      pullFiles(s.sandbox, "a"),
      withFiles(s.sandbox, "a", async (f) => { await f.pull(); await f.push(change); }),
      stopSandbox(s.sandbox, "a"),
    ];
    for (let i = 0; i < 4; i++) await s.next();
    await Promise.all(all);
    expect(s.log).toEqual(["pull a", "pull a done", "pull a", "pull a done", "push a", "push a done", "stop a", "stop a done"]);
  });

  it("reads asked for while one waits share it, but not the one that has begun", async () => {
    const s = slow();
    const first = pullFiles(s.sandbox, "a");
    await s.settle(); // it has begun, and may have looked already
    const later = [pullFiles(s.sandbox, "a"), pullFiles(s.sandbox, "a"), pullFiles(s.sandbox, "a")];
    expect(new Set([first, ...later]).size).toBe(2);
    await s.next();
    await s.next();
    await Promise.all([first, ...later]);
    expect(s.log.filter((l) => l === "pull a")).toHaveLength(2);
    // And it is not remembered: the next one looks again.
    const again = pullFiles(s.sandbox, "a");
    await s.next();
    await again;
    expect(s.log.filter((l) => l === "pull a")).toHaveLength(3);
  });

  it("different rounds do not wait for each other", async () => {
    const s = slow();
    const all = [pullFiles(s.sandbox, "a"), pullFiles(s.sandbox, "b")];
    await s.settle();
    expect(s.log).toEqual(["pull a", "pull b"]);
    await s.next();
    await s.next();
    await Promise.all(all);
  });

  it("a failure reaches everyone who shares the call, and the line goes on", async () => {
    const s = slow();
    const holding = pullFiles(s.sandbox, "a");
    await s.settle();
    const shared = [pullFiles(s.sandbox, "a"), pullFiles(s.sandbox, "a")].map((p) => p.catch((e) => e));
    const save = withFiles(s.sandbox, "a", (f) => f.push(change));
    await s.next();
    await s.next(new SandboxError("The connection was lost."));
    await s.next();
    await Promise.all([holding, save]);
    for (const e of await Promise.all(shared)) expect(e).toMatchObject({ status: 503, message: expect.stringMatching(/The connection was lost\.$/) });
  });

  it("a save that breaks off half way does nothing further, and lets the next one through", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = slow();
    let written = false;
    const save = withFiles(s.sandbox, "a", async (f) => { await f.push(change); written = true; }).catch((e) => e);
    const after = pullFiles(s.sandbox, "a");
    await s.next(new Error("socket hang up"));
    await s.next();
    await after;
    expect((await save).status).toBe(503);
    expect((await save).message).not.toContain("socket");
    expect(written).toBe(false);
    vi.restoreAllMocks();
  });
});

describe("the last files of a round", () => {
  it("are taken before the sandbox is removed, with nothing in between", async () => {
    const s = slow();
    const left = vi.fn(async () => {});
    const taking = takeLastFiles(s.sandbox, "a", left);
    const reading = pullFiles(s.sandbox, "a");
    for (let i = 0; i < 3; i++) await s.next();
    await Promise.all([taking, reading]);
    expect(s.log.filter((l) => !l.endsWith("done"))).toEqual(["pull a", "stop a", "pull a"]);
    expect(left).not.toHaveBeenCalled();
  });

  it("keep the sandbox when it cannot be reached", async () => {
    const s = slow();
    const left = vi.fn(async () => {});
    const taking = takeLastFiles(s.sandbox, "a", left).catch((e) => e);
    await s.next(new SandboxError("The connection was lost."));
    expect((await taking).status).toBe(503);
    expect(s.log).not.toContain("stop a");
    expect(left).not.toHaveBeenCalled();
  });

  it("are left with the reason when they can never be taken", async () => {
    const s = slow();
    const left = vi.fn(async () => {});
    const taking = takeLastFiles(s.sandbox, "a", left);
    await s.next(new UnusableFiles("Too much."));
    await s.next();
    await taking;
    expect(left).toHaveBeenCalledWith("Too much.");
    expect(s.log).toContain("stop a done");
  });
});
