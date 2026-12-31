import { PGlite } from "@electric-sql/pglite";
import { Sandbox as Machine } from "e2b";
import { describe, expect, it } from "vitest";
import type WebSocket from "ws";
import { workspaceDir } from "../src/attempts.js";
import { installationIn } from "../src/installation.js";
import { databaseOn } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { PgStore } from "../src/store/PgStore.js";
import type { AttemptRecord } from "../src/store/Store.js";
import { inCloud, liveKey, machinesOf, serve, terminalOf } from "./e2bLive.js";
import { treeOf } from "./helpers.js";
import { pglitePool } from "./pglitePool.js";
import { addOwners, OWNERS } from "./storeContract.js";

// Uses E2B and its credit. Skipped unless E2B_LIVE_TEST=1: see e2bLive.ts.

const live = describe.runIf(liveKey !== undefined);
class OwnedStore extends PgStore {
  create = (rec: AttemptRecord, start?: Buffer) => PgStore.prototype.create.call(this, { ...rec, owner: OWNERS[0] }, start);
}

live("a round at E2B whose server loses its disk", () => {
  it("goes on with the terminal's edit, and without its sandbox with the last saved versions", async ({ onTestFinished }) => {
    const pg = new PGlite();
    const db = databaseOn(pglitePool(pg));
    await migrate(db);
    await addOwners(db);
    const open: WebSocket[] = [];
    const servers: Awaited<ReturnType<typeof serve>>[] = [];
    /** Each one has an empty disk, and knows the round and its sandbox from the database only. */
    const another = async () => {
      const s = await serve((store) => inCloud(store, { installation: installationIn(db) }), [], (root) => new OwnedStore(db, root));
      servers.push(s);
      await s.sandbox.cleanupOrphans((await s.store.unfinished()).map((r) => r.id));
      return s;
    };
    const first = await another();
    const id = await first.start("movie-watchlist");
    onTestFinished(async () => {
      for (const ws of open) ws.terminate();
      for (const s of [...servers].reverse()) await s.close();
      expect(await machinesOf(id)).toEqual([]);
      await pg.close();
    });
    const [machine] = await machinesOf(id);
    expect((await first.call("PUT", `/attempts/${id}/file?path=notes.md`, { content: "saved\n" })).status).toBe(200);
    const t = await terminalOf(first.host, id, open);
    await t.see(/\$ $/);
    t.type("echo typed > typed.txt; printf '#!/bin/sh\\n' > run.sh; chmod +x run.sh; echo 'more' >> notes.md; echo do''ne\r");
    await t.see(/done/);

    const second = await another();
    const from = Date.now();
    const view = await second.call("GET", `/attempts/${id}`);
    console.log(`the round was back after ${Date.now() - from} ms`);
    expect(view.body).toMatchObject({ status: "active", sandbox: "running", filesRestored: null });
    const read = async (s: typeof second, file: string) => (await s.call("GET", `/attempts/${id}/file?path=${file}`)).body.content;
    expect([await read(second, "notes.md"), await read(second, "typed.txt")]).toEqual(["saved\nmore\n", "typed\n"]);
    expect(treeOf(workspaceDir(second.store, id))["run.sh"]).toMatch(/^file x /);
    expect(await machinesOf(id)).toEqual([machine]);

    await Machine.kill(machine, { apiKey: liveKey });
    const third = await another();
    const after = await third.call("GET", `/attempts/${id}`);
    expect(after.body).toMatchObject({ status: "active", sandbox: "running", filesRestored: expect.any(String) });
    expect(await read(third, "notes.md")).toBe("saved\n");
    expect((await third.call("GET", `/attempts/${id}/file?path=typed.txt`)).status).toBe(404);
    const inside = await third.sandbox.exec(id, ["cat", "notes.md"]);
    expect(inside.output, "the new sandbox has them").toBe("saved\n");
    expect((await third.call("DELETE", `/attempts/${id}`)).status).toBe(200);
  }, 120_000);
});
