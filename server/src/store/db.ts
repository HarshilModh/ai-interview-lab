import pg from "pg";
import { HttpError } from "../errors.js";

/** What people read when the database fails. The reason is in the server's log. */
const MESSAGE = "The service cannot be reached right now. Try again in a moment.";
const TIME_LIMIT_MS = 10_000;
/** How long something is tried again while somebody waits for it. */
export const ASK_FOR_MS = 6_000;

export class DatabaseError extends HttpError {
  constructor(
    /** The database did not answer, so the same thing may work a moment later. False: it refused. */
    public readonly unreachable: boolean,
  ) {
    super(503, MESSAGE);
  }
}

export type Query = <T = Record<string, any>>(sql: string, values?: unknown[]) => Promise<T[]>;

export interface Db {
  query: Query;
  /** All or nothing. The statements must go through the function given. */
  transaction<T>(work: (query: Query) => Promise<T>): Promise<T>;
}

/** Errors that say "not now": no answer, no connection, or the database is starting, stopping or full. */
function isUnreachable(e: unknown): boolean {
  // Only the database's own answers have a severity.
  if (!(e && typeof e === "object" && "severity" in e)) return true;
  return /^(08|53|57P|XX)/.test(String((e as { code?: unknown }).code));
}

/** The parts of an error message that must not be written anywhere: address, user, password, name. */
export function secretsOf(url: string): string[] {
  const u = new URL(url);
  const parts = [u.hostname, u.hostname.split(".")[0], u.password, u.username, u.pathname.slice(1)].map(decodeURIComponent);
  // A short word would take away more than it hides.
  return [...new Set([...parts, u.password])].filter((p) => p.length > 3).sort((a, b) => b.length - a.length);
}

const IP_ADDRESS = /\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b|\b[0-9a-f]{1,4}(:[0-9a-f]{0,4}){3,7}\b/gi;

/** Turns whatever goes wrong into a DatabaseError, and writes the reason in the server's log without `secrets`. */
function reporter(secrets: string[]): (e: unknown) => DatabaseError {
  let last = { text: "", at: 0 };
  return (e) => {
    if (e instanceof DatabaseError) return e;
    const code = (e as { code?: unknown })?.code;
    let text = `${code ? `${code}: ` : ""}${e instanceof Error ? e.message : String(e)}`;
    for (const s of secrets) text = text.replaceAll(s, "***");
    text = text.replace(IP_ADDRESS, "***");
    // During an interruption the same error comes again and again.
    if (text !== last.text || Date.now() - last.at > 10_000) {
      console.error(`[database] ${text}`);
      last = { text, at: Date.now() };
    }
    return new DatabaseError(isUnreachable(e));
  };
}

/** Runs statements on a pool. Everything that goes wrong becomes a DatabaseError. */
export function databaseOn(pool: Pick<pg.Pool, "connect">, secrets: string[] = []): Db {
  const failed = reporter(secrets);

  /** A connection on which something failed is closed, not used again: it may still be busy, or in a transaction. */
  async function using<T>(work: (query: Query) => Promise<T>): Promise<T> {
    let client: pg.PoolClient;
    try {
      client = await pool.connect();
    } catch (e) {
      throw failed(e);
    }
    let error: Error | undefined;
    try {
      return await work(async (sql, values) => {
        try {
          return (await client.query(sql, values)).rows;
        } catch (e) {
          throw failed(e);
        }
      });
    } catch (e) {
      error = e instanceof Error ? e : new Error(String(e));
      throw e;
    } finally {
      client.release(error);
    }
  }

  return {
    query: (sql, values) => using((query) => query(sql, values) as Promise<any>),
    transaction: (work) => using(async (query) => {
      await query("begin");
      const result = await work(query);
      await query("commit");
      return result;
    }),
  };
}

/**
 * The connections to the database at `url`. Unused ones are closed after a minute, and nothing is
 * sent without a reason, so that the database can sleep.
 */
export function openPool(url: string, more: pg.PoolConfig = {}): pg.Pool {
  const u = new URL(url);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) u.searchParams.set("sslmode", "verify-full");
  const pool = new pg.Pool({
    connectionString: u.href,
    max: 10,
    connectionTimeoutMillis: TIME_LIMIT_MS,
    query_timeout: TIME_LIMIT_MS,
    idleTimeoutMillis: 60_000,
    keepAlive: true,
    allowExitOnIdle: true,
    ...more,
  });
  // The database closes unused connections when it goes to sleep. The next query opens a new one.
  pool.on("error", () => {});
  return pool;
}

/**
 * The pool for a library that wants one of `pg`: its errors, too, are DatabaseErrors without an
 * address, and a connection on which something failed is closed.
 */
export function guardedPool(pool: Pick<pg.Pool, "connect">, secrets: string[] = []): pg.Pool {
  const failed = reporter(secrets);
  const connect = async () => {
    const client = await pool.connect().catch((e) => { throw failed(e); });
    let error: Error | undefined;
    return {
      query: async (...args: Parameters<pg.PoolClient["query"]>) => {
        try {
          return await client.query(...args);
        } catch (e) {
          throw (error = failed(e));
        }
      },
      release: (e?: Error | boolean) => client.release(error ?? e),
    };
  };
  return { connect, end: async () => {} } as unknown as pg.Pool;
}

const RETRY_WAIT_MS = [250, 500, 1000, 2000];

/**
 * Do something that may be done twice, and do it again until `until` while the database does not answer.
 * `told` hears when it did not, and 0 once it did.
 */
export async function whileAway<T>(work: () => Promise<T>, until: number, told: (failedAt: number) => void = () => {}): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      const done = await work();
      told(0);
      return done;
    } catch (e) {
      if (!(e instanceof DatabaseError && e.unreachable)) throw e;
      const at = Date.now();
      told(at);
      const wait = RETRY_WAIT_MS[Math.min(n, RETRY_WAIT_MS.length - 1)];
      if (at + wait > until) throw e;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}
