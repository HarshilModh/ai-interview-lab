import { randomUUID } from "node:crypto";
import type { Db } from "./store/db.js";

/**
 * Which installation started a cloud sandbox, so that two of them can use one account at the cloud
 * service and never remove each other's. It is a random name kept in the database with the rounds,
 * because whoever has the rounds knows which sandboxes are still needed, also after the disk was
 * lost. Made and asked for once per server; when the database does not answer, the next use asks again.
 */
export function installationIn(db: Pick<Db, "query">): () => Promise<string> {
  let known: Promise<string> | null = null;
  const ask = async () => {
    // Two servers may start at the same moment: the first name stays, and both read it.
    await db.query("insert into server_state (name, value) values ('installation', $1) on conflict (name) do nothing", [randomUUID()]);
    const [{ value }] = await db.query<{ value: string }>("select value from server_state where name = 'installation'");
    return value;
  };
  return () => (known ??= ask().catch((e) => {
    known = null;
    throw e;
  }));
}
