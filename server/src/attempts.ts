import { NO_ROUND, type Accounts } from "./accounts/gate.js";
import { randomBytes, randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { assistantFor, type AssistantOf, type AssistantService } from "./assistant/AIProvider.js";
import {
  assistantView, loggableSettings, parseAssistantRequest, resolveAssistantSettings, resolveTemplateSettings, type AssistantView,
} from "./assistant/attemptSettings.js";
import { clock, pastDeadline, secondsUntil, TIME_UP } from "./clock.js";
import { modeFits, shippedTemplates, type Template } from "./templates.js";
import {
  buildStartingRepo, challengeConflicts, loadBug, loadChallenge, packagesOf, taskText, type Challenge,
} from "./challenges.js";
import { draw, isValidDraw, NoDrawError } from "./pool.js";
import { HttpError } from "./errors.js";
import { getHealth } from "./health.js";
import { diffTrees } from "./protected.js";
import type { Sandbox, SandboxSpec, WorkspaceChange } from "./sandbox/Sandbox.js";
import { withFiles } from "./sandbox/sync.js";
import { explainKeys, finalRunMissing } from "./grading/outcome.js";
import { addStageFiles, loadStage, matchBaselineToStages, stageFiles, stageTask, type StagedSource } from "./stages.js";
import { contentHash, RoundGone, type AttemptRecord, type Score, type StageProgress, type Store } from "./store/Store.js";
import { packFolder } from "./startingFiles.js";
import { ensureFolders, ensureRoundSandbox, makeReadOnly, OUTDATED } from "./workingCopy.js";
import type { LimitSettings } from "./config.js";
import type { Standing } from "./limits.js";
import type { Pages } from "./pages.js";
import type { RequestLimit } from "./requests.js";
import { endSandboxTime, isSandboxTimeUp } from "./sandboxTime.js";
import type { Work } from "./work.js";
import { placeInWorkspace } from "./workspace.js";

export interface Deps {
  sandbox: Sandbox;
  store: Store;
  /** Resolved per request, so a key saved in settings takes effect without a restart. Hosted mode has one per account: use `assistantFor`. */
  assistant: AssistantService | AssistantOf;
  /** Overrides the configured test time limit (used by tests). */
  testTimeoutMs?: number;
  /** Overrides the assistant's per-call and per-turn time limits (used by tests). */
  assistantTimeouts?: { modelCallMs?: number; turnMs?: number };
  /** Called when an attempt is finished or ends, so its terminals can be closed first. */
  onAttemptEnd?: (attemptId: string) => Promise<void> | void;
  /** Hosted mode only: with it, every request needs a sign-in (see accounts/gate.ts). */
  accounts?: Accounts;
  /** Close an attempt's terminals and say why, while the attempt goes on. */
  closeTerminals?: (attemptId: string, message: string) => Promise<void>;
  /** Hosted mode only: how much people may use (limits.ts). */
  limits?: { settings: LimitSettings; standing(owner: string): Promise<Standing>; redeem(owner: string, code: unknown): Promise<Standing>; tidy(): Promise<void> };
  /** Hosted mode only: whom people can write to. */
  contactEmail?: string;
  /** Hosted mode only: requests per minute. */
  requests?: RequestLimit;
  /** Called when a person signed out, so the terminals of that sign-in can be closed. */
  onSignOut?: (session: string) => Promise<void> | void;
  /**
   * Overrides the random draw (used by tests): a fixed seed, or an explicit list of
   * bugs, which must be a valid draw from the challenge's pool.
   */
  bugDraw?: { seed?: number; bugIds?: string[] };
  /** Keep everything the terminals print, in files next to the round. Only where the disk is the player's own. */
  recordTerminals?: boolean;
  /** Hosted mode's pages. In local mode, and while developing, Vite serves them. */
  pages?: Pages;
  /** What is running, so that the server can stop in good order. Absent: it just ends. */
  work?: Work;
  /** Wait until everything that waits for the database is stored. */
  flush?: () => Promise<void>;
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
  /** The stack in one name ("Django"), or null. */
  stackName: string | null;
  status: "active" | "finishing" | "ended";
  sandbox: "running" | "missing";
  score: Score | null;
  bugCount: number;
  task: string;
  tickets: { id: string; text: string }[];
  /**
   * A staged round's stages; null for a bug-fix round. Only the unlocked ones are here, and
   * the last of them is the current one. Of the rest, only how many there are is known.
   */
  stages: { total: number; unlocked: { number: number; title: string; task: string; passed: boolean }[] } | null;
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
   * knows what to ask. Says nothing about where a bug was or how to fix it. Empty in a
   * staged round, which asks about the passed ones of `stages`, answered as S1, S2 and so on.
   */
  fixedTickets: string[] | null;
  /** Only while finishing: the final run has not been recorded yet. */
  finalRunPending: boolean;
  /** Only while finishing: the server finished the attempt because its time ran out. */
  timeRanOut: boolean;
  /**
   * While the round goes on: when its files had to be made again from the saved versions, because
   * the server's copy and the sandbox were both gone. Later changes made in the terminal are lost.
   */
  filesRestored: string | null;
  /** The round has used all of its sandbox time: no terminal and no test run, but it can be edited and finished. */
  sandboxTimeUp: boolean;
  /** The round has reached its storage limit: later versions of files are missing from the replay. */
  storageFull: boolean;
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
    deps: [packagesOf(c)],
  };
}

/** The longest an action waits for its log entry. The entry keeps its place, and the store goes on trying. */
const LOG_WAIT_MS = 2000;

/** Append to the session log. Logging must never fail the candidate's action, nor hold it up for long. */
export async function logEvent(store: Store, id: string, type: string, data: Record<string, unknown>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const stored = store.appendEvent(id, type, data).then(() => {}, (e) => {
      if (e instanceof RoundGone) return;
      console.error(`[session-log] could not record ${type} for attempt ${id}:`, e instanceof Error ? e.message : e);
    });
    await Promise.race([stored, new Promise<void>((r) => (timer = setTimeout(r, LOG_WAIT_MS)))]);
  } catch (e) {
    console.error(`[session-log] could not record ${type} for attempt ${id}:`, e instanceof Error ? e.message : e);
  } finally {
    clearTimeout(timer);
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
      if (st.isFile() && st.size <= 1024 * 1024) {
        const content = fs.readFileSync(file);
        // Not waited for: it is stored before the log entry that will name it, and files must not add up
        // their waiting. A version that could not be stored is shown as not kept.
        store.putSnapshot(id, content).catch((e) => {
          console.error(`[session-log] could not snapshot a file for attempt ${id}:`, e instanceof Error ? e.message : e);
        });
        out.push({ ...c, hash: contentHash(content) });
      } else out.push(c);
    } catch {
      out.push(c);
    }
  }
  return out;
}

// ======================================================================
// STAGES
// ======================================================================
//
// The record says how many stages are unlocked, and everything else follows it: the baseline,
// the workspace and the log. runner.ts unlocks in this order: baseline, record, workspace,
// log. If the server stops part way, settleStages completes or undoes it.

/** The challenge with the stages this attempt was started with. */
export const stagesOf = (rec: AttemptRecord, stages: StageProgress, c: Challenge): StagedSource =>
  ({ id: rec.challengeId, dir: c.dir, stages: stages.ids });

/**
 * Add an unlocked stage's files to the workspace and the sandbox. A file that cannot be added to
 * the workspace is reported and nothing more: scored runs use the baseline's copy. Throws when
 * the sandbox cannot be reached.
 */
export async function placeStage({ sandbox, store }: Pick<Deps, "sandbox" | "store">, id: string, source: StagedSource, n: number): Promise<void> {
  await withFiles(sandbox, id, async (files) => {
    const placed: WorkspaceChange[] = [];
    for (const f of stageFiles(source, n)) {
      try {
        placeInWorkspace(workspaceDir(store, id), f.path, f.content);
        placed.push({ path: f.path, content: f.content });
      } catch (e) {
        console.error(`[stages] could not add ${f.path} to the workspace of ${id}:`, e instanceof Error ? e.message : e);
      }
    }
    await files.push(placed);
  });
}

/** Log that stage `n` unlocked. Names its files, never their content, and nothing about later stages. */
export async function logUnlock(store: Store, id: string, source: StagedSource, n: number, run: number): Promise<void> {
  await logEvent(store, id, "stage-unlock", {
    stage: n, title: loadStage(source, n).title, run, files: stageFiles(source, n).map((f) => f.path),
  });
}

/** Attempts settled since this server started, by store. An unlock can only be cut short by the server stopping, or by an error. */
const settled = new WeakMap<Store, Map<string, Promise<void>>>();

/** Check the attempt's stages again on the next request: unlocking one failed part way. */
export function unsettle(store: Store, id: string): void {
  settled.get(store)?.delete(id);
}

function settleStages(deps: Pick<Deps, "sandbox" | "store">, rec: AttemptRecord, c: Challenge): Promise<void> {
  const { store } = deps;
  if (!rec.stages || rec.status !== "active") return Promise.resolve();
  let byId = settled.get(store);
  if (!byId) settled.set(store, (byId = new Map()));
  let work = byId.get(rec.id);
  if (!work) {
    work = settle(deps, rec.id, stagesOf(rec, rec.stages, c), rec.stages.unlocked);
    byId.set(rec.id, work);
    work.catch(() => unsettle(store, rec.id));
  }
  return work;
}

async function settle(deps: Pick<Deps, "sandbox" | "store">, id: string, source: StagedSource, unlocked: number): Promise<void> {
  const { store } = deps;
  try {
    matchBaselineToStages(source, unlocked, baselineDir(store, id));
  } catch (e) {
    console.error(`[stages] the baseline of ${id} could not be matched to its stages:`, e instanceof Error ? e.message : e);
    throw new HttpError(409, OUTDATED);
  }
  // The log entry is written last, so without it the candidate may not have the files yet.
  // Stage 1 is part of the starting repository and has no entry.
  if (unlocked < 2) return;
  const logged = (await store.readEvents(id)).some((e) => e.type === "stage-unlock" && e.data.stage === unlocked);
  if (logged) return;
  await placeStage(deps, id, source, unlocked);
  await logUnlock(store, id, source, unlocked, await store.lastRun(id));
}

export async function requireAttempt(deps: Pick<Deps, "sandbox" | "store">, id: string): Promise<{ rec: AttemptRecord; challenge: Challenge }> {
  const { store } = deps;
  let rec = await store.get(id);
  if (!rec) throw new HttpError(404, NO_ROUND);
  const challenge = loadChallenge(rec.challengeId);
  if (!challenge) throw new HttpError(500, "this attempt's challenge is no longer installed");
  if (await ensureFolders(deps, rec, challenge)) rec = (await store.get(id)) ?? rec;
  await settleStages(deps, rec, challenge);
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

/** The stages of a new staged round: the first is unlocked, none is passed. */
function firstStage(c: Challenge): StageProgress {
  return { ids: c.stages, tests: Object.fromEntries(c.stages.map((id, i) => [id, loadStage(c, i + 1).tests])), unlocked: 1, passed: [] };
}

export async function startAttempt(
  deps: Deps,
  challengeId: unknown,
  assistantRequest?: unknown,
  templateId?: unknown,
  /** The account that starts it, in hosted mode. */
  owner?: string,
): Promise<AttemptRecord> {
  const { sandbox, store, bugDraw } = deps;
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

  const assistant = await assistantFor(deps, owner);
  // Fix the assistant settings for the whole attempt: on (with budget, cap, tier and model
  // copied from the configuration now) or off (asked for off, or no provider usable). With a
  // template, its rules decide (a locked one with no usable provider is refused here).
  const settings = template ? resolveTemplateSettings(assistant, template, assistantRequest) : resolveAssistantSettings(assistant, wanted!);
  const createdMs = clock.now();

  const staged = challenge.mode === "staged";
  // A staged round has no bugs. Its seed only decides where a fallible assistant goes wrong.
  const { seed, bugIds } = staged ? { seed: bugDraw?.seed ?? randomInt(0, 2 ** 32), bugIds: [] } : drawBugs(challenge, bugDraw);
  const id = newId();
  const bugs = bugIds.map((b) => loadBug(challenge, b));
  const rec: AttemptRecord = {
    id,
    ...(owner ? { owner, playedAs: { title: challenge.title, stackName: challenge.stackName } } : {}),
    challengeId: challenge.id,
    seed,
    bugIds: bugs.map((b) => b.id),
    targetTests: [...new Set(bugs.flatMap((b) => b.tests))],
    bugTests: Object.fromEntries(bugs.map((b) => [b.id, b.tests])),
    ...(staged ? { stages: firstStage(challenge) } : {}),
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
  let begun = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    await buildStartingRepo(challenge, rec.bugIds, baselineDir(store, id));
    fs.cpSync(baselineDir(store, id), workspaceDir(store, id), { recursive: true, verbatimSymlinks: true });
    makeReadOnly(baselineDir(store, id));
    await store.create(rec, packFolder(baselineDir(store, id)));
    begun = true;
    await sandbox.start(specFor(store, rec, challenge));
    if (store.isShut(id)) throw new RoundGone(); // the account was deleted at this moment
  } catch (e) {
    if (begun) await sandbox.stop(id).catch(() => {});
    await store.remove(id).catch((x) => console.error(`[attempts] could not remove ${id}, which did not start:`, x instanceof Error ? x.message : x));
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
    ...(rec.stages ? { stageCount: rec.stages.ids.length } : {}),
    assistant: loggableSettings(settings),
    template: template ? { id: template.id, name: template.name, timeLimitMin: template.timeLimitMin } : null,
  });
  return rec;
}

function stagesView(rec: AttemptRecord, stages: StageProgress, c: Challenge): AttemptView["stages"] {
  const source = stagesOf(rec, stages, c);
  return {
    total: stages.ids.length,
    unlocked: stages.ids.slice(0, stages.unlocked).map((id, i) => ({
      number: i + 1, title: loadStage(source, i + 1).title, task: stageTask(source, i + 1), passed: stages.passed.includes(id),
    })),
  };
}

export async function viewAttempt(deps: Deps, rec: AttemptRecord, c: Challenge): Promise<AttemptView> {
  const { sandbox, store } = deps;
  let state: "running" | "missing" = "missing";
  const timeUp = isSandboxTimeUp(deps, rec);
  if (timeUp && rec.status === "active" && !rec.sandboxTimeUp) void endSandboxTime(deps, rec.id);
  if (!timeUp && rec.status === "active" && !pastDeadline(rec.deadline)) {
    // Recovery: an active attempt whose sandbox vanished gets a new one when possible.
    state = await sandbox.status(rec.id);
    if (state === "missing" && (await sandbox.available()).image === "current") {
      await ensureRoundSandbox({ sandbox, store }, specFor(store, rec, c)).catch(() => {});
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
    fixedTickets = rec.stages ? [] : explainKeys(rec, c, events);
  }
  return {
    id: rec.id,
    challengeId: c.id,
    title: c.title,
    stack: c.stack,
    stackName: c.stackName,
    status: rec.status,
    sandbox: state,
    score: rec.lastScore,
    bugCount: rec.bugIds.length,
    task: taskText(c),
    tickets: rec.bugIds.map((b, i) => ({ id: `T${i + 1}`, text: loadBug(c, b).ticket })),
    stages: rec.stages ? stagesView(rec, rec.stages, c) : null,
    timeLimitMin: rec.template ? rec.template.timeLimitMin : c.timeLimitMin,
    secondsLeft: rec.status === "active" && rec.deadline ? secondsUntil(rec.deadline) : null,
    template: rec.template ? { id: rec.template.id, name: rec.template.name } : null,
    outcome: rec.status === "ended" ? (rec.outcome ?? "finished") : null,
    fixedTickets,
    finalRunPending,
    timeRanOut,
    filesRestored: rec.status === "ended" ? null : (rec.filesRestored ?? null),
    sandboxTimeUp: rec.status === "active" && timeUp,
    storageFull: rec.storageFull !== undefined,
    assistant: assistantView(rec),
  };
}
