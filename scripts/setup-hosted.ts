#!/usr/bin/env -S npx tsx
// `npm run setup:hosted`: builds the images of hosted mode's sandboxes at E2B, one for each
// different set of packages. An image that exists already is left alone, so running this again
// costs nothing. Then it prepares the database at DATABASE_URL, applying what is missing.
// Needs E2B_API_KEY (see .env.example). Local mode needs none of this.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AuthenticationError, Sandbox, Template, TemplateNotFoundError } from "e2b";
import { listChallenges, packagesOf, type Challenge } from "../server/src/challenges.js";
import { config, MAKE_SECRET } from "../server/src/config.js";
import { RUNTIMES as SERVER_RUNTIMES } from "../server/src/runtimes.js";
import { describeImage, imageName, MACHINE, prepareContext, ROOT_CHECK, type ImagePlan } from "../server/src/sandbox/cloudImage.js";
import { RUNTIMES } from "./lib.mjs";

/** One image for each different set of packages. */
export function imagePlans(challenges: Challenge[] = listChallenges(), sandboxDir = config.sandboxDir): ImagePlan[] {
  const plans = new Map<string, ImagePlan>();
  for (const c of challenges) {
    const name = imageName(packagesOf(c), sandboxDir);
    plans.set(name, {
      name,
      runtime: c.runtime,
      packageFiles: SERVER_RUNTIMES[c.runtime].depsFiles.map((f) => path.join(c.dir, "solution", f)),
      install: RUNTIMES[c.runtime].install,
    });
  }
  return [...plans.values()];
}

/** What setup needs from the cloud service. Tests pass a stand-in. */
export interface Service {
  exists(name: string): Promise<boolean>;
  build(plan: ImagePlan, log: (line: string) => void): Promise<void>;
  /** The ways a candidate could become root in the image. */
  waysToRoot(name: string): Promise<string[]>;
  remove(name: string): Promise<void>;
}

const AT_ONCE = 4;

/** Build the images that are missing. Returns their names. Rejects when one cannot be built or is not safe. */
export async function buildMissing(plans: ImagePlan[], service: Service, log: (line: string) => void): Promise<string[]> {
  const missing: ImagePlan[] = [];
  for (const p of plans) {
    if (await service.exists(p.name)) log(`==> ${p.name}: up to date`);
    else missing.push(p);
  }
  const one = async (p: ImagePlan) => {
    const started = Date.now();
    log(`==> ${p.name}: building`);
    await service.build(p, (line) => log(`    ${p.name}: ${line}`));
    // The image must not stay when it is unsafe or could not be checked: its name says it is ready.
    let ways: string[];
    try {
      ways = await service.waysToRoot(p.name);
    } catch (e) {
      await service.remove(p.name);
      throw e;
    }
    if (ways.length > 0) {
      await service.remove(p.name);
      throw new Error(`${p.name} was built and removed again, because a candidate could become root in it:\n  ${ways.join("\n  ")}`);
    }
    log(`==> ${p.name}: built and checked in ${Math.round((Date.now() - started) / 1000)} s`);
  };
  // The first one alone: the others then find its tools ready.
  if (missing.length > 0) await one(missing[0]);
  const rest = missing.slice(1);
  const failed: unknown[] = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let p = rest.shift(); p; p = rest.shift()) await one(p).catch((e) => failed.push(e));
  }));
  if (failed.length > 0) throw failed[0];
  return missing.map((p) => p.name);
}

/** Try to become root in a sandbox of the image, then remove the sandbox. */
export async function waysToRoot(name: string, apiKey: string): Promise<string[]> {
  const box = await Sandbox.create(name, {
    apiKey, timeoutMs: 120_000, allowInternetAccess: false, network: { allowPublicTraffic: false }, metadata: { app: "rehearse", kind: "check" },
  });
  try {
    const r = await box.commands.run(ROOT_CHECK, { user: "sandbox", shell: ["/bin/bash", "-c"], timeoutMs: 90_000 });
    return r.stdout.split("\n").filter(Boolean);
  } finally {
    await box.kill().catch(() => {});
  }
}

function e2b(apiKey: string): Service {
  return {
    exists: async (name) => {
      try {
        // A build that failed takes the name too, so ask for one that is ready.
        return (await Template.getInfo(name, { apiKey })).defaultBuild !== undefined;
      } catch (e) {
        if (e instanceof TemplateNotFoundError) return false;
        throw e;
      }
    },
    build: async (plan, log) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rehearse-image-"));
      try {
        prepareContext(plan, dir);
        await Template.build(describeImage(Template, plan, dir), plan.name, {
          ...MACHINE, apiKey,
          onBuildLogs: (e) => {
            if (e.level === "error" || e.level === "warn") log(e.message.trim());
          },
        });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
    waysToRoot: (name) => waysToRoot(name, apiKey),
    remove: async (name) => void (await Template.delete(name, { apiKey })),
  };
}

/** Bring the structure of the database up to date. */
async function prepareDatabase(url: string, log: (line: string) => void): Promise<void> {
  const { databaseOn, openPool, secretsOf } = await import("../server/src/store/db.js");
  const { migrate } = await import("../server/src/store/migrate.js");
  const pool = openPool(url);
  try {
    const applied = await migrate(databaseOn(pool, secretsOf(url)));
    log(applied.length === 0 ? "==> database: up to date" : `==> database: applied ${applied.join(", ")}`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const apiKey = process.env.E2B_API_KEY?.trim();
  if (!apiKey) {
    console.error("E2B_API_KEY is not set. Make a key at https://e2b.dev/dashboard, put it in .env, and run `npm run setup:hosted` again.");
    process.exit(1);
  }
  try {
    const built = await buildMissing(imagePlans(), e2b(apiKey), console.log);
    const database = process.env.DATABASE_URL?.trim();
    if (database) await prepareDatabase(database, console.log);
    else console.log("==> database: skipped, because DATABASE_URL is not set");
    if (!process.env.REHEARSE_SECRET?.trim()) console.log(`==> REHEARSE_SECRET is not set. Hosted mode needs it: put the result of this in .env\n    ${MAKE_SECRET}`);
    console.log(`==> Setup complete (${built.length === 0 ? "nothing to build" : `${built.length} built`})`);
  } catch (e) {
    const reason = e instanceof AuthenticationError ? "E2B refused the key. Check E2B_API_KEY in .env." : e instanceof Error ? e.message : String(e);
    console.error(`\nsetup failed: ${reason.replaceAll(apiKey, "***")}`);
    process.exit(1);
  }
}
