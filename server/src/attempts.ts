import { randomBytes, randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AssistantService } from "./assistant/AIProvider.js";
import {
  assistantView, loggableSettings, parseAssistantRequest, resolveAssistantSettings, resolveTemplateSettings, type AssistantView,
} from "./assistant/attemptSettings.js";
import { clock, pastDeadline, secondsUntil, TIME_UP } from "./clock.js";
import { modeFits, shippedTemplates, type Template } from "./templates.js";
import {
  buildStartingRepo, challengeConflicts, depsVolume, loadBug, loadChallenge, taskText, type Challenge,
} from "./challenges.js";
import { draw, isValidDraw, NoDrawError } from "./pool.js";
import { HttpError } from "./errors.js";
import { getHealth } from "./health.js";
import { diffTrees, listFiles } from "./protected.js";
import type { Sandbox, SandboxSpec } from "./sandbox/Sandbox.js";
import { finalRunMissing, fixedBugIds } from "./grading/outcome.js";
import type { AttemptRecord, Score, Store } from "./store/Store.js";

export interface Deps {
  sandbox: Sandbox;
  store: Store;
  /** Resolved per request, so a key saved in settings takes effect without a restart. */
  assistant: AssistantService;
  /** Overrides the configured test time limit (used by tests). */
  testTimeoutMs?: number;
  /** Overrides the assistant's per-call and per-turn time limits (used by tests). */
  assistantTimeouts?: { modelCallMs?: number; turnMs?: number };
  /** Called when an attempt is finished or ends, so its terminals can be closed first. */
  onAttemptEnd?: (attemptId: string) => Promise<void> | void;
  /**
   * Overrides the random draw (used by tests): a fixed seed, or an explicit list of
   * bugs, which must be a valid draw from the challenge's pool.
   */
  bugDraw?: { seed?: number; bugIds?: string[] };
  /** The round templates, checked when the server starts. The shipped folder when absent. */
  templates?: Template[];
}

/** The templates this server offers. */
export const templatesOf = (deps: Pick<Deps, "templates">): Template[] => deps.templates ?? shippedTemplates();

/** What the browser may know about an attempt. Built field by field: no answers. */
export interface AttemptView {
  id: string;
  challengeId: string;
  title: string;
  stack: string;
  status: "active" | "finishing" | "ended";
  sandbox: "running" | "missing";
  score: Score | null;
  bugCount: number;
  task: string;
  tickets: { id: string; text: string }[];
  /**
   * The round's time limit in minutes: the template's (null: no limit), or for an attempt
   * started without a template the challenge's, which only places the time marks.
   */
  timeLimitMin: number | null;
  /** Seconds until the deadline while the attempt is active and timed; otherwise null. */
  secondsLeft: number | null;
  /** The template the round was started with, or null. */
  template: { id: string; name: string } | null;
  /** Set once the attempt has ended. */
  outcome: "finished" | "abandoned" | null;
  /**
   * Only while finishing: the tickets whose bugs are fixed, so the explain step
   * knows what to ask. Says nothing about where a bug was or how to fix it.
   */
  fixedTickets: string[] | null;
  /** Only while finishing: the final run has not been recorded yet. */
  finalRunPending: boolean;
  /** Only while finishing: the server finished the attempt because its time ran out. */
  timeRanOut: boolean;
  /** On or off, messages left and tokens used. Never a credential. */
  assistant: AssistantView;
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
function newId(): string {
  return Array.from(randomBytes(12), (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export const workspaceDir = (store: Store, id: string) => path.join(store.attemptDir(id), "workspace");
/** The starting repository, kept untouched for the life of the attempt. Never mounted in the attempt's sandbox. */
export const baselineDir = (store: Store, id: string) => path.join(store.attemptDir(id), "baseline");
export const metaDir = (store: Store, id: string) => path.join(store.attemptDir(id), "meta");

export function specFor(store: Store, rec: AttemptRecord, c: Challenge): SandboxSpec {
  return {
    attemptId: rec.id,
    workspaceDir: workspaceDir(store, rec.id),
    deps: [{ volume: depsVolume(c.id), target: c.depsTarget }],
  };
}

/** Append to the session log. Logging must never fail the candidate's action. */
export async function logEvent(store: Store, id: string, type: string, data: Record<string, unknown>): Promise<void> {
  try {
    await store.appendEvent(id, type, data);
  } catch (e) {
    console.error(`[session-log] could not record ${type} for attempt ${id}:`, e instanceof Error ? e.message : e);
  }
}

/** Mark every file read-only. Folders stay writable so the tree can be deleted later. */
function makeReadOnly(root: string): void {
  for (const rel of listFiles(root)) {
    try {
      const f = path.join(root, rel);
      if (!fs.lstatSync(f).isSymbolicLink()) fs.chmodSync(f, 0o444);
    } catch {
      /* best effort: the baseline is protected by never being exposed */
    }
  }
}

/**
 * Files in the workspace that differ from the baseline, with a snapshot of each
 * current content. This is how edits made in the terminal reach the log.
 */
export async function changedManifest(store: Store, id: string): Promise<{ path: string; change: string; hash?: string }[]> {
  const out: { path: string; change: string; hash?: string }[] = [];
  for (const c of diffTrees(baselineDir(store, id), workspaceDir(store, id))) {
    if (c.change === "deleted") {
      out.push(c);
      continue;
    }
    try {
      const file = path.join(workspaceDir(store, id), c.path);
      const st = fs.lstatSync(file);
      if (st.isFile() && st.size <= 1024 * 1024) out.push({ ...c, hash: await store.putSnapshot(id, fs.readFileSync(file)) });
      else out.push(c);
    } catch {
      out.push(c);
    }
  }
  return out;
}

/**
 * Attempts created before baselines existed get one rebuilt from the challenge
 * and the recorded bugs, which is deterministic.
 */
const baselineBuilds = new Map<string, Promise<void>>();

function ensureBaseline(store: Store, rec: AttemptRecord, c: Challenge): Promise<void> {
  if (fs.existsSync(baselineDir(store, rec.id))) return Promise.resolve();
  // The browser asks for the attempt and its file tree at the same moment;
  // both must wait for one rebuild rather than start two.
  let build = baselineBuilds.get(rec.id);
  if (!build) {
    build = rebuildBaseline(store, rec, c).finally(() => baselineBuilds.delete(rec.id));
    baselineBuilds.set(rec.id, build);
  }
  return build;
}

async function rebuildBaseline(store: Store, rec: AttemptRecord, c: Challenge): Promise<void> {
  const dir = baselineDir(store, rec.id);
  if (fs.existsSync(dir)) return;
  const tmp = `${dir}.building`;
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    await buildStartingRepo(c, rec.bugIds, tmp);
  } catch {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw new HttpError(409, "This attempt was made with an earlier version of the challenge and can no longer be used. Start a new attempt.");
  }
  makeReadOnly(tmp);
  fs.renameSync(tmp, dir);
  await logEvent(store, rec.id, "migrated", { note: "attempt upgraded from the earlier layout; no events before this point" });
}

export async function requireAttempt(store: Store, id: string): Promise<{ rec: AttemptRecord; challenge: Challenge }> {
  const rec = await store.get(id);
  if (!rec) throw new HttpError(404, "attempt not found");
  const challenge = loadChallenge(rec.challengeId);
  if (!challenge) throw new HttpError(500, "this attempt's challenge is no longer installed");
  await ensureBaseline(store, rec, challenge);
  return { rec, challenge };
}

/**
 * Refuse a change to an attempt that is not active. A timed attempt past its deadline counts
 * as ended for changes even in the moment before the server has finished it.
 */
export function requireActive(rec: AttemptRecord): void {
  if (rec.status === "finishing") throw new HttpError(409, "this attempt has been finished and can no longer be changed");
  if (rec.status !== "active") throw new HttpError(409, "this attempt has ended");
  if (pastDeadline(rec.deadline)) throw new HttpError(409, TIME_UP, { timeUp: true });
}

/**
 * Choose an attempt's bugs: `bugCount` compatible bugs from the pool, drawn with a
 * fresh random seed. The same seed and pool always give the same bugs, in ticket order.
 */
export function drawBugs(c: Challenge, override?: Deps["bugDraw"]): { seed: number; bugIds: string[] } {
  const conflicts = challengeConflicts(c);
  const seed = override?.seed ?? randomInt(0, 2 ** 32);
  if (override?.bugIds) {
    const problem = isValidDraw(override.bugIds, c.bugs, conflicts);
    if (problem) throw new Error(`the requested bugs are not a valid draw: ${problem}`);
    return { seed, bugIds: [...override.bugIds] };
  }
  try {
    return { seed, bugIds: draw(c.bugs, conflicts, c.bugCount, seed) };
  } catch (e) {
    if (e instanceof NoDrawError) throw new HttpError(500, `challenge ${c.id} cannot be started: ${e.message}`);
    throw e;
  }
}

/** The template a start request names: undefined for none; 400 for a bad value, 404 for an unknown id. */
export function findTemplate(deps: Pick<Deps, "templates">, templateId: unknown): Template | undefined {
  if (templateId === undefined || templateId === null) return undefined;
  if (typeof templateId !== "string" || templateId === "") throw new HttpError(400, "templateId must be the id of a template");
  const t = templatesOf(deps).find((x) => x.id === templateId);
  if (!t) throw new HttpError(404, "template not found");
  return t;
}

export async function startAttempt(
  deps: Deps,
  challengeId: unknown,
  assistantRequest?: unknown,
  templateId?: unknown,
): Promise<AttemptRecord> {
  const { sandbox, store, assistant, bugDraw } = deps;
  const challenge = typeof challengeId === "string" ? loadChallenge(challengeId) : null;
  if (!challenge) throw new HttpError(404, "challenge not found");
  // Check the template and the browser's assistant choice before doing any work, so a bad
  // request creates nothing.
  const template = findTemplate(deps, templateId);
  if (template && !modeFits(template, challenge.mode)) {
    throw new HttpError(400, `the template "${template.name}" is for ${template.mode} challenges, and this challenge is ${challenge.mode}`);
  }
  const wanted = template ? undefined : parseAssistantRequest(assistantRequest);

  const health = await getHealth(sandbox);
  if (!health.ready) throw new HttpError(503, health.action ?? "the sandbox is not available");

  // Fix the assistant settings for the whole attempt: on (with budget, cap, tier and model
  // copied from the configuration now) or off (asked for off, or no provider usable). With a
  // template, its rules decide (a locked one with no usable provider is refused here).
  const settings = template ? resolveTemplateSettings(assistant, template, assistantRequest) : resolveAssistantSettings(assistant, wanted!);
  const createdMs = clock.now();

  const { seed, bugIds } = drawBugs(challenge, bugDraw);
  const id = newId();
  const bugs = bugIds.map((b) => loadBug(challenge, b));
  const rec: AttemptRecord = {
    id,
    challengeId: challenge.id,
    seed,
    bugIds: bugs.map((b) => b.id),
    targetTests: [...new Set(bugs.flatMap((b) => b.tests))],
    bugTests: Object.fromEntries(bugs.map((b) => [b.id, b.tests])),
    status: "active",
    createdAt: new Date(createdMs).toISOString(),
    endedAt: null,
    lastScore: null,
    assistant: settings,
    // Usage starts at zero, and only exists when there is an assistant to use.
    ...(settings.enabled ? { assistantUsage: { messagesUsed: 0, inputTokens: 0, outputTokens: 0 } } : {}),
    // The template's name and limit are copied now; only a template with a limit is timed.
    ...(template ? { template: { id: template.id, name: template.name, timeLimitMin: template.timeLimitMin } } : {}),
    ...(template?.timeLimitMin ? { deadline: new Date(createdMs + template.timeLimitMin * 60_000).toISOString() } : {}),
  };
  const dir = store.attemptDir(id);
  try {
    fs.mkdirSync(dir, { recursive: true });
    await buildStartingRepo(challenge, rec.bugIds, baselineDir(store, id));
    fs.cpSync(baselineDir(store, id), workspaceDir(store, id), { recursive: true, verbatimSymlinks: true });
    makeReadOnly(baselineDir(store, id));
    await store.create(rec);
    await sandbox.start(specFor(store, rec, challenge));
  } catch (e) {
    await sandbox.stop(id).catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  // The settings go in the log too, so the session log alone says how the round was set up.
  // The seed and the drawn bugs stay in the attempt record only: the session log holds
  // no answers, because it is shown in replays and given to the narrative writer.
  // The fallible rate and cap are left out: the log is shown in replays.
  await logEvent(store, id, "attempt-start", {
    challengeId: challenge.id,
    bugCount: rec.bugIds.length,
    assistant: loggableSettings(settings),
    template: template ? { id: template.id, name: template.name, timeLimitMin: template.timeLimitMin } : null,
  });
  return rec;
}

export async function viewAttempt({ sandbox, store }: Deps, rec: AttemptRecord, c: Challenge): Promise<AttemptView> {
  let state: "running" | "missing" = "missing";
  if (rec.status === "active" && !pastDeadline(rec.deadline)) {
    // Recovery: an active attempt whose sandbox vanished gets a new one when possible.
    state = await sandbox.status(rec.id);
    if (state === "missing" && (await sandbox.available()).image === "current") {
      await sandbox.ensure(specFor(store, rec, c)).catch(() => {});
      state = await sandbox.status(rec.id);
    }
  }
  let fixedTickets: string[] | null = null;
  let finalRunPending = false;
  let timeRanOut = false;
  if (rec.status === "finishing") {
    const events = await store.readEvents(rec.id);
    finalRunPending = finalRunMissing(events);
    timeRanOut = events.some((e) => e.type === "finish" && e.data.trigger === "time-up");
    const fixed = fixedBugIds(rec, c, events);
    fixedTickets = rec.bugIds.flatMap((b, i) => (fixed.includes(b) ? [`T${i + 1}`] : []));
  }
  return {
    id: rec.id,
    challengeId: c.id,
    title: c.title,
    stack: c.stack,
    status: rec.status,
    sandbox: state,
    score: rec.lastScore,
    bugCount: rec.bugIds.length,
    task: taskText(c),
    tickets: rec.bugIds.map((b, i) => ({ id: `T${i + 1}`, text: loadBug(c, b).ticket })),
    timeLimitMin: rec.template ? rec.template.timeLimitMin : c.timeLimitMin,
    secondsLeft: rec.status === "active" && rec.deadline ? secondsUntil(rec.deadline) : null,
    template: rec.template ? { id: rec.template.id, name: rec.template.name } : null,
    outcome: rec.status === "ended" ? (rec.outcome ?? "finished") : null,
    fixedTickets,
    finalRunPending,
    timeRanOut,
    assistant: assistantView(rec),
  };
}
