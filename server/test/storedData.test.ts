// The privacy policy is written from docs/stored-data.md. Nothing the database keeps may be missing there.
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { config, ROOT } from "../src/config.js";
import { databaseOn } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { pglitePool } from "./pglitePool.js";

const policy = fs.readFileSync(path.join(config.siteDir, "privacy.html"), "utf8");
/** Table and column -> its row in the policy, or why it has none. */
const listed = new Map(
  [...fs.readFileSync(path.join(ROOT, "docs/stored-data.md"), "utf8").matchAll(/^\| (\w+) \| (.+?) \| (.+?) \|$/gm)]
    .slice(1) // the heading
    .flatMap(([, table, columns, where]) => columns.split(", ").map((c) => [`${table}.${c}`, where] as const)),
);
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await migrate(databaseOn(pglitePool(db)));
});
afterAll(() => db.close());

it("the list names every column of the database, and no other", async () => {
  const { rows } = await db.query<{ c: string }>("select table_name || '.' || column_name c from information_schema.columns where table_schema = 'public'");
  expect([...listed.keys()].sort()).toEqual(rows.map((r) => r.c).sort());
});

it("the policy has a row for everything that says something about a person, and none for what is not stored", () => {
  const rows = [...policy.matchAll(/<tr id="(kept-[\w-]+)">/g)].map((m) => m[1]);
  const wanted = new Set([...listed.values()].filter((w) => w !== "always empty" && w !== "not personal"));
  expect(rows.sort()).toEqual([...wanted].sort());
});

it("the policy names every company that receives something", () => {
  for (const company of ["GitHub", "Amazon Web Services", "Neon", "E2B", "Google (Gemini)", "Anthropic (Claude)"]) expect(policy).toMatch(new RegExp(`<dt>[^<]*${company.replace(/[()]/g, "\\$&")}`));
});
