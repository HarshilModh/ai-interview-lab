import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { readHostedSettings } from "./config.js";
import { migrate } from "./store/migrate.js";

/** Bring the structure of the database up to date. */
export async function prepareDatabase(url: string, log: (line: string) => void): Promise<void> {
  const { databaseOn, openPool, secretsOf } = await import("./store/db.js");
  const pool = openPool(url);
  try {
    const applied = await migrate(databaseOn(pool, secretsOf(url)));
    log(applied.length === 0 ? "==> database: up to date" : `==> database: applied ${applied.join(", ")}`);
  } finally {
    await pool.end();
  }
}

// `node --import tsx src/prepare.ts`: what a new version needs before it starts. The public server runs it from the new image.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await prepareDatabase(readHostedSettings().databaseUrl, console.log);
  } catch (e) {
    console.error(`prepare failed: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
