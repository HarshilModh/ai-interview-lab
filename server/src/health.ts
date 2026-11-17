import { depsVolume, listChallenges, lockHash } from "./challenges.js";
import type { Sandbox } from "./sandbox/Sandbox.js";

export interface Health {
  engine: boolean;
  image: "current" | "outdated" | "missing";
  /** Challenge ids whose dependencies are missing or out of date. */
  depsMissing: string[];
  ready: boolean;
  /** What the user should do, when not ready. */
  action: string | null;
}

export async function getHealth(sandbox: Sandbox): Promise<Health> {
  const a = await sandbox.available();
  if (!a.engine) {
    return {
      engine: false, image: "missing", depsMissing: [], ready: false,
      action: "Docker is not running. Start your Docker engine (Docker Desktop, OrbStack, ...).",
    };
  }
  const depsMissing: string[] = [];
  for (const c of listChallenges()) {
    if (!(await sandbox.depsReady(depsVolume(c.id), lockHash(c)))) depsMissing.push(c.id);
  }
  const ready = a.image === "current" && depsMissing.length === 0;
  return {
    engine: true, image: a.image, depsMissing, ready,
    action: ready
      ? null
      : a.image === "outdated"
        ? "The sandbox image is from an earlier version. Run `npm run setup` in the project folder."
        : "Setup is incomplete. Run `npm run setup` in the project folder.",
  };
}
