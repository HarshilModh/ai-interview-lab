import { depsVolume, listChallenges, lockHash } from "./challenges.js";
import type { Sandbox } from "./sandbox/Sandbox.js";

export interface Health {
  engine: boolean;
  image: "current" | "outdated" | "missing";
  /** Challenge ids whose dependencies are missing or out of date. */
  depsMissing: string[];
  ready: boolean;
  /** What the user should do, when not ready: a heading and the text under it. */
  title: string | null;
  action: string | null;
}

export async function getHealth(sandbox: Sandbox): Promise<Health> {
  const a = await sandbox.available();
  if (!a.engine) {
    return {
      engine: false, image: "missing", depsMissing: [], ready: false,
      title: a.todo?.title ?? null, action: a.todo?.message ?? null,
    };
  }
  const depsMissing: string[] = [];
  for (const c of listChallenges()) {
    if (!(await sandbox.depsReady(depsVolume(c.id), lockHash(c)))) depsMissing.push(c.id);
  }
  const ready = a.image === "current" && depsMissing.length === 0;
  const todo = ready ? null : (a.todo ?? sandbox.setupTodo);
  return { engine: true, image: a.image, depsMissing, ready, title: todo?.title ?? null, action: todo?.message ?? null };
}
