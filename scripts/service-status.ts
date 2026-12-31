#!/usr/bin/env -S npx tsx
// `npm run service:status`: how much the public service is used today, beside its limits. Counts only.
// Asks the database named in .env.online and changes nothing.
import { readHostedSettings, readLimits } from "../server/src/config.js";
import { describeStatus, readStatus } from "../server/src/status.js";
import { databaseOn, openPool, secretsOf } from "../server/src/store/db.js";
import { readOnlineFile } from "./online.js";

let pool: ReturnType<typeof openPool> | undefined;
try {
  const env = readOnlineFile();
  const { databaseUrl, signUps } = readHostedSettings(env);
  const limits = readLimits(env);
  pool = openPool(databaseUrl);
  console.log(describeStatus(await readStatus(databaseOn(pool, secretsOf(databaseUrl)), Date.now()), limits, signUps));
} catch (e) {
  console.error((e instanceof Error ? e.message : String(e)).replace(/\.env\b(?!\.\w)/g, ".env.online"));
  process.exitCode = 1;
} finally {
  await pool?.end();
}
