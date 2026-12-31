import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { describe } from "vitest";
import { ROOT } from "../src/config.js";
import { databaseOn, openPool, secretsOf } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { PgStore } from "../src/store/PgStore.js";
import { addOwners, storeContract } from "./storeContract.js";

// Uses the real database, in a schema of its own that it removes: `NEON_LIVE_TEST=1 npx vitest run pgStore.live`
// in server/. Only DATABASE_URL is read from .env.
const SCHEMA = `rehearse_test_${process.pid}`;

const live = process.env.NEON_LIVE_TEST === "1";
if (live) {
  storeContract("PgStore on Neon", async () => {
    const url = parseEnv(fs.readFileSync(path.join(ROOT, ".env"), "utf8")).DATABASE_URL;
    if (!url) throw new Error("NEON_LIVE_TEST=1 needs DATABASE_URL in .env");
    // The search path belongs to a connection, so Neon's shared connections (-pooler) cannot be used here.
    const pool = openPool(url.replace("-pooler.", "."), { options: `-c search_path=${SCHEMA}` });
    const db = databaseOn(pool, secretsOf(url));
    await db.query(`create schema ${SCHEMA}`);
    await migrate(db);
    await addOwners(db);
    return {
      store: new PgStore(db, "/nowhere"),
      again: () => new PgStore(db, "/nowhere"),
      close: async () => {
        await db.query(`drop schema ${SCHEMA} cascade`);
        await pool.end();
      },
    };
  });
} else {
  describe.skip("PgStore on Neon (NEON_LIVE_TEST=1)", () => {});
}
