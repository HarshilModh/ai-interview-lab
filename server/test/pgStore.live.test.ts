import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import { readLimits, ROOT } from "../src/config.js";
import { Limits } from "../src/limits.js";
import { databaseOn, openPool, secretsOf } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { PgStore } from "../src/store/PgStore.js";
import type { AttemptRecord } from "../src/store/Store.js";
import { addOwners, storeContract } from "./storeContract.js";

// Uses the real database, in a schema of its own that it removes: `NEON_LIVE_TEST=1 npx vitest run pgStore.live`
// in server/. Only DATABASE_URL is read from .env.
const SCHEMA = `rehearse_test_${process.pid}`;

const live = process.env.NEON_LIVE_TEST === "1";
async function prepare() {
  const url = parseEnv(fs.readFileSync(path.join(ROOT, ".env"), "utf8")).DATABASE_URL;
  if (!url) throw new Error("NEON_LIVE_TEST=1 needs DATABASE_URL in .env");
  // The search path belongs to a connection, so Neon's shared connections (-pooler) cannot be used here.
  const pool = openPool(url.replace("-pooler.", "."), { options: `-c search_path=${SCHEMA}` });
  const db = databaseOn(pool, secretsOf(url));
  await db.query(`create schema ${SCHEMA}`);
  await migrate(db);
  await addOwners(db);
  return {
    db,
    store: new PgStore(db, "/nowhere"),
    again: () => new PgStore(db, "/nowhere"),
    close: async () => {
      await db.query(`drop schema ${SCHEMA} cascade`);
      await pool.end();
    },
  };
}
if (live) {
  storeContract("PgStore on Neon", prepare);
  // The database of the other tests has one connection, so there nothing happens at the same moment.
  it("ten starts over ten connections give one round", { timeout: 60_000 }, async () => {
    const { db, close } = await prepare();
    try {
      const [{ id: owner }] = await db.query<{ id: string }>('select id from "user" limit 1');
      const store = new PgStore(db, "/nowhere", new Limits(readLimits({}), "secret"));
      const start = (_: unknown, i: number) => store.create({ id: `start${i}aaaaaa`, owner, challengeId: "maze-solver", status: "active", createdAt: new Date().toISOString() } as AttemptRecord);
      const all = await Promise.allSettled(Array.from({ length: 10 }, start));
      expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const r of all) if (r.status === "rejected") expect(r.reason).toMatchObject({ status: 409, extra: { limit: "open" } });
      expect(await db.query("select rounds from daily_use")).toEqual([{ rounds: 1 }]);
      expect(await db.query("select 1 as yes from rounds")).toHaveLength(1);
    } finally {
      await close();
    }
  });
} else {
  describe.skip("PgStore on Neon (NEON_LIVE_TEST=1)", () => {});
}
