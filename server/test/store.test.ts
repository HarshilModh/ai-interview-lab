import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FsStore } from "../src/store/FsStore.js";
import type { AttemptRecord } from "../src/store/Store.js";

const rec = (id: string, createdAt = "2026-01-01T00:00:00.000Z"): AttemptRecord => ({
  id, challengeId: "c", bugIds: ["b"], targetTests: ["t"], status: "active", createdAt, endedAt: null, lastScore: null,
});

describe("FsStore", () => {
  const store = new FsStore(fs.mkdtempSync(path.join(os.tmpdir(), "lab-store-")));

  it("creates and gets", async () => {
    await store.create(rec("aaaaaa1"));
    expect(await store.get("aaaaaa1")).toEqual(rec("aaaaaa1"));
  });
  it("returns null for unknown or malformed ids", async () => {
    expect(await store.get("nope000")).toBeNull();
    expect(await store.get("../etc")).toBeNull();
  });
  it("refuses to create the same id twice", async () => {
    await expect(store.create(rec("aaaaaa1"))).rejects.toThrow();
  });
  it("updates without changing the id", async () => {
    const next = await store.update("aaaaaa1", { status: "ended", id: "hacked0" } as any);
    expect(next.status).toBe("ended");
    expect(next.id).toBe("aaaaaa1");
    expect((await store.get("aaaaaa1"))!.status).toBe("ended");
  });
  it("lists newest first", async () => {
    await store.create(rec("bbbbbb2", "2026-02-01T00:00:00.000Z"));
    expect((await store.list()).map((r) => r.id)).toEqual(["bbbbbb2", "aaaaaa1"]);
  });
  it("keeps attempt.json in meta/, outside the workspace folder", () => {
    expect(fs.existsSync(path.join(store.attemptDir("aaaaaa1"), "meta", "attempt.json"))).toBe(true);
    expect(fs.existsSync(path.join(store.attemptDir("aaaaaa1"), "workspace", "attempt.json"))).toBe(false);
  });
  it("saves a narrative in meta/ in both forms, and replaces it", async () => {
    const meta = path.join(store.attemptDir("aaaaaa1"), "meta");
    expect(await store.getNarrative("aaaaaa1")).toBeNull();
    await store.putNarrative("aaaaaa1", { overview: "first" }, "# first\n");
    expect(await store.getNarrative("aaaaaa1")).toEqual({ overview: "first" });
    expect(fs.readFileSync(path.join(meta, "narrative.md"), "utf8")).toBe("# first\n");

    await store.putNarrative("aaaaaa1", { overview: "second" }, "# second\n");
    expect(await store.getNarrative("aaaaaa1")).toEqual({ overview: "second" });
    expect(fs.readFileSync(path.join(meta, "narrative.md"), "utf8")).toBe("# second\n");
    expect(fs.readdirSync(meta).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    expect(await store.getReport("aaaaaa1")).toBeNull();
  });
});
