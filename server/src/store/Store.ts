import { HttpError } from "../errors.js";
import { createHash } from "node:crypto";
import type { Tier } from "../config.js";

export interface Score {
  /** Bug-fix round: target tests (those broken by the attempt's bugs) that now pass. Staged round: stages passed. */
  passed: number;
  /** Bug-fix round: target tests. Staged round: all stages, locked ones too. */
  total: number;
  /** Failing tests that are not targets, or in a staged round not the current stage's. */
  regressions: string[];
}

/** The stages of a staged round. Copied from the challenge at the start, like the bugs' tests. */
export interface StageProgress {
  /** Every stage's id, in the order they are played. */
  ids: string[];
  /** Hidden from the candidate: the full names of each stage's tests. */
  tests: Record<string, string[]>;
  /** How many stages are unlocked: 1 at the start. The last unlocked stage is the current one. Never goes down. */
  unlocked: number;
  /** The unlocked stages whose tests all passed in the last scored run. */
  passed: string[];
}

export interface AttemptRecord {
  id: string;
  /** Hosted mode: the account the round belongs to. Local rounds have none. */
  owner?: string;
  challengeId: string;
  /** Hosted mode: the challenge's names when the round started, for the list of rounds. */
  playedAs?: { title: string; stackName: string | null };
  /**
   * Hidden from the candidate: the seed the bugs were drawn with. Absent on attempts
   * made before bug pools, which were given every bug.
   */
  seed?: number;
  /** Hidden from the candidate: the drawn bugs, in ticket order. */
  bugIds: string[];
  /** Hidden from the candidate: full names of the tests the bugs break. */
  targetTests: string[];
  /** active: working. finishing: frozen, waiting for explanations. ended: report exists. */
  status: "active" | "finishing" | "ended";
  createdAt: string;
  endedAt: string | null;
  lastScore: Score | null;
  /** Which bug each target test belongs to. Absent on attempts made before reports existed. */
  bugTests?: Record<string, string[]>;
  /** Only on a staged round, which has no bugs: `bugIds` and `targetTests` are empty. */
  stages?: StageProgress;
  /** How the attempt ended. Set when it ends. */
  outcome?: "finished" | "abandoned";
  /**
   * The assistant settings, fixed when the attempt started. Absent on attempts made
   * before the assistant existed, which are treated as "assistant off".
   */
  assistant?: AssistantSettings;
  /** Running totals for the limits and the status view. Only set when the assistant is on. */
  assistantUsage?: AssistantUsage;
  /**
   * The round template the attempt was started with, copied at the start so editing the
   * file never changes a running attempt. Absent: started without a template (or before
   * templates existed).
   */
  template?: { id: string; name: string; timeLimitMin: number | null };
  /**
   * When the round's time runs out (ISO 8601). Only set for an attempt started with a
   * template that has a time limit; the server finishes the attempt at this moment.
   */
  deadline?: string;
  /** Hosted mode: when the files were made again without the sandbox, so from saved versions only (ISO 8601). */
  filesRestored?: string;
  /** Hosted mode: its sandboxes may run for any time, because its owner has no limits (LIMIT_NOT_FOR). */
  noLimits?: true;
  /** Hosted mode: when the round had used all of its sandbox time, and its sandbox was removed (ISO 8601). */
  sandboxTimeUp?: string;
  /** Hosted mode: when the first version of a file was not stored, because the round has reached its limit (ISO 8601). */
  storageFull?: string;
  /** Hosted mode: what the attempt's cloud sandboxes used. Not shown to the candidate. */
  cloudUsage?: { round?: CloudUse; runs?: CloudUse };
}

/** How long cloud sandboxes ran, without the time they were paused. */
export interface CloudUse {
  seconds: number;
  /** Seconds times the size of the machine: what the service charges for. */
  vcpuSeconds: number;
  gibSeconds: number;
  /** Everything up to here is counted (ISO 8601). */
  until: string;
}

/** Count a stretch of running. What is counted already is left out, so it may be told again with a later end. */
export function addUse(use: CloudUse | undefined, ran: { from: number; to: number; vcpu: number; gib: number }): CloudUse {
  const from = Math.max(ran.from, use ? Date.parse(use.until) : 0);
  const seconds = Math.max(0, ran.to - from) / 1000;
  const sum = (before: number | undefined, more: number) => Math.round(((before ?? 0) + more) * 1000) / 1000;
  return {
    seconds: sum(use?.seconds, seconds),
    vcpuSeconds: sum(use?.vcpuSeconds, seconds * ran.vcpu),
    gibSeconds: sum(use?.gibSeconds, seconds * ran.gib),
    until: new Date(Math.max(from, ran.to)).toISOString(),
  };
}

/** guide: hints, never the fix. proposes: may show a proposed change as a short code block. */
export type AssistantStyle = "guide" | "proposes";

/**
 * "full-repo": the assistant can read the whole workspace through its three tools.
 * "current-file": no tools; each prompt carries only the file open in the editor.
 */
export type AssistantContext = "full-repo" | "current-file";

/**
 * Either ON, with everything copied from the configuration at the moment the attempt
 * started (so changing .env later never changes a running attempt), or OFF, with the
 * reason when the candidate asked for it but no provider could be used.
 */
export type AssistantSettings =
  | {
      enabled: true;
      context: AssistantContext;
      messageBudget: number | null; // prompts this attempt may send; null means no limit
      tokenCap: number; // approximate token limit for the whole attempt
      tier: Tier; // the tier chosen at the start: "strong" or "weak"
      provider: "gemini" | "claude" | "fake";
      modelId: string; // e.g. "gemini-4-hydrogen": the starting tier's model
      // Both tiers' models, recorded at the start so the candidate can switch tier during
      // the attempt without .env edits changing which model answers. Absent on attempts
      // started before switching existed: those can only use `modelId`.
      models?: Record<Tier, string>;
      // The size of the model's context window in tokens, for the "context used" meter.
      contextWindow?: number;
      // Every provider that was usable when the attempt started, with its two models and
      // its context window, so a prompt can name any of them. The fields above describe the
      // starting provider. Absent on attempts started before providers could be switched:
      // those can only use their starting provider.
      providers?: Partial<
        Record<"gemini" | "claude" | "fake", { models: Record<Tier, string>; contextWindow: number }>
      >;
      // From the round template. Absent on attempts started without one: guide, tier free.
      style?: AssistantStyle;
      /** The template locks the tier: a prompt naming another tier is refused. */
      tierLocked?: boolean;
      /**
       * Hidden from the candidate: how often a reply is asked to contain one planted flaw,
       * and the most flaws planted in this attempt. Only set when the rate is above 0.
       */
      fallible?: { rate: number; maxPlanted: number };
    }
  | { enabled: false; offReason?: string };

/** What the assistant has used so far in one attempt. */
export interface AssistantUsage {
  messagesUsed: number; // prompts that got reply text (failed turns are not counted)
  inputTokens: number; // tokens read by the model, summed over every step of every turn
  outputTokens: number; // tokens written by the model
}

/** One entry in an attempt's session log. */
export interface LabEvent {
  /** Unique and increasing within the attempt. */
  seq: number;
  /** Server time, ISO 8601. */
  ts: string;
  type: string;
  data: Record<string, unknown>;
}

/** What is kept of a test run. */
export interface StoredRun {
  /** The end of what the run printed. */
  output: string;
  /** The result as it was sent to the browser. Null when it was not kept. */
  result: unknown | null;
}

/** An id a round can have. Anything else is unknown to every store, and never part of a path. */
export const ID_RE = /^[a-z0-9]{6,40}$/;
/** What a version of a file is stored under. */
export const contentHash = (content: string | Buffer): string => createHash("sha256").update(content).digest("hex");
/** How many rounds `listFor` gives at a time. */
export const PAGE = 50;

/**
 * Attempt metadata and session log. Workspace file contents are handled by
 * workspace.ts; everything here is hidden from the candidate.
 *
 * test/storeContract.ts says what every store must do.
 */
/** Something wanted to store more of a round that is deleted. Nobody needs to hear of it. */
export class RoundGone extends HttpError {
  constructor() {
    super(404, "attempt not found");
  }
}

export interface Store {
  /** `start` is what `packFolder` makes of the starting files. Both are stored, or nothing. */
  create(record: AttemptRecord, start?: Buffer): Promise<void>;
  get(id: string): Promise<AttemptRecord | null>;
  /**
   * Replace the given fields; one that is undefined is removed. The id and the owner never change.
   * `start` replaces the starting files, in the same step: they grow when a stage unlocks.
   */
  update(id: string, patch: Partial<AttemptRecord>, start?: Buffer): Promise<AttemptRecord>;
  /** The starting files, or null where the folders on this disk are the only copy. */
  getStart(id: string): Promise<Buffer | null>;
  /** Remove an attempt that could not be started, with all that belongs to it. It then does not count for the day. */
  remove(id: string): Promise<void>;
  /**
   * A round is about to be deleted: from now on nothing more is stored of it, and whatever tries
   * gets RoundGone. Call the result when it goes on after all.
   */
  shut(id: string): () => void;
  isShut(id: string): boolean;
  /** Delete a round for good, with all that is stored of it. It goes on counting for its day. */
  erase(id: string): Promise<void>;
  /** Add to the attempt's `cloudUsage`. For an attempt that does not exist, nothing is stored of it. */
  addCloudUse(id: string, kind: "round" | "runs", ran: Parameters<typeof addUse>[1]): Promise<void>;
  /** The attempts of everyone that have not ended. For the start of the server. */
  unfinished(): Promise<AttemptRecord[]>;
  /** One account's attempts, newest first, at most PAGE. `before`: the id of the last one shown. */
  listFor(owner: string, before?: string): Promise<AttemptRecord[]>;
  /** Host folder holding this attempt's workspace/, baseline/ and meta/. */
  attemptDir(id: string): string;

  /** Entries are stored in the order of the calls, each with the time of its call. See `BULK` in PgStore.ts for what a limit leaves out. */
  appendEvent(id: string, type: string, data: Record<string, unknown>): Promise<LabEvent>;
  /** The whole log. Waits for entries that are still being stored. */
  readEvents(id: string): Promise<LabEvent[]>;
  /** Store content under its `contentHash`, which is returned. Identical content is stored once. Hosted mode stores none once a round has reached its limit. */
  putSnapshot(id: string, content: string | Buffer): Promise<string>;
  getSnapshot(id: string, hash: string): Promise<Buffer | null>;

  /** The number of the latest test run, or 0. */
  lastRun(id: string): Promise<number>;
  putRun(id: string, run: number, stored: StoredRun): Promise<void>;
  getRun(id: string, run: number): Promise<StoredRun | null>;

  /** Save the report of an ended attempt: machine-readable and readable forms. */
  putReport(id: string, report: unknown, markdown: string): Promise<void>;
  getReport(id: string): Promise<unknown | null>;
  /** Save the narrative of an ended attempt, replacing an earlier one. Never part of the report. */
  putNarrative(id: string, narrative: unknown, markdown: string): Promise<void>;
  getNarrative(id: string): Promise<unknown | null>;
}
