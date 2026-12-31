import { hkdfSync } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Repository root (server/src -> ../..). */
export const ROOT = path.resolve(here, "..", "..");

// A plain "name -> value" map of environment variables. Functions take one as a
// parameter (instead of reading process.env directly) so tests can supply a made-up one.
export type Env = Record<string, string | undefined>;

/**
 * Load a `.env` file into `env` without overriding variables that are already
 * set. A missing file is not an error.
 */
export function loadDotEnv(file: string, env: Env = process.env): void {
  if (!fs.existsSync(file)) return; // no .env file: nothing to load, not an error
  // parseEnv (built into Node) turns "NAME=value" lines into an object and skips comments.
  const parsed = parseEnv(fs.readFileSync(file, "utf8"));
  for (const [k, v] of Object.entries(parsed)) {
    // Only fill in names that aren't set yet, so something typed in the terminal
    // (GEMINI_API_KEY=... npm run dev) always beats the .env file.
    if (env[k] === undefined) env[k] = v;
  }
}

// Runs once when the server starts: pull the repo's .env file into process.env.
// Tests must not depend on the developer's own `.env`, except the live check.
// (vitest sets VITEST, so under tests the file is skipped unless the live check asks for it.)
if (!process.env.VITEST || process.env.ASSISTANT_LIVE_TEST === "1") {
  loadDotEnv(path.join(ROOT, ".env"));
}

export const config = {
  /** This computer only, in both modes: hosted mode has no limits per person yet (see PLAN.md). */
  host: "127.0.0.1",
  port: Number(process.env.API_PORT ?? 4310),
  /** What the sandbox images are made from. */
  sandboxDir: path.join(ROOT, "sandbox"),
  challengesDir: process.env.CHALLENGES_DIR ?? path.join(ROOT, "challenges"),
  /** Round templates (templates/*.json); overridable for tests and live checks. */
  templatesDir: process.env.TEMPLATES_DIR ?? path.join(ROOT, "templates"),
  /** Rounds of local mode. */
  attemptsDir: process.env.ATTEMPTS_DIR ?? path.join(ROOT, "attempts"),
  /** Working copies of hosted mode's rounds, which are kept in the database. Not a setting, so the two can never be the same folder by mistake. */
  hostedAttemptsDir: path.join(ROOT, "attempts-hosted"),
  image: process.env.SANDBOX_IMAGE ?? "interview-sandbox",
  /** Label on every container we create; orphan cleanup removes by this label only. */
  label: process.env.SANDBOX_LABEL ?? "ai-interview-lab=1",
  containerPrefix: process.env.SANDBOX_PREFIX ?? "attempt-",
  /** Bumped whenever sandbox/Dockerfile changes in a way the server relies on. Must match scripts/lib.mjs. */
  imageVersion: 4,
  maxTerminalsPerAttempt: 3,
  testTimeoutMs: Number(process.env.TEST_TIMEOUT_MS ?? 120_000),
};

// Which of the two configured models to use. "strong" is the capable default;
// "weak" is a cheaper, less capable model (a deliberate handicap for harder practice).
export type Tier = "strong" | "weak";

/**
 * Fixed limits on the assistant; not configurable, so every attempt is bounded the same way.
 * (The message budget and token cap, which can be changed in .env, are further down.)
 */
export const ASSISTANT_LIMITS = {
  // One "turn" is one candidate prompt and the reply. The model may use tools several
  // times within it; each trip to the model is a "step". This caps the steps per turn.
  maxToolSteps: 8,
  // How long one request to the model may take, and how long a whole turn may take.
  modelCallTimeoutMs: 60_000,
  turnTimeoutMs: 180_000,
  // read_file returns at most this many characters of a file.
  readChars: 40_000,
  // search returns at most this many matching lines, each cut to this many characters.
  searchMatches: 100,
  searchLineChars: 300,
  // Longest regular expression or glob pattern the model may send to search/list_files.
  searchPatternChars: 200,
  /** Files larger than this are skipped by search. */
  walkFileBytes: 1024 * 1024,
  /** Most files one search or listing looks at. */
  walkFiles: 20_000,
  /** A search runs in a worker and is stopped after this long, so no pattern can stall the server. */
  searchTimeoutMs: 5_000,
  // list_files returns at most this many paths.
  listPaths: 300,
  // Pasted text longer than this is not compared against earlier replies (logged as tooLargeToMatch).
  pasteMatchChars: 50_000,
  // The largest message budget a candidate may choose when starting an attempt
  // (they may also choose no limit at all).
  maxMessageBudget: 200,
  // Longest prompt the candidate may send.
  promptChars: 4_000,
  /** Test output attached to a prompt is cut to this many characters (from the end). */
  testOutputChars: 20_000,
  // The most tokens (roughly, word pieces) the model may write in one reply.
  maxOutputTokens: 8_000,
};

// The AI companies the assistant can use. ("fake", used only by tests, is added in AIProvider.ts.)
export type ProviderName = "gemini" | "claude";

// How much Claude thinks before answering. Lower is faster and uses fewer tokens.
export type ClaudeEffort = "low" | "medium" | "high";

// The settings of ONE provider. Each provider has its own block, so Gemini and Claude can
// both be configured at once and an attempt uses the block of the provider it started with.
export interface ProviderConfig {
  /** A key from the environment. A key saved from the settings screen is read separately. */
  envKey?: string;
  // The model name for each tier, e.g. { strong: "gemini-4-hydrogen", weak: "gemini-3.5-flash-lite" }.
  models: Record<Tier, string>;
  // The model's context window in tokens (how much one request can hold). Display only.
  contextWindow: number;
}

// The settings that CAN be changed, through .env. Built by readAssistantConfig() below.
export interface AssistantConfig {
  // One block per provider. Claude's also says how hard it should think (its "effort").
  providers: { gemini: ProviderConfig; claude: ProviderConfig & { effort: ClaudeEffort } };
  // The provider a new attempt uses when the candidate doesn't choose one (if it is usable).
  defaultProvider: ProviderName;
  // The rest are rules of the round, the same whichever provider answers.
  // The tier new attempts use.
  tier: Tier;
  // How many prompts one attempt may send, and the approximate token limit per attempt.
  messageBudget: number;
  tokenCap: number;
  // Where a key saved from the settings screen lives (outside the repository).
  credentialsFile: string;
}

// The configuration is read on every request, so a warning printed on every read would fill
// the console. Each distinct warning is printed once per server run instead.
const warned = new Set<string>();
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

/** Forget which warnings were printed. For tests only. */
export function resetConfigWarnings(): void {
  warned.clear();
}

// Reads a setting that must be a whole number of at least 1 (like 20 messages).
// A missing value silently uses the default; a bad one (-5, "abc") warns and uses the default,
// so a typo in .env can't turn a limit off or break the server.
function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    warnOnce(`[config] ${name}=${JSON.stringify(value)} is not a positive whole number; using ${fallback}`);
    return fallback;
  }
  return n;
}

/** Hosted mode: how many cloud sandboxes may run at once, those of scored runs included. */
export function maxCloudSandboxes(env: Env = process.env): number {
  const name = "CLOUD_MAX_SANDBOXES";
  const n = positiveInt(env[name], 4, name);
  // Two: one for a round and one for its scored runs. Ten is what the plan is made for.
  const allowed = Math.min(10, Math.max(2, n));
  if (allowed !== n) warnOnce(`[config] ${name}=${n} is not between 2 and 10; using ${allowed}`);
  return allowed;
}

// Trims spaces, and turns an empty string into undefined, so "GEMINI_API_KEY=" in
// .env means "not set" rather than "a key that is empty".
function nonEmpty(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v ? v : undefined;
}

/** What hosted mode needs for its database and for signing in. */
export interface HostedSettings {
  databaseUrl: string;
  github: { clientId: string; clientSecret: string };
  /** One random value; `secretFor` makes the secrets that are used from it. */
  secret: string;
  /** The one address of the app, without a slash at the end. */
  publicUrl: string;
}

/** How to make a value for REHEARSE_SECRET. The quotes work in every shell. */
export const MAKE_SECRET = `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`;

/** Hosted mode's settings. Throws when one is missing or cannot be right, with its name and never its value. */
export function readHostedSettings(env: Env = process.env): HostedSettings {
  const names = ["DATABASE_URL", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "REHEARSE_SECRET"] as const;
  const missing = names.filter((n) => !nonEmpty(env[n]));
  if (missing.length > 0) {
    throw new Error(`Hosted mode needs ${missing.join(", ")} in .env. See "Hosted mode" in .env.example for what ${missing.length === 1 ? "it is" : "they are"}.`);
  }
  const [databaseUrl, clientId, clientSecret, secret] = names.map((n) => nonEmpty(env[n])!);
  if (!/^postgres(ql)?:$/.test(urlOf(databaseUrl)?.protocol ?? "")) {
    throw new Error("DATABASE_URL in .env is not the address of a Postgres database (postgresql://...).");
  }
  if (secret.length < 32) {
    throw new Error(`REHEARSE_SECRET in .env is too short. Make one with: ${MAKE_SECRET}`);
  }
  const url = urlOf(nonEmpty(env.PUBLIC_URL) ?? "http://localhost:5173");
  // Without https anybody on the way could read the sign-in, except on this computer.
  const safe = url?.protocol === "https:" || (url?.protocol === "http:" && url.hostname === "localhost");
  if (!url || !safe || url.href !== `${url.origin}/`) {
    throw new Error("PUBLIC_URL in .env must be an address like https://example.com, or http://localhost with a port, and nothing after it.");
  }
  return { databaseUrl, github: { clientId, clientSecret }, secret, publicUrl: url.origin };
}

function urlOf(value: string): URL | null {
  return URL.canParse(value) ? new URL(value) : null;
}

/** A secret for one purpose, made from REHEARSE_SECRET. Whoever knows one of them learns nothing about the others. */
export function secretFor(purpose: "sessions" | "ai keys", secret: string): string {
  return Buffer.from(hkdfSync("sha256", secret, "", `rehearse ${purpose}`, 32)).toString("base64url");
}

// Reads a setting that must be one of a few words (like "low", "medium", "high").
// Missing: the default, silently. Anything else: the default, with a warning.
function oneOf<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T, name: string): T {
  const v = nonEmpty(value);
  if (v === undefined) return fallback;
  if ((allowed as readonly string[]).includes(v)) return v as T;
  warnOnce(`[config] ${name}=${JSON.stringify(value)} is not one of ${allowed.join(", ")}; using ${fallback}`);
  return fallback;
}

// The Gemini settings were renamed when Claude arrived (ASSISTANT_MODEL_STRONG became
// GEMINI_MODEL_STRONG, and so on). The old name is still read when the new one is not set,
// so an existing .env keeps working; using it prints a warning saying what to rename.
function renamed(env: Env, name: string, oldName: string): string | undefined {
  const current = nonEmpty(env[name]);
  if (current !== undefined) return current;
  const old = nonEmpty(env[oldName]);
  if (old !== undefined) warnOnce(`[config] ${oldName} is an old name; rename it to ${name} in .env`);
  return old;
}

/**
 * Assistant settings from the environment, with defaults. Read on every use, so changes need no restart.
 * Each line below is: take the .env value if there is one, otherwise use the default.
 */
export function readAssistantConfig(env: Env = process.env): AssistantConfig {
  // Where user settings live on Linux/macOS: $XDG_CONFIG_HOME if set, otherwise ~/.config.
  const configHome = nonEmpty(env.XDG_CONFIG_HOME) ?? path.join(os.homedir(), ".config");
  return {
    providers: {
      gemini: {
        envKey: nonEmpty(env.GEMINI_API_KEY),
        models: {
          strong: renamed(env, "GEMINI_MODEL_STRONG", "ASSISTANT_MODEL_STRONG") ?? "gemini-4-hydrogen",
          weak: renamed(env, "GEMINI_MODEL_WEAK", "ASSISTANT_MODEL_WEAK") ?? "gemini-3.5-flash-lite",
        },
        // Gemini's Flash models take about a million tokens per request.
        contextWindow: positiveInt(renamed(env, "GEMINI_CONTEXT_WINDOW", "ASSISTANT_CONTEXT_WINDOW"), 1_048_576, "GEMINI_CONTEXT_WINDOW"),
      },
      claude: {
        envKey: nonEmpty(env.ANTHROPIC_API_KEY),
        models: {
          strong: nonEmpty(env.CLAUDE_MODEL_STRONG) ?? "claude-sonnet-5-5",
          weak: nonEmpty(env.CLAUDE_MODEL_WEAK) ?? "claude-haiku-5-5",
        },
        // Claude Sonnet 5.5 and Haiku 5.5 take a million tokens per request.
        contextWindow: positiveInt(env.CLAUDE_CONTEXT_WINDOW, 1_000_000, "CLAUDE_CONTEXT_WINDOW"),
        // "low" by default: the assistant answers questions and gives hints, and Claude's
        // thinking counts against the reply's length limit and the attempt's token cap.
        effort: oneOf(env.CLAUDE_EFFORT, ["low", "medium", "high"] as const, "low", "CLAUDE_EFFORT"),
      },
    },
    defaultProvider: oneOf(env.ASSISTANT_PROVIDER, ["gemini", "claude"] as const, "gemini", "ASSISTANT_PROVIDER"),
    // Anything other than the exact word "weak" (including typos) falls back to "strong".
    tier: nonEmpty(env.ASSISTANT_TIER) === "weak" ? "weak" : "strong",
    messageBudget: positiveInt(env.ASSISTANT_MESSAGE_BUDGET, 20, "ASSISTANT_MESSAGE_BUDGET"),
    tokenCap: positiveInt(env.ASSISTANT_TOKEN_CAP, 500_000, "ASSISTANT_TOKEN_CAP"),
    credentialsFile: nonEmpty(env.REHEARSE_CREDENTIALS_FILE) ?? path.join(configHome, "rehearse", "credentials.json"),
  };
}
