import type { PGlite } from "@electric-sql/pglite";
import type pg from "pg";

/**
 * Postgres inside the test process, looking like a pool of `pg`: the same code runs in tests
 * without a network or Docker. There is one connection, so whoever has a client keeps the others
 * waiting until it is released, as with a pool of size 1.
 */
export function pglitePool(db: PGlite): pg.Pool {
  let last: Promise<unknown> = Promise.resolve();
  const run = async (text: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
    const sql = typeof text === "string" ? text : text.text;
    const params = values ?? (typeof text === "string" ? undefined : text.values);
    // Only without parameters may there be several statements, as with `pg`.
    if (!params?.length) {
      const all = await db.exec(sql);
      const r = all[all.length - 1] ?? { rows: [], affectedRows: 0 };
      return { rows: r.rows, rowCount: r.rows.length || r.affectedRows || 0, command: sql.trim().split(/\s/)[0].toUpperCase() };
    }
    const r = await db.query(sql, params as any[]);
    return { rows: r.rows, rowCount: r.rows.length || r.affectedRows || 0, command: sql.trim().split(/\s/)[0].toUpperCase() };
  };
  const connect = async () => {
    const before = last;
    let release!: () => void;
    last = new Promise<void>((done) => { release = done; });
    await before;
    // A pool closes a connection on which something failed, which ends its transaction. This one stays open.
    return { query: run, release: (failed?: unknown) => void (failed ? db.exec("rollback").finally(release) : release()) };
  };
  const query = async (text: any, values?: unknown[]) => {
    const client = await connect();
    try {
      return await client.query(text, values);
    } finally {
      client.release();
    }
  };
  return { connect, query, on: () => {}, end: async () => {} } as unknown as pg.Pool;
}
