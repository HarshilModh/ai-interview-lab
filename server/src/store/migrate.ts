import fs from "node:fs";
import path from "node:path";
import type { Db } from "./db.js";

/** The structure of the database: numbered files, each applied once, in order. An applied file is never changed. */
const SQL_DIR = path.join(import.meta.dirname, "sql");
/** Any fixed number: two that prepare the same database at once wait for each other. */
const LOCK = 7_346_201;

export interface Migration {
  number: number;
  name: string;
  sql: string;
}

export function migrationsIn(dir = SQL_DIR): Migration[] {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  return files.map((name, i) => {
    const number = Number(/^(\d{3})-[a-z0-9-]+\.sql$/.exec(name)?.[1]);
    if (number !== i + 1) throw new Error(`${name}: expected a file named ${String(i + 1).padStart(3, "0")}-<name>.sql`);
    return { number, name, sql: fs.readFileSync(path.join(dir, name), "utf8") };
  });
}

/** The number of the last file that was applied. Changes nothing, also when the database is empty. */
async function versionOf(query: Db["query"]): Promise<number> {
  const [{ there }] = await query<{ there: boolean }>("select to_regclass('schema_version') is not null as there");
  if (!there) return 0;
  const [{ version }] = await query<{ version: number }>("select coalesce(max(number), 0)::int as version from schema_version");
  return version;
}

const TOO_NEW = "The database was prepared by a newer version of Rehearse. Update this copy, then start it again.";

/** Apply what is missing. Returns the names of the files applied. A file that fails leaves nothing behind. */
export async function migrate(db: Db, all = migrationsIn()): Promise<string[]> {
  const applied: string[] = [];
  for (;;) {
    const done = await db.transaction(async (query) => {
      await query("select pg_advisory_xact_lock($1)", [LOCK]);
      const version = await versionOf(query);
      if (version > all.length) throw new Error(TOO_NEW);
      const next = all[version];
      if (!next) return null;
      if (version === 0) {
        await query("create table if not exists schema_version (number integer primary key, name text not null, applied_at timestamptz not null default now())");
      }
      await query(next.sql);
      await query("insert into schema_version (number, name) values ($1, $2)", [next.number, next.name]);
      return next.name;
    });
    if (done === null) return applied;
    applied.push(done);
  }
}

/** For the start of the server, which never changes the structure: throws unless it is the one this version needs. */
export async function checkVersion(db: Db, all = migrationsIn()): Promise<void> {
  const version = await versionOf(db.query);
  if (version > all.length) throw new Error(TOO_NEW);
  if (version < all.length) {
    const state = version === 0 ? "is not prepared yet" : `is at step ${version}, and this version needs ${all.length}`;
    throw new Error(`The database ${state}. Run \`npm run setup:hosted\`, then start again.`);
  }
}
