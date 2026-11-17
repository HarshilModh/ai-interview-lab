import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Repository root (server/src -> ../..). */
export const ROOT = path.resolve(here, "..", "..");

export const config = {
  host: "127.0.0.1",
  port: Number(process.env.API_PORT ?? 4310),
  challengesDir: process.env.CHALLENGES_DIR ?? path.join(ROOT, "challenges"),
  attemptsDir: process.env.ATTEMPTS_DIR ?? path.join(ROOT, "attempts"),
  image: process.env.SANDBOX_IMAGE ?? "interview-sandbox",
  /** Label on every container we create; orphan cleanup removes by this label only. */
  label: process.env.SANDBOX_LABEL ?? "ai-interview-lab=1",
  containerPrefix: process.env.SANDBOX_PREFIX ?? "attempt-",
  /** Bumped whenever sandbox/Dockerfile changes in a way the server relies on. Must match scripts/lib.mjs. */
  imageVersion: 2,
  maxTerminalsPerAttempt: 3,
  testTimeoutMs: Number(process.env.TEST_TIMEOUT_MS ?? 120_000),
};
