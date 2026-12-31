// The settings of the public service, in a file of their own: .env.online (never committed).
// They are read into an object of their own too, so they never mix with those of .env.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadDotEnv, maxCloudSandboxes, readHostedSettings, readLimits, ROOT, type Env } from "../server/src/config.js";

export const ONLINE_FILE = path.join(ROOT, ".env.online");

/** What the server online uses. Everything else stays out of AWS, an AI key of the owner for example. */
const USED = /^(DATABASE_URL|GITHUB_CLIENT_ID|GITHUB_CLIENT_SECRET|REHEARSE_SECRET|E2B_API_KEY|PUBLIC_URL|PUBLIC_SERVICE|SIGN_UPS|CONTACT_EMAIL|CLOUD_MAX_SANDBOXES|ROUNDS_UNTIL|LIMIT_[A-Z_]+|PROMO_CODE|PROMO_ROUNDS_PER_DAY|(GEMINI|CLAUDE)_(MODEL_STRONG|MODEL_WEAK|CONTEXT_WINDOW|EFFORT)|ASSISTANT_(TIER|PROVIDER|MESSAGE_BUDGET|TOKEN_CAP))$/;

export const template = (secret: string): string => `# The settings of the public service. docs/hosting.md explains them. Never commit this file.
# After a change: npm run secrets:hosted, then \`sudo rehearse restart\` on the server.

# The address people open, for example https://rehearse.example.com
PUBLIC_URL=
# From the Neon project of the public service, not the one you develop with (a direct connection, not a pooled one)
DATABASE_URL=
# From a GitHub sign-in (OAuth app) made for the address above
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
# From https://e2b.dev/dashboard
E2B_API_KEY=

# Made for you. Keep it: with another one everybody has to sign in and save their AI keys again.
REHEARSE_SECRET=${secret}

PUBLIC_SERVICE=on
# "open" lets new people make an account
SIGN_UPS=closed
# The last day (in UTC) on which rounds can start
ROUNDS_UNTIL=2027-01-31
CLOUD_MAX_SANDBOXES=10
# Whom people can write to. Everybody can read it, in the terms, the privacy policy and the message about the daily limit
CONTACT_EMAIL=
`;

/** Make the file when it is not there. Returns whether it did. */
export function makeOnlineFile(file = ONLINE_FILE): boolean {
  if (fs.existsSync(file)) return false;
  fs.writeFileSync(file, template(randomBytes(32).toString("base64url")), { mode: 0o600, flag: "wx" });
  return true;
}

export function readOnlineFile(file = ONLINE_FILE): Env {
  const env: Env = {};
  loadDotEnv(file, env);
  return env;
}

/** The settings to send, and the names that are left out. Throws when one is missing or cannot be right, with its name and never its value. */
export function checkOnline(env: Env, own: Env): { send: Map<string, string>; left: string[] } {
  try {
    const filled = Object.entries(env).flatMap(([name, value]) => (value?.trim() ? [[name, value.trim()] as const] : []));
    const send = new Map(filled.filter(([name]) => USED.test(name)));
    if (!send.has("E2B_API_KEY")) throw new Error("E2B_API_KEY is missing in .env.");
    const { databaseUrl, publicService, publicUrl } = readHostedSettings(env);
    readLimits(env);
    maxCloudSandboxes(env);
    if (/(^|\.)example\.(com|org|net)$/.test(new URL(publicUrl).hostname)) throw new Error("PUBLIC_URL in .env is still the example of the guide. Put your own address there.");
    if (!publicService) throw new Error("PUBLIC_SERVICE in .env must be on.");
    if (new URL(databaseUrl).hostname.split(".")[0].endsWith("-pooler")) throw new Error('DATABASE_URL in .env is a pooled connection. Switch off "Connection pooling" at Neon and copy the address again.');
    // What is tried out on this computer must never reach the data of other people.
    for (const name of ["DATABASE_URL", "GITHUB_CLIENT_ID", "REHEARSE_SECRET"]) {
      if (send.get(name) === own[name]?.trim()) throw new Error(`${name} in .env is the one you develop with. The public service needs its own.`);
    }
    for (const [name, value] of send) if (/[\r\n\t]/.test(value)) throw new Error(`${name} in .env must be one line without tabs.`);
    return { send, left: filled.map(([name]) => name).filter((name) => !send.has(name)) };
  } catch (e) {
    throw new Error((e as Error).message.replace(/\.env\b(?!\.\w)/g, ".env.online"));
  }
}
