import type pg from "pg";
import { workspaceDir, type Deps } from "./attempts.js";
import { configuredAssistant } from "./assistant/select.js";
import { config, maxCloudSandboxes, readHostedSettings, readLimits, secretFor, type Env } from "./config.js";
import { installationIn } from "./installation.js";
import { countSandboxUse } from "./sandboxTime.js";
import { FsStore } from "./store/FsStore.js";

/**
 * THE TWO MODES
 *
 * local    everything on this computer: code runs in Docker, rounds are files in attempts/
 * hosted   nothing on the player's computer: code runs in cloud sandboxes, rounds are in a
 *          database, and people sign in
 *
 * The mode decides everything together, here and nowhere else. No other setting chooses a
 * sandbox or a store, so the two can never be mixed.
 */
export type Mode = "local" | "hosted";

/** The mode the server was started in: local unless REHEARSE_MODE says otherwise. Throws for any other value. */
export function readMode(env: Env = process.env): Mode {
  const mode = env.REHEARSE_MODE?.trim() || "local";
  if (mode !== "local" && mode !== "hosted") {
    throw new Error(`REHEARSE_MODE is ${JSON.stringify(mode)}, but it must be "local" or "hosted".`);
  }
  return mode;
}

/**
 * The implementations a mode uses. Async because what belongs to the hosted version only is
 * imported inside its branch, so neither mode loads what only the other one uses. Hosted mode does not start without its
 * settings and a prepared database: this throws, and says what to do. Tests bring their own `pool`.
 */
export async function createServices(mode: Mode, env: Env = process.env, more: { pool?: pg.Pool } = {}): Promise<Deps> {
  if (mode === "hosted") {
    const settings = readHostedSettings(env);
    const limitSettings = readLimits(env);
    const [{ E2BSandbox }, { databaseOn, DatabaseError, guardedPool, openPool, secretsOf }, { checkVersion }, { PgStore }, { accountsOn }, { accountAssistant }, { Limits }, { RequestLimit }] = await Promise.all([
      import("./sandbox/E2BSandbox.js"), import("./store/db.js"), import("./store/migrate.js"), import("./store/PgStore.js"), import("./accounts/auth.js"), import("./accounts/accountKeys.js"), import("./limits.js"), import("./requests.js"),
    ]);
    const secrets = secretsOf(settings.databaseUrl);
    const pool = more.pool ?? openPool(settings.databaseUrl);
    const db = databaseOn(pool, secrets);
    await checkVersion(db).catch((e) => {
      throw e instanceof DatabaseError ? new Error("The database could not be used; the reason is in the line above. Check DATABASE_URL in .env, then start again.") : e;
    });
    // The folder holds working copies only.
    const limits = new Limits(limitSettings, secretFor("daily use", settings.secret));
    const store = new PgStore(db, config.hostedAttemptsDir, limits);
    const deps: Deps = {
      sandbox: new E2BSandbox({
        apiKey: env.E2B_API_KEY?.trim() || undefined,
        workspaceDir: (id) => workspaceDir(store, id),
        installation: installationIn(db),
        maxSandboxes: maxCloudSandboxes(env),
        onUse: (use) => countSandboxUse(deps, use),
      }),
      store,
      flush: () => store.flush(),
      limits: { settings: limits.settings, standing: (owner) => limits.standing(db, owner), redeem: (owner, code) => limits.redeem(db, owner, code), tidy: () => limits.tidy(db) },
      requests: new RequestLimit(settings.publicService),
      contactEmail: settings.contactEmail,
      accounts: accountsOn({
        pool: guardedPool(pool, secrets),
        secret: secretFor("sessions", settings.secret),
        publicUrl: settings.publicUrl,
        github: settings.github,
        signUps: settings.signUps,
      }),
      // API keys only, each account its own. A provider that signs in through a program on this computer belongs to local mode.
      assistant: accountAssistant(db, secretFor("ai keys", settings.secret), env),
    };
    return deps;
  }
  const { DockerSandbox } = await import("./sandbox/DockerSandbox.js");
  return {
    sandbox: new DockerSandbox({ image: config.image, label: config.label, containerPrefix: config.containerPrefix, imageVersion: config.imageVersion }),
    store: new FsStore(config.attemptsDir),
    recordTerminals: true,
    assistant: configuredAssistant(),
  };
}
