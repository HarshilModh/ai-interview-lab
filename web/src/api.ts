export interface Health {
  engine: boolean;
  image: boolean;
  depsMissing: string[];
  ready: boolean;
  /** What to do when not ready: a heading and the text under it. */
  title: string | null;
  action: string | null;
}
export type ChallengeInfo = {
  id: string;
  title: string;
  /** One line on what the service does. */
  summary: string;
  stack: string;
  /** The problem this is a version of. Versions of a problem differ only in their stack. */
  problem: string;
  /** The stack in one name ("Express"), or null. */
  stackName: string | null;
} & (
  | {
      mode: "bugfix";
      /** Bugs per attempt. */
      bugCount: number;
      /** Bugs in the pool each attempt's bugs are drawn from. */
      poolSize: number;
    }
  | { mode: "staged"; stageCount: number }
);
export interface Score {
  passed: number;
  total: number;
  regressions: string[];
}
export interface UnlockedStage {
  number: number;
  title: string;
  task: string;
  /** In the last scored run: a later run can break an earlier stage. */
  passed: boolean;
}
export interface Attempt {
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
  /** A staged round's stages (null in a bug-fix round): how many there are, and the unlocked ones. The last is the current one. */
  stages: { total: number; unlocked: UnlockedStage[] } | null;
  /** The round's time limit (null: none). Without a template, the challenge's limit, used only for scoring. */
  timeLimitMin: number | null;
  /** Seconds until the deadline while a timed round is active; otherwise null. */
  secondsLeft: number | null;
  /** The round template the attempt was started with, or null. */
  template: { id: string; name: string } | null;
  outcome: "finished" | "abandoned" | null;
  /** While finishing: the tickets whose bugs are fixed, to be explained. */
  fixedTickets: string[] | null;
  /** While finishing: the final run has not been recorded yet. */
  finalRunPending: boolean;
  /** Only while finishing: the server finished the attempt because its time ran out. */
  timeRanOut?: boolean;
  /** When the files had to be restored from the saved versions, without the sandbox (ISO 8601). */
  filesRestored?: string | null;
  /** Hosted mode: the round has used all of its sandbox time. No terminal and no test run, but it can be edited and finished. */
  sandboxTimeUp?: boolean;
  /** Hosted mode: the round has reached its storage limit, so later versions of files are missing from the replay. */
  storageFull?: boolean;
  running?: boolean;
  /** The assistant in this attempt: off (with why, if it was asked for), or its settings and what is left. */
  assistant: AssistantView;
}

/** Hosted mode: how many rounds are left today, and why none can be started now (limits.ts, Standing). */
export interface Limits {
  roundsPerDay: number;
  /** Null: there is no limit for this person. */
  roundsLeft: number | null;
  refusal: { limit: "ended" | "open" | "rounds" | "hours"; message: string; /** From when on it is possible again (ISO 8601). */ again: string | null } | null;
  /** Until when rounds can be started (ISO 8601), once that is near. */
  until: string | null;
  /** Whether a promo code would give this person more rounds a day. */
  promo: boolean;
  /** The email address of whoever runs the service, when there is one. */
  contact: string | null;
}

// ---------------- THE ASSISTANT ----------------
// These mirror the server's own types (server/src/assistant/*). No key ever appears in any of them.

export type AssistantContext = "full-repo" | "current-file";
export type Tier = "strong" | "weak";

/** What the candidate chooses for the assistant before starting (attemptSettings.ts, AssistantRequest). */
export interface AssistantStart {
  enabled: boolean;
  context: AssistantContext;
  /** The provider id ("gemini" or "claude"); the server's default when not given. */
  provider?: string;
  tier: Tier;
  /** null: no message limit. */
  messageBudget: number | null;
}

/** The assistant as the attempt view shows it (attemptSettings.ts, assistantView). */
export type AssistantView =
  | { enabled: false; offReason: string | null }
  | {
      enabled: true;
      context: AssistantContext;
      /** The tier chosen at the start; each prompt may use another (TurnRequest.tier). */
      tier: Tier;
      provider: string;
      modelId: string;
      /** Each tier's model for this attempt; a tier missing here can't be picked. */
      models: Partial<Record<Tier, string>>;
      /** The model's context window in tokens, null when unknown. */
      contextWindow: number | null;
      /** Every provider a prompt can name, with its models and context window (one entry when only one can be used). */
      providers: Record<string, { models: Partial<Record<Tier, string>>; contextWindow: number | null }>;
      /** null: no message limit. */
      messageBudget: number | null;
      messagesLeft: number | null;
      tokenCap: number;
      tokensUsed: number;
      capReached: boolean;
      turnInProgress: boolean;
      /** guide: hints only. proposes: may show a proposed change (the untrusted round). */
      style: "guide" | "proposes";
      /** The round fixes the model tier: there is no tier menu. */
      tierLocked: boolean;
      /** The assistant may give a plausible but wrong answer in this round. Never how often. */
      mayBeWrong: boolean;
    };

/** A round template as the setup screen shows it (templates.ts, PublicTemplate). */
export interface TemplateInfo {
  id: string;
  name: string;
  summary: string;
  mode: "bugfix" | "staged" | "any";
  /** null: no time limit. */
  timeLimitMin: number | null;
  assistant: {
    enabled: boolean;
    /** true: the candidate cannot change these values (only the provider). */
    locked: boolean;
    context: AssistantContext | null;
    /** null: no limit. "default": the server's configured budget. */
    messageBudget: number | null | "default";
    tier: Tier | null;
    style: "guide" | "proposes";
  };
  mayBeWrong: boolean;
  /** The sentence that says whether the assistant may be wrong in this round. */
  mayBeWrongText: string;
  available: boolean;
  unavailableReason: string | null;
}

/** One provider on the settings screen (keySettings.ts, ProviderView). Says where its key comes from, never the key. */
export interface ProviderSettings {
  /** "gemini" or "claude". */
  id: string;
  /** For people: "Google Gemini", "Anthropic Claude". */
  name: string;
  usable: boolean;
  reason: string | null;
  keySet: boolean;
  keySource: "environment" | "settings-file" | "account" | null;
  canChangeKey: boolean;
  models: Record<Tier, string>;
  contextWindow: number;
}

/** The settings screen (keySettings.ts, settingsView): every provider, the default one, and the defaults. */
export interface AssistantSettings {
  providers: ProviderSettings[];
  /** Where a saved key is kept: a file on this computer, or encrypted with the account (hosted mode). */
  keysKept: "file" | "account";
  /** What a new attempt gets without a choice; null when no provider is usable. */
  defaultProvider: string | null;
  defaults: { messageBudget: number; maxMessageBudget: number; tokenCap: number; tier: Tier };
}

export interface CodeBlock {
  index: number;
  lang: string | null;
  text: string;
}
export interface ToolActivity {
  tool: string;
  target: string;
  ok: boolean;
}

/** One prompt and its reply, rebuilt by the server from the session log (conversation.ts). */
export interface ConversationTurn {
  promptSeq: number;
  ts: string;
  text: string;
  context: string;
  openFile: string | null;
  selection: boolean;
  testOutput: boolean;
  /** Messages sent while the reply streamed. A delivered one sits after `atChar` characters of the reply. */
  steers: { id: string; text: string; delivered: boolean; atChar: number | null; reason: string | null }[];
  reply: {
    replySeq: number;
    text: string;
    blocks: CodeBlock[];
    toolCalls: ToolActivity[];
    endReason: string;
    note: string | null;
    charged: boolean;
    modelId: string;
    /** The tier picked for that prompt; null on replies from before tiers could be switched. */
    tier: Tier | null;
    /** The provider that answered; null on replies from before it was recorded. */
    provider: string | null;
    /** Input tokens of the reply's last model call: how full the context window was. */
    contextTokens: number | null;
  } | null;
}

/** What one turn sends: the prompt, the open file (and selection) and whether to attach test output. */
export interface TurnRequest {
  text: string;
  file?: { path: string; content?: string; selection?: string };
  attachTestOutput?: boolean;
  /** The model tier for this prompt; the attempt's starting tier when absent. */
  tier?: Tier;
  /** The provider for this prompt; the attempt's starting provider when absent. */
  provider?: string;
}

/** The events of a streaming turn, in the order the server sends them (turn.ts, TurnEvent). */
export type TurnEvent =
  | { type: "start"; promptSeq: number }
  | { type: "text"; delta: string }
  | { type: "tool"; id: string; kind: string; target: string; ok: boolean }
  | { type: "steer"; id: string; delivered: true; step: number }
  | { type: "steer"; id: string; delivered: false; reason: string }
  | {
      type: "done";
      replySeq: number | null;
      endReason: string;
      note: string | null;
      usage: { inputTokens: number; outputTokens: number };
      charged: boolean;
      messagesLeft: number | null;
      tokensUsed: number;
      contextTokens: number | null;
    }
  | { type: "error"; replySeq: number | null; message: string; kind: string; charged: false; messagesLeft: number | null };

/** The longest paste the server compares with replies (ASSISTANT_LIMITS.pasteMatchChars). */
export const PASTE_MATCH_CHARS = 50_000;
/** The longest prompt the server accepts (ASSISTANT_LIMITS.promptChars). */
export const PROMPT_CHARS = 4_000;
export interface ReportArea {
  key: string;
  label: string;
  score: 1 | 2 | 3 | 4 | null;
  rule: string;
  evidence: string;
  reason?: string;
}
export interface ReportTicket {
  id: string;
  ticket: string;
  status: "fixed" | "missed" | "unknown";
  file: string;
  category: string;
  fix: string;
  explanation: string | null;
}
/** One stage of a staged round. A stage that was not reached is a number and nothing more. */
export type ReportStage =
  | { number: number; status: "not reached" }
  | {
      number: number;
      status: "passed" | "not passed" | "unknown";
      title: string;
      task: string;
      /** How the stage was meant to be solved. */
      approach: string;
      explanation: string | null;
    };
export interface Report {
  rulesVersion: number;
  generatedAt: string;
  attemptId: string;
  /** `stack` is absent on reports saved before problems had several stacks. */
  challenge: { id: string; title: string; stack?: string };
  outcome: "finished" | "abandoned";
  finalScore: Score | null;
  finalRun: { status: "scored" | "errored" | "timeout"; note: string | null } | null;
  band: "on track" | "borderline" | "needs work";
  bandRule: string;
  areas: ReportArea[];
  tickets: ReportTicket[];
  /** Staged rounds only, where `tickets` is empty. */
  stages?: ReportStage[];
  suggestions: { area: string; text: string }[];
  explanations: { status: "submitted" | "skipped" | "none"; answered: number };
  /** Absent on reports written before the assistant existed: treat as no assistant. */
  assistant?: ReportAssistant;
  /** The round template (null: none). Absent on reports saved before templates. */
  /** mayBeWrong: said after the end, whether this round's assistant could plant a wrong answer. */
  template?: { id: string; name: string; timeLimitMin: number | null; mayBeWrong?: boolean } | null;
  /** The server finished the round because its time ran out. */
  timeRanOut?: boolean;
  /** Planted flaws, for rounds whose assistant could be wrong. Absent otherwise. */
  plantedFlaws?: ReportFlaws;
  notes: string[];
  /** The events behind the feedback (server/src/replay/links.ts): worked out when the report is read. */
  links?: ReportLinks;
}

/** Event numbers to open the replay at. An area or ticket with nothing to show has none. */
export interface ReportLinks {
  areas: Record<string, number[] | undefined>;
  /** In the order of the report's suggestions. */
  suggestions: number[][];
  /** Ticket id -> the run that first fixed it, or null. */
  tickets: Record<string, number | null>;
  /** Staged rounds: "S1", "S2"... -> the run that first passed the stage, or null. */
  stages?: Record<string, number | null>;
}

// ---------------- THE NARRATIVE ----------------
// These mirror server/src/narrative/write.ts and service.ts.

export interface Citation {
  seq: number;
  /** False when the log has no such event. */
  found: boolean;
}
export interface NarrativeParagraph {
  /** Cites events as [#17]. */
  text: string;
  citations: Citation[];
}
export interface Narrative {
  provider: string;
  modelId: string;
  generatedAt: string;
  usage: { inputTokens: number; outputTokens: number };
  overview: NarrativeParagraph;
  areas: (NarrativeParagraph & { key: string })[];
  /** Absent on narratives written before explanations were judged. */
  explanations?: Judgement[];
}
/** The model's judgement of one explanation. `id` is the ticket's, or S2 for stage 2. */
export interface Judgement {
  id: string;
  verdict: "right" | "partly" | "wrong";
  text: string;
}
export type NarrativeWriter = { available: true; provider: string; modelId: string } | { available: false; reason: string };
export interface NarrativeState {
  narrative: Narrative | null;
  writer: NarrativeWriter;
}

// ---------------- THE REPLAY ----------------
// These mirror server/src/replay/timeline.ts and read.ts. The replay exists only for an ended attempt.

interface StepBase {
  /** The event's sequence number: what a report link and the URL name. */
  seq: number;
  /** Minutes from the start. */
  minute: number;
  label: string;
}
export type ReplayStep = StepBase &
  (
    | { kind: "save"; data: { path: string; bytes: number | null } }
    | { kind: "open"; data: { path: string } }
    | { kind: "paste"; data: { path: string; chars: number; lines: number; fromReply: number | null } }
    | { kind: "run"; data: ReplayRun }
    | { kind: "stage"; data: { stage: number | null; title: string; run: number | null; files: string[] } }
    | { kind: "prompt"; data: { text: string; openFile: string | null } }
    | { kind: "steer"; data: { promptSeq: number | null; text: string; delivered: boolean; atChar: number | null } }
    | { kind: "reply"; data: { promptSeq: number | null; text: string; endReason: string | null; note: string | null; error: string | null } }
    | { kind: "flaw"; data: { kind: string; file: string | null; summary: string } }
    | { kind: "terminal"; data: { command: string; exitStatus: number | null } }
    | { kind: "explain"; data: { skipped: boolean; answers: Record<string, string> } }
    | { kind: "start" | "finish" | "abandon" | "report" | "end" | "migrated" | "other"; data: unknown }
  );

export interface ReplayRun {
  run: number | null;
  status: "scored" | "errored" | "timeout" | "unknown";
  final: boolean;
  passed: number | null;
  total: number | null;
  regressions: string[];
  tests: { name: string; status: string }[];
  fileErrors: string[];
  protectedChanges: string[];
}

export interface Timeline {
  startedAt: string;
  /** The log starts partway through: the attempt was upgraded from an older layout. */
  migrated: boolean;
  /** A staged round: a run's passed and total count stages. */
  staged: boolean;
  steps: ReplayStep[];
}

export interface ReplayFile {
  path: string;
  change: "added" | "modified" | "deleted";
  /** False when the content was not kept (too large). */
  kept: boolean;
  /** The step the file got this content. */
  since: number;
}

export interface ReplayFileContent {
  at: number;
  path: string;
  change: ReplayFile["change"] | "unchanged";
  kept: boolean;
  content: string | null;
  since: number | null;
}

/** The planted-flaw section of a report (grading/flaws.ts). */
export interface ReportFlaws {
  /** Prompts that were drawn to carry a flaw. */
  drawnTurns: number;
  /** Drawn prompts whose reply carried no readable flaw description. */
  drawnWithoutFlaw: number;
  planted: number;
  untrackable: number;
  flaws: {
    minute: number;
    kind: string;
    file: string;
    summary: string;
    flawed: string;
    correct: string;
    outcome: "not-applied" | "caught" | "shipped" | "untrackable";
    via: "paste" | "edit" | null;
    testedAfter: boolean;
    reason: string | null;
  }[];
  disclaimer: string;
}
export type ReportAssistant =
  | { enabled: false }
  | {
      enabled: true;
      provider: string;
      modelId: string;
      tier: string;
      context: AssistantContext;
      messageBudget: number | null;
      messagesUsed: number;
      tokens: { input: number; output: number; total: number };
      /** Absent on reports from before model switching. */
      modelsUsed?: { modelId: string; replies: number }[];
    };
/** Who is signed in. Local mode has no accounts. */
export interface Person {
  name: string;
  email: string;
}
export type Me = { mode: "local" } | { mode: "hosted"; user: Person | null };

/** One entry of "My rounds" (the server's rounds.ts). */
export interface RoundEntry {
  id: string;
  title: string;
  stackName: string | null;
  template: string | null;
  startedAt: string;
  state: "open" | "explaining" | "finished" | "abandoned";
  /** Finished rounds only; null also when nothing was scored. */
  score: { passed: number; total: number; unit: "bugs" | "stages" } | null;
  /** False when the challenge is no longer installed. */
  opens: boolean;
}

export const EXPLANATION_LIMIT = 600;
export interface TreeNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: TreeNode[];
}
export interface TestResult {
  name: string;
  status: "passed" | "failed";
  message?: string;
  file?: string;
}
export interface FileChange {
  path: string;
  change: "modified" | "deleted" | "added";
}
export interface RunResult {
  status: "scored" | "errored" | "timeout";
  /** Protected files (tests, test config) that differed; the originals were used for scoring. */
  protectedChanges: FileChange[];
  tests: TestResult[];
  fileErrors: { file: string; message: string }[];
  score: Score | null;
  /** Staged rounds: the stage this run unlocked. Its text comes with the attempt. */
  unlocked: { number: number; title: string } | null;
  message: string | null;
  durationMs: number;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Set when a save was refused because the file changed on disk. */
    public conflict = false,
    /** Set when a round was not started because of a limit (hosted mode). */
    public limited = false,
  ) {
    super(message);
  }
}

/**
 * Sent on `window` when the server refuses something because the round's time ran out,
 * so the page can move to the finishing view whatever the request was.
 */
export const TIME_UP_EVENT = "rehearse:time-up";
/** Sent on `window` when the server refuses something because nobody is signed in (hosted mode). */
export const SIGNED_OUT_EVENT = "rehearse:signed-out";
/** Sent on `window` when the person of an open round has signed in again: what failed meanwhile can be asked for again. */
export const SIGNED_IN_EVENT = "rehearse:signed-in";
/** Sent on `window` when the server refuses something because the round has used all of its sandbox time (hosted mode). */
export const SANDBOX_TIME_UP_EVENT = "rehearse:sandbox-time-up";
const noteRefusal = (status: number, json?: any) => {
  if (typeof window === "undefined") return;
  if (json?.timeUp === true) window.dispatchEvent(new Event(TIME_UP_EVENT));
  if (json?.sandboxTimeUp === true) window.dispatchEvent(new Event(SANDBOX_TIME_UP_EVENT));
  if (status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
};

// Shown when fetch itself fails: the server is not running or not reachable.
const SERVER_DOWN = import.meta.env.DEV
  ? "Cannot reach the server. Is `npm run dev` still running?"
  : "Cannot reach the server. It may be restarting; that takes about a minute.";

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, SERVER_DOWN);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON (for example a proxy error page) */
  }
  if (!res.ok) {
    noteRefusal(res.status, json);
    // Without a reason of the server, the answer is from something in front of it.
    throw new ApiError(res.status, json?.error ?? (res.status >= 502 ? SERVER_DOWN : `Cannot reach the server (${res.status}).`), json?.conflict === true, typeof json?.limit === "string");
  }
  // An answer that took long was begun before its result was known (slowJson in the server's app.ts).
  if (typeof json?.failed === "number") throw new ApiError(json.failed, json.error);
  return json as T;
}

const file = (id: string, path: string) => `/api/attempts/${id}/file?path=${encodeURIComponent(path)}`;

export const api = {
  me: () => request<Me>("GET", "/api/me"),
  /** Where to go to sign in at GitHub, and where GitHub sends the person afterwards. */
  signIn: (back: { callbackURL: string; errorCallbackURL: string }) =>
    request<{ url: string }>("POST", "/api/auth/sign-in/social", { provider: "github", ...back }),
  signOut: () => request<unknown>("POST", "/api/auth/sign-out", {}),
  /** The rounds of the account, newest first. `before`: the id of the last one shown. */
  rounds: (before?: string) =>
    request<{ rounds: RoundEntry[]; more: boolean }>("GET", `/api/attempts${before ? `?before=${encodeURIComponent(before)}` : ""}`),
  limits: () => request<Limits | null>("GET", "/api/limits"),
  /** More rounds a day. Answers with the limits that hold from now on. */
  usePromoCode: (code: string) => request<Limits>("POST", "/api/promo", { code }),
  health: () => request<Health>("GET", "/api/health"),
  challenges: () => request<{ challenges: ChallengeInfo[] }>("GET", "/api/challenges").then((r) => r.challenges),
  templates: () => request<{ templates: TemplateInfo[] }>("GET", "/api/templates").then((r) => r.templates),
  /** With a locked template, `assistant` may only name the provider. */
  startAttempt: (challengeId: string, templateId: string, assistant?: Partial<AssistantStart>) =>
    request<Attempt>("POST", "/api/attempts", { challengeId, templateId, assistant }),
  attempt: (id: string) => request<Attempt>("GET", `/api/attempts/${id}`),
  /** Abandon: ends the attempt at once, with no final run or explain step. */
  abandonAttempt: (id: string) => request<Attempt>("DELETE", `/api/attempts/${id}`),
  /** Hosted mode: remove an ended round for good. */
  deleteRound: (id: string) => request<unknown>("DELETE", `/api/attempts/${id}/record`),
  /** Hosted mode: remove the account of the person who is signed in, with all its rounds. */
  deleteAccount: () => request<unknown>("DELETE", "/api/account"),
  explain: (id: string, body: { answers: Record<string, string> } | { skip: true }) =>
    request<Attempt>("POST", `/api/attempts/${id}/explanations`, body),
  report: (id: string) => request<Report>("GET", `/api/attempts/${id}/report`),
  narrative: (id: string) => request<NarrativeState>("GET", `/api/attempts/${id}/narrative`),
  /** A paid call on the candidate's key: only ever made when they ask. */
  writeNarrative: (id: string) => request<NarrativeState>("POST", `/api/attempts/${id}/narrative`),
  replay: (id: string) => request<Timeline>("GET", `/api/attempts/${id}/replay`),
  replayFiles: (id: string, at: number) => request<{ at: number; files: ReplayFile[] }>("GET", `/api/attempts/${id}/replay/files?at=${at}`),
  replayFile: (id: string, at: number, path: string) =>
    request<ReplayFileContent>("GET", `/api/attempts/${id}/replay/file?at=${at}&path=${encodeURIComponent(path)}`),
  /** `auto`: the page looks by itself. In hosted mode that neither continues a paused sandbox nor counts as use. */
  tree: (id: string, auto = false) => request<{ tree: TreeNode[] }>("GET", `/api/attempts/${id}/tree${auto ? "?auto=1" : ""}`).then((r) => r.tree),
  readFile: (id: string, path: string, auto = false) =>
    request<{ content: string; version: string }>("GET", file(id, path) + (auto ? "&auto=1" : "")),
  /**
   * baseVersion: the version last read (null for a file believed not to exist).
   * The server refuses with a conflict if the file changed on disk, unless force is set.
   */
  writeFile: (id: string, path: string, content: string, baseVersion: string | null, force = false) =>
    request<{ ok: true; version: string; storageFull?: boolean }>("PUT", file(id, path), { content, baseVersion, force }),
  /** Report editor activity for the session log. Never throws: logging must not interrupt editing. */
  reportEvent(id: string, type: "file-open" | "paste", data: Record<string, unknown>): void {
    fetch(`/api/attempts/${id}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type, data }),
    }).then((res) => noteRefusal(res.status), () => {});
  },
  terminalUrl(id: string, cols: number, rows: number): string {
    const scheme = window.location.protocol === "https:" ? "wss" : "ws";
    return `${scheme}://${window.location.host}/api/attempts/${id}/terminal?cols=${cols}&rows=${rows}`;
  },

  /** Run tests; calls onOutput with chunks as they arrive and resolves with the final result. */
  runTests: (id: string, onOutput: (chunk: string) => void) => streamRun(`/api/attempts/${id}/test-runs`, onOutput),
  /** Finish: freezes the attempt and streams the final run like any other run. */
  finish: (id: string, onOutput: (chunk: string) => void) => streamRun(`/api/attempts/${id}/finish`, onOutput),

  /** The final run's result and output, when this page did not stream it. Null when there is none. */
  finalRun: (id: string) =>
    request<{ finalRun: { result: RunResult; output: string } | null }>("GET", `/api/attempts/${id}/final-run`).then((r) => r.finalRun),

  // ---------------- the assistant ----------------
  assistantSettings: () => request<AssistantSettings>("GET", "/api/assistant/settings"),
  /** Save one provider's key on the server. The response says a key is set; it never contains the key. */
  saveProviderKey: (provider: string, key: string) =>
    request<AssistantSettings>("PUT", `/api/assistant/settings/${provider}-key`, { key }),
  removeProviderKey: (provider: string) => request<AssistantSettings>("DELETE", `/api/assistant/settings/${provider}-key`),
  conversation: (id: string) =>
    request<{ turns: ConversationTurn[]; assistant: AssistantView }>("GET", `/api/attempts/${id}/assistant/conversation`),
  /**
   * Send one prompt. Refusals (no messages left, a turn already running...) throw an ApiError
   * before anything streams; after that every event goes to onEvent, ending with `done` or `error`.
   */
  turn: (id: string, body: TurnRequest, onEvent: (e: TurnEvent) => void) =>
    streamTurn(`/api/attempts/${id}/assistant/turns`, body, onEvent),
  /** Add a message to the running reply. Its outcome arrives later as a `steer` event on the turn. */
  steer: (id: string, text: string) =>
    request<{ id: string }>("POST", `/api/attempts/${id}/assistant/turns/current/steer`, { text }),
  /** End the running reply now; the turn's stream then ends with `done` and the reason "stopped". */
  stopTurn: (id: string) => request<{ stopping: true }>("POST", `/api/attempts/${id}/assistant/turns/current/stop`),
};

/**
 * Read a server-sent event stream: "event: name\ndata: {json}\n\n" blocks. Calls onBlock
 * with each block's name and parsed data. Shared by test runs and assistant turns.
 */
async function readSse(res: Response, onBlock: (event: string, data: any) => void): Promise<void> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event && data) onBlock(event, JSON.parse(data));
    }
  }
}

async function streamTurn(url: string, body: TurnRequest, onEvent: (e: TurnEvent) => void): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError(0, SERVER_DOWN);
  }
  // A refusal is plain JSON with an error message, sent before the stream opens.
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => null);
    noteRefusal(res.status, j);
    throw new ApiError(res.status, j?.error ?? `The assistant could not answer (${res.status}).`);
  }
  try {
    await readSse(res, (type, data) => onEvent({ type, ...data } as TurnEvent));
  } catch {
    // The connection dropped mid-reply (server stopped). Whatever was logged comes back with the conversation.
    throw new ApiError(0, SERVER_DOWN);
  }
}

async function streamRun(url: string, onOutput: (chunk: string) => void): Promise<RunResult> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST" });
  } catch {
    throw new ApiError(0, SERVER_DOWN);
  }
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => null);
    noteRefusal(res.status, j);
    throw new ApiError(res.status, j?.error ?? `The test run could not start (${res.status}).`);
  }
  let result: RunResult | null = null;
  let error: string | null = null;
  await readSse(res, (event, payload) => {
    if (event === "output") onOutput(payload.chunk);
    else if (event === "result") result = payload;
    else if (event === "error") error = payload.message;
  });
  if (error) throw new ApiError(500, error);
  if (!result) throw new ApiError(500, "The test run ended without a result.");
  return result;
}
