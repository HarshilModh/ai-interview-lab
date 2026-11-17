import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FsStore } from "../src/store/FsStore.js";
import type { AttemptRecord } from "../src/store/Store.js";

const rec = (id: string): AttemptRecord => ({
  id, challengeId: "c", bugIds: ["b"], targetTests: ["t"], status: "active",
  createdAt: "2026-01-01T00:00:00.000Z", endedAt: null, lastScore: { passed: 2, total: 6, regressions: [] },
});
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-log-")));

describe("event log", () => {
  it("keeps 100 concurrent appends in order with unique sequence numbers", async () => {
    const store = new FsStore(tmp());
    await store.create(rec("aaaaaa1"));
    await Promise.all(Array.from({ length: 100 }, (_, i) => store.appendEvent("aaaaaa1", "t", { i })));
    const events = await store.readEvents("aaaaaa1");
    expect(events.map((e) => e.seq)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(events.map((e) => e.data.i)).toEqual(Array.from({ length: 100 }, (_, i) => i));
    expect(events.every((e, i) => i === 0 || e.ts >= events[i - 1].ts)).toBe(true);
  });

  it("continues numbering in a new store instance", async () => {
    const root = tmp();
    const a = new FsStore(root);
    await a.create(rec("aaaaaa1"));
    await a.appendEvent("aaaaaa1", "one", {});
    await a.appendEvent("aaaaaa1", "two", {});
    const b = new FsStore(root);
    expect((await b.appendEvent("aaaaaa1", "three", {})).seq).toBe(3);
  });

  it("rejects when the log cannot be written, without breaking later appends", async () => {
    const root = tmp();
    const store = new FsStore(root);
    await store.create(rec("aaaaaa1"));
    const file = path.join(root, "aaaaaa1", "meta", "events.jsonl");
    fs.mkdirSync(file); // a folder where the file should be
    await expect(store.appendEvent("aaaaaa1", "x", {})).rejects.toThrow();
    fs.rmdirSync(file);
    expect((await store.appendEvent("aaaaaa1", "y", {})).seq).toBe(1);
  });
});

describe("snapshots", () => {
  it("stores identical content once and reads every version back", async () => {
    const root = tmp();
    const store = new FsStore(root);
    await store.create(rec("aaaaaa1"));
    const h1 = await store.putSnapshot("aaaaaa1", "one");
    const h2 = await store.putSnapshot("aaaaaa1", "two");
    const h1again = await store.putSnapshot("aaaaaa1", "one");
    expect(h1again).toBe(h1);
    expect(h2).not.toBe(h1);
    expect(fs.readdirSync(path.join(root, "aaaaaa1", "meta", "snapshots"))).toHaveLength(2);
    expect((await store.getSnapshot("aaaaaa1", h1))!.toString()).toBe("one");
    expect((await store.getSnapshot("aaaaaa1", h2))!.toString()).toBe("two");
  });
  it("refuses hashes that are not hashes", async () => {
    const store = new FsStore(tmp());
    await store.create(rec("aaaaaa1"));
    expect(await store.getSnapshot("aaaaaa1", "../attempt.json")).toBeNull();
  });
});

describe("migration of the earlier layout", () => {
  it("moves the record into meta/ and drops the old result folder, keeping files and score", async () => {
    const root = tmp();
    const dir = path.join(root, "oldone1");
    fs.mkdirSync(path.join(dir, "workspace", "src"), { recursive: true });
    fs.mkdirSync(path.join(dir, "out"));
    fs.writeFileSync(path.join(dir, "workspace", "src", "a.ts"), "edited by candidate");
    fs.writeFileSync(path.join(dir, "out", "jest.json"), "{}");
    fs.writeFileSync(path.join(dir, "attempt.json"), JSON.stringify(rec("oldone1")));
    const store = new FsStore(root);
    const got = await store.get("oldone1");
    expect(got!.lastScore).toEqual({ passed: 2, total: 6, regressions: [] });
    expect(fs.existsSync(path.join(dir, "meta", "attempt.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "attempt.json"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "out"))).toBe(false);
    expect(fs.readFileSync(path.join(dir, "workspace", "src", "a.ts"), "utf8")).toBe("edited by candidate");
    expect((await store.list()).map((r) => r.id)).toEqual(["oldone1"]);
  });
});
