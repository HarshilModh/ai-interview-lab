import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/store/db.js";
import { PAGE, type AttemptRecord, type Store } from "../src/store/Store.js";

/** Accounts a store under test must know. */
export const OWNERS = ["account-a", "account-b"] as const;
export const addOwners = (db: Db) =>
  db.query(`insert into "user" ("id", "name", "email", "emailVerified") select o, o, o || '@example.com', true from unnest($1::text[]) o`, [OWNERS]);

export const record = (id: string, more: Partial<AttemptRecord> = {}): AttemptRecord => ({
  id, owner: OWNERS[0], challengeId: "c", bugIds: ["b"], targetTests: ["t"], status: "active",
  createdAt: "2026-01-01T00:00:00.000Z", endedAt: null, lastScore: null, ...more,
});

/** What every store must do. `open` gives an empty one, and `again` another one on the same data, as after a restart. */
export function storeContract(name: string, open: () => Promise<{ store: Store; again: () => Store; close?: () => Promise<void> }>): void {
  describe(`${name}: what every store does`, () => {
    let s: Awaited<ReturnType<typeof open>>;
    let store: Store;
    let n = 0;
    /** A new round. */
    const round = async (more: Partial<AttemptRecord> = {}) => {
      const rec = record(`round${String(++n).padStart(4, "0")}`, more);
      await store.create(rec);
      return rec.id;
    };
    beforeAll(async () => {
      s = await open();
      store = s.store;
    });
    afterAll(() => s.close?.());

    it("gives a new round back as it was", async () => {
      const rec = record("aaaaaa1", { lastScore: { passed: 1, total: 2, regressions: ["it's \"é\" 😀 \\ \n"] }, bugTests: { b: ["t"] }, seed: 4294967295 });
      await store.create(rec);
      expect(await store.get("aaaaaa1")).toEqual(rec);
      expect(await s.again().get("aaaaaa1")).toEqual(rec);
    });
    it("refuses the same id twice, and keeps the first", async () => {
      const id = await round({ challengeId: "first" });
      await expect(store.create(record(id, { challengeId: "second" }))).rejects.toThrow();
      expect((await store.get(id))!.challengeId).toBe("first");
    });

    it.each(["nope000", "../etc", "", "a\0bcdef", "A'; drop table rounds; --"])("does not know the id %j", async (id) => {
      const hash = "0".repeat(64);
      expect(await Promise.all([
        store.get(id), store.readEvents(id), store.getSnapshot(id, hash), store.lastRun(id), store.getRun(id, 1), store.getReport(id), store.getNarrative(id),
      ])).toEqual([null, [], null, 0, null, null, null]);
      await expect(store.update(id, { status: "ended" })).rejects.toThrow("not found");
      await store.addCloudUse(id, "runs", { from: 0, to: 1000, vcpu: 1, gib: 1 });
      expect(await store.get(id)).toBeNull();
    });
    it("removes a round with all that belongs to it, and no other", async () => {
      const [id, other] = [await round(), await round()];
      for (const r of [id, other]) {
        await store.appendEvent(r, "a", {});
        await store.putSnapshot(r, Buffer.from("x"));
      }
      await store.remove(id);
      await store.remove("nope000");
      await store.remove("../etc");
      expect([await store.get(id), await store.readEvents(id), await store.getStart(id)]).toEqual([null, [], null]);
      expect((await store.get(other))!.id).toBe(other);
      expect(await store.readEvents(other)).toHaveLength(1);
    });
    it("erases a round, and no other; one that was only shut goes on", async () => {
      const [id, other] = [await round(), await round()];
      for (const r of [id, other]) await store.appendEvent(r, "a", {});
      store.shut(id)(); // it went on after all
      await store.appendEvent(id, "b", {});
      expect(await store.readEvents(id)).toHaveLength(2);
      await store.erase(id);
      await store.erase("../etc");
      expect([await store.get(id), await store.readEvents(id)]).toEqual([null, []]);
      expect(await store.readEvents(other)).toHaveLength(1);
    });
    it("makes no folder name of an id that is not one", () => {
      expect(() => store.attemptDir("../etc")).toThrow("invalid");
      expect(store.attemptDir("aaaaaa1")).toMatch(/aaaaaa1$/);
    });

    it("changes the given fields only, removes undefined ones, and never the id or the owner", async () => {
      const id = await round({ deadline: "2026-01-01T01:00:00.000Z", outcome: "finished" });
      const next = await store.update(id, { status: "ended", outcome: undefined, id: "hacked0", owner: OWNERS[1] });
      expect(next).toMatchObject({ id, owner: OWNERS[0], status: "ended", challengeId: "c", deadline: "2026-01-01T01:00:00.000Z" });
      const stored = (await store.get(id))!;
      expect(stored).toEqual(JSON.parse(JSON.stringify(next)));
      expect(stored).not.toHaveProperty("outcome");
      expect(await store.get("hacked0")).toBeNull();
    });
    it("replaces a field whole, not part by part", async () => {
      const id = await round({ lastScore: { passed: 1, total: 6, regressions: ["x"] } });
      await store.update(id, { lastScore: { passed: 2, total: 6, regressions: [] } });
      expect((await store.get(id))!.lastScore).toEqual({ passed: 2, total: 6, regressions: [] });
    });
    it("loses none of several updates at the same moment", async () => {
      const id = await round();
      const at = (min: number) => Date.parse("2026-01-01T00:00:00.000Z") + min * 60_000;
      await Promise.all([
        store.update(id, { status: "finishing" }),
        store.addCloudUse(id, "runs", { from: at(0), to: at(1), vcpu: 2, gib: 1 }),
        store.update(id, { outcome: "finished" }),
        store.addCloudUse(id, "round", { from: at(0), to: at(5), vcpu: 1, gib: 2 }),
        store.addCloudUse(id, "runs", { from: at(1), to: at(2), vcpu: 2, gib: 1 }),
        store.update(id, { endedAt: "2026-01-01T02:00:00.000Z" }),
      ]);
      expect(await store.get(id)).toMatchObject({
        status: "finishing", outcome: "finished", endedAt: "2026-01-01T02:00:00.000Z",
        cloudUsage: { runs: { seconds: 120, vcpuSeconds: 240, gibSeconds: 120 }, round: { seconds: 300, vcpuSeconds: 300, gibSeconds: 600 } },
      });
    });

    it("lists an account's own rounds, newest first, a page at a time", async () => {
      const at = (i: number) => new Date(Date.parse("2027-01-01T00:00:00.000Z") + i * 1000).toISOString();
      const ids: string[] = [];
      // The first three at the same moment: also then none is left out or shown twice.
      for (let i = 0; i < PAGE + 5; i++) ids.push(await round({ owner: OWNERS[1], createdAt: at(Math.max(i, 2)) }));
      const newestFirst = [...ids].reverse();
      const first = (await store.listFor(OWNERS[1])).map((r) => r.id);
      expect(first).toEqual(newestFirst.slice(0, PAGE));
      const rest = (await store.listFor(OWNERS[1], first.at(-1))).map((r) => r.id);
      expect(rest).toEqual(newestFirst.slice(PAGE));
      expect(await store.listFor(OWNERS[1], rest.at(-1))).toEqual([]);
      const newer = await round({ createdAt: at(1000) });
      const others = await store.listFor(OWNERS[0]);
      expect(others.every((r) => r.owner === OWNERS[0])).toBe(true);
      expect(await store.listFor(OWNERS[1], newer), "another account's round is no place to go on from").toEqual([]);
      expect(await store.listFor("nobody")).toEqual([]);
    });
    it("finds everyone's rounds that have not ended", async () => {
      const [a, b, c] = [await round(), await round({ status: "finishing", owner: OWNERS[1] }), await round({ status: "ended" })];
      const ids = (await store.unfinished()).map((r) => r.id);
      expect(ids).toEqual(expect.arrayContaining([a, b]));
      expect(ids).not.toContain(c);
    });

    it("keeps 100 log entries added at once in order, and goes on counting after a restart", async () => {
      const id = await round();
      const before = Date.now();
      const added = Array.from({ length: 100 }, (_, i) => store.appendEvent(id, "t", { i }));
      // Not waited for: reading waits for them.
      const events = await store.readEvents(id);
      expect(events.map((e) => [e.seq, e.data.i])).toEqual(Array.from({ length: 100 }, (_, i) => [i + 1, i]));
      expect(events.every((e, i) => i === 0 || e.ts >= events[i - 1].ts)).toBe(true);
      expect(Math.abs(Date.parse(events[99].ts) - before)).toBeLessThan(1000);
      expect(await Promise.all(added)).toEqual(events);
      expect(await s.again().appendEvent(id, "later", {})).toMatchObject({ seq: 101, type: "later", data: {} });
    });
    it("keeps the logs of two rounds apart", async () => {
      const [a, b] = [await round(), await round()];
      await Promise.all([store.appendEvent(a, "x", { of: "a" }), store.appendEvent(b, "x", { of: "b" }), store.appendEvent(a, "y", {})]);
      expect((await store.readEvents(a)).map((e) => [e.seq, e.type])).toEqual([[1, "x"], [2, "y"]]);
      expect((await store.readEvents(b)).map((e) => [e.seq, e.data])).toEqual([[1, { of: "b" }]]);
    });
    it("keeps any text of the log exactly", async () => {
      const id = await round();
      const data = { z: 1, a: ["nul \0", "half \ud83d", "😀", "\\u0000", "\u001b[31m\r\n"], nested: { n: null, deep: [{ x: 1.5 }] } };
      await store.appendEvent(id, "odd", data);
      const [event] = await store.readEvents(id);
      expect(event.data).toEqual(data);
      expect(Object.keys(event.data), "in the same order").toEqual(["z", "a", "nested"]);
    });

    it("keeps file versions by their content", async () => {
      const id = await round();
      const bytes = Buffer.from([0, 255, 128, 10, 0]);
      const [one, two, empty, again] = [await store.putSnapshot(id, "one"), await store.putSnapshot(id, bytes), await store.putSnapshot(id, ""), await store.putSnapshot(id, "one")];
      expect(again).toBe(one);
      expect((await store.getSnapshot(id, one))!.toString()).toBe("one");
      expect((await store.getSnapshot(id, two))!.equals(bytes)).toBe(true);
      expect((await store.getSnapshot(id, empty))!.length).toBe(0);
      expect(await store.getSnapshot(id, "../attempt.json")).toBeNull();
      expect(await store.getSnapshot(await round(), one), "another round's").toBeNull();
    });

    it("keeps the output and the result of each test run", async () => {
      const id = await round();
      expect(await store.lastRun(id)).toBe(0);
      await store.putRun(id, 1, { output: "a\0b é\n", result: { status: "scored", tests: [{ name: "nul \0" }] } });
      await store.putRun(id, 2, { output: "", result: null });
      expect(await store.lastRun(id)).toBe(2);
      expect(await store.getRun(id, 1)).toEqual({ output: "a\0b é\n", result: { status: "scored", tests: [{ name: "nul \0" }] } });
      expect(await store.getRun(id, 2)).toEqual({ output: "", result: null });
      expect(await store.getRun(id, 3)).toBeNull();
    });
    it("keeps the report and the narrative apart, and replaces them", async () => {
      const id = await round();
      await store.putNarrative(id, { overview: "first" }, "# first\n");
      expect(await store.getReport(id)).toBeNull();
      await store.putNarrative(id, { overview: "second", b: 1, a: 2 }, "# second \0\n");
      await store.putReport(id, { band: "x" }, "# report\n");
      expect(JSON.stringify(await store.getNarrative(id))).toBe('{"overview":"second","b":1,"a":2}');
      expect(await store.getReport(id)).toEqual({ band: "x" });
    });
  });
}
