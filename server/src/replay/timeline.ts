import type { LabEvent } from "../store/Store.js";

/**
 * THE REPLAY TIMELINE. Turns an ended attempt's session log into steps the candidate can
 * scrub through: one step per logged event, in sequence order, each with the minute from
 * the start, a kind, a short label written for the candidate and the data the replay's
 * chat, test and terminal views need.
 *
 * Step data is built from an allow-list per event kind (design.md decision 4), never by
 * passing `data` through, so hidden settings (a fallible round's rate and cap), snapshot
 * hashes and anything a later change adds to the log stay out unless listed here. Events
 * of an unknown kind get a generic label and no data.
 *
 * A pure function of the log: the same events always give the same timeline.
 */

export type StepKind =
  | "start"
  | "save"
  | "open"
  | "paste"
  | "run"
  | "stage"
  | "prompt"
  | "steer"
  | "reply"
  | "flaw"
  | "terminal"
  | "finish"
  | "abandon"
  | "explain"
  | "report"
  | "end"
  | "migrated"
  | "other";

export interface StartData {
  template: { name: string; timeLimitMin: number | null } | null;
  assistant: { enabled: false } | {
    enabled: true;
    provider: string | null;
    model: string | null;
    context: string | null;
    style: string | null;
    messageBudget: number | null;
  };
}
export interface SaveData { path: string; bytes: number | null }
export interface OpenData { path: string }
export interface PasteData {
  path: string;
  chars: number;
  lines: number;
  /** The reply the pasted text came from, when it matched one. */
  fromReply: number | null;
  match: "exact" | "partial" | null;
  tooLargeToMatch: boolean;
}
export interface RunData {
  run: number | null;
  status: "scored" | "errored" | "timeout" | "unknown";
  /** True for a run after Finish: the system's final run, not the candidate's. */
  final: boolean;
  passed: number | null;
  total: number | null;
  regressions: string[];
  tests: { name: string; status: string }[];
  fileErrors: string[];
  protectedChanges: string[];
}
/** A stage of a staged round unlocked: `run` is the test run that did it, `files` the paths it added. */
export interface StageData { stage: number | null; title: string; run: number | null; files: string[] }
export interface PromptData {
  text: string;
  openFile: string | null;
  context: string | null;
  selection: boolean;
  testOutput: boolean;
}
/** `atChar`: how many characters of the reply came before a delivered steer. */
export interface SteerData { promptSeq: number | null; text: string; delivered: boolean; atChar: number | null }
export interface ReplyData {
  promptSeq: number | null;
  text: string;
  provider: string | null;
  model: string | null;
  tier: string | null;
  endReason: string | null;
  note: string | null;
  /** Our own message for a failed reply (already redacted when logged). */
  error: string | null;
}
export interface FlawData { promptSeq: number | null; kind: string; file: string | null; summary: string }
export interface TerminalData { command: string; exitStatus: number | null }
export interface FinishData { trigger: "candidate" | "time-up" }
export interface ExplainData { skipped: boolean; answers: Record<string, string> }
export interface ReportData { band: string | null }
export interface EndData { passed: number | null; total: number | null }

interface StepBase { seq: number; minute: number; label: string }
export type ReplayStep = StepBase & (
  | { kind: "start"; data: StartData }
  | { kind: "save"; data: SaveData }
  | { kind: "open"; data: OpenData }
  | { kind: "paste"; data: PasteData }
  | { kind: "run"; data: RunData }
  | { kind: "stage"; data: StageData }
  | { kind: "prompt"; data: PromptData }
  | { kind: "steer"; data: SteerData }
  | { kind: "reply"; data: ReplyData }
  | { kind: "flaw"; data: FlawData }
  | { kind: "terminal"; data: TerminalData }
  | { kind: "finish"; data: FinishData }
  | { kind: "abandon"; data: null }
  | { kind: "explain"; data: ExplainData }
  | { kind: "report"; data: ReportData }
  | { kind: "end"; data: EndData }
  | { kind: "migrated"; data: null }
  | { kind: "other"; data: null }
);

export interface Timeline {
  /** When minute 0 is: the attempt-start event, else the record's creation time. */
  startedAt: string;
  /**
   * True when the log was upgraded from the earliest layout: it starts with a `migrated`
   * event and has no history before it, so the replay starts partway through.
   */
  migrated: boolean;
  /** A staged round: a run's passed and total count stages, not bugs. */
  staged: boolean;
  steps: ReplayStep[];
}

// Cut lengths for labels only; the step data keeps the full text.
const LABEL_TEXT = 60;

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const bool = (v: unknown): boolean => v === true;
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** One line, cut to `n` characters with an ellipsis. */
export function cut(text: string, n = LABEL_TEXT): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > n ? `${line.slice(0, n - 1).trimEnd()}…` : line;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function scoreOf(v: unknown): { passed: number | null; total: number | null; regressions: string[] } {
  const s = obj(v);
  return { passed: num(s.passed), total: num(s.total), regressions: strings(s.regressions) };
}

function startData(d: Record<string, unknown>): StartData {
  const t = d.template ? obj(d.template) : null;
  const a = obj(d.assistant);
  return {
    template: t && str(t.name) ? { name: str(t.name)!, timeLimitMin: num(t.timeLimitMin) } : null,
    assistant: a.enabled === true
      ? {
          enabled: true,
          provider: str(a.provider),
          model: str(a.modelId),
          context: str(a.context),
          style: str(a.style),
          messageBudget: num(a.messageBudget),
        }
      : { enabled: false },
  };
}

function runData(d: Record<string, unknown>, final: boolean): RunData {
  const status = d.status === "scored" || d.status === "errored" || d.status === "timeout" ? d.status : "unknown";
  const score = scoreOf(d.score);
  const tests = Array.isArray(d.tests)
    ? d.tests.map(obj).filter((t) => str(t.name) !== null).map((t) => ({ name: str(t.name)!, status: str(t.status) ?? "unknown" }))
    : [];
  const protectedChanges = Array.isArray(d.protectedChanges)
    ? d.protectedChanges.map((c) => (typeof c === "string" ? c : str(obj(c).path))).filter((p): p is string => p !== null)
    : [];
  return {
    run: num(d.run),
    status,
    final,
    passed: status === "scored" ? score.passed : null,
    total: status === "scored" ? score.total : null,
    regressions: status === "scored" ? score.regressions : [],
    tests,
    fileErrors: strings(d.fileErrors),
    protectedChanges,
  };
}

function runLabel(r: RunData, staged: boolean): string {
  const name = r.final ? "Final test run" : "Test run";
  if (r.status === "errored") return `${name}: the tests could not run`;
  if (r.status === "timeout") return `${name}: stopped, too slow`;
  if (r.status !== "scored" || r.passed === null || r.total === null) return name;
  const regs = r.regressions.length ? `, ${plural(r.regressions.length, staged ? "test" : "other test")} failing${staged ? " that passed before" : ""}` : "";
  return `${name}: ${r.passed} of ${r.total} ${staged ? "stages " : ""}passing${regs}`;
}

/** Build the step for one event; the allow-list lives here. */
function stepFor(e: LabEvent, minute: number, afterFinish: boolean, staged: boolean): ReplayStep {
  const d = obj(e.data);
  const base = { seq: e.seq, minute };
  switch (e.type) {
    case "attempt-start": {
      const data = startData(d);
      return { ...base, kind: "start", data, label: data.template ? `Started the ${data.template.name} round` : "Started the attempt" };
    }
    case "file-save": {
      const path = str(d.path) ?? "a file";
      return { ...base, kind: "save", data: { path, bytes: num(d.bytes) }, label: `Saved ${path}` };
    }
    case "file-open": {
      const path = str(d.path) ?? "a file";
      return { ...base, kind: "open", data: { path }, label: `Opened ${path}` };
    }
    case "paste": {
      const m = d.match ? obj(d.match) : null;
      const data: PasteData = {
        path: str(d.path) ?? "a file",
        chars: num(d.chars) ?? 0,
        lines: num(d.lines) ?? 0,
        fromReply: m ? num(m.replySeq) : null,
        match: m && (m.kind === "exact" || m.kind === "partial") ? m.kind : null,
        tooLargeToMatch: bool(d.tooLargeToMatch),
      };
      const from = data.fromReply !== null ? " from an assistant reply" : "";
      return { ...base, kind: "paste", data, label: `Pasted ${plural(data.lines, "line")} into ${data.path}${from}` };
    }
    case "test-run": {
      const data = runData(d, afterFinish);
      return { ...base, kind: "run", data, label: runLabel(data, staged) };
    }
    case "stage-unlock": {
      const data: StageData = { stage: num(d.stage), title: str(d.title) ?? "", run: num(d.run), files: strings(d.files) };
      return { ...base, kind: "stage", data, label: `Unlocked stage${data.stage === null ? "" : ` ${data.stage}`}${data.title ? `: ${data.title}` : ""}` };
    }
    case "prompt": {
      const data: PromptData = {
        text: str(d.text) ?? "",
        openFile: str(d.openFile),
        context: str(d.context),
        selection: bool(d.selection),
        testOutput: bool(d.testOutput),
      };
      return { ...base, kind: "prompt", data, label: `Asked: ${cut(data.text)}` };
    }
    case "steer": {
      const data: SteerData = { promptSeq: num(d.promptSeq), text: str(d.text) ?? "", delivered: bool(d.delivered), atChar: num(d.atChar) };
      return { ...base, kind: "steer", data, label: `Steered: ${cut(data.text)}` };
    }
    case "reply": {
      const err = d.error ? str(obj(d.error).message) : null;
      const data: ReplyData = {
        promptSeq: num(d.promptSeq),
        text: str(d.text) ?? "",
        provider: str(d.provider),
        model: str(d.modelId),
        tier: str(d.tier),
        endReason: str(d.endReason),
        note: str(d.note),
        error: err,
      };
      const label = data.text.trim()
        ? `Assistant replied: ${cut(data.text)}`
        : err ? "The assistant's reply failed" : "The assistant replied with no text";
      return { ...base, kind: "reply", data, label };
    }
    case "planted-flaw": {
      const data: FlawData = {
        promptSeq: num(d.promptSeq),
        kind: str(d.kind) ?? "unknown",
        file: str(d.file),
        summary: str(d.summary) ?? "",
      };
      return { ...base, kind: "flaw", data, label: `Planted flaw (${data.kind})${data.file ? ` in ${data.file}` : ""}` };
    }
    case "terminal-cmd": {
      const data: TerminalData = { command: str(d.command) ?? "", exitStatus: num(d.exitStatus) };
      return { ...base, kind: "terminal", data, label: `Ran ${cut(data.command)}` };
    }
    case "finish": {
      const trigger = d.trigger === "time-up" ? "time-up" : "candidate";
      return { ...base, kind: "finish", data: { trigger }, label: trigger === "time-up" ? "Time ran out" : "Finished" };
    }
    case "abandon":
      return { ...base, kind: "abandon", data: null, label: "Ended the attempt without finishing" };
    case "explain-submit": {
      const answers: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj(d.answers))) if (typeof v === "string") answers[k] = v;
      const skipped = bool(d.skipped);
      const n = Object.values(answers).filter((a) => a.trim()).length;
      return { ...base, kind: "explain", data: { skipped, answers }, label: skipped ? "Skipped the explanations" : `Explained ${plural(n, staged ? "stage" : "fix")}` };
    }
    case "report":
      return { ...base, kind: "report", data: { band: str(d.band) }, label: "Report written" };
    case "attempt-end": {
      const s = scoreOf(d.finalScore);
      return { ...base, kind: "end", data: { passed: s.passed, total: s.total }, label: "Attempt ended" };
    }
    case "files-left":
      return { ...base, kind: "other", data: null, label: "The last files could not be taken from the sandbox" };
    case "sandbox-time-up":
      return { ...base, kind: "other", data: null, label: "The sandbox time was used up" };
    case "files-restored":
      return { ...base, kind: "other", data: null, label: "The files were restored from the last saved versions" };
    case "migrated":
      return { ...base, kind: "migrated", data: null, label: "The log starts here: this attempt was upgraded from an older layout" };
    default:
      return { ...base, kind: "other", data: null, label: "Other event" };
  }
}

/** Whether a log is of a staged round: its start says how many stages there are. */
const isStagedLog = (events: LabEvent[]) =>
  events.some((e) => (e.type === "attempt-start" && num(e.data.stageCount) !== null) || e.type === "stage-unlock");

/**
 * The timeline of an attempt. `createdAt` is the record's creation time, used as minute 0
 * when the log has no `attempt-start` event (an upgraded attempt).
 */
export function buildTimeline(events: LabEvent[], createdAt: string): Timeline {
  const evs = [...events].sort((a, b) => a.seq - b.seq);
  const startedAt = evs.find((e) => e.type === "attempt-start")?.ts ?? createdAt;
  const t0 = Date.parse(startedAt);
  const staged = isStagedLog(evs);
  let afterFinish = false;
  const steps = evs.map((e) => {
    const t = Date.parse(e.ts);
    const minute = Number.isFinite(t) && Number.isFinite(t0) ? round1(Math.max(0, (t - t0) / 60000)) : 0;
    const step = stepFor(e, minute, afterFinish, staged);
    if (e.type === "finish") afterFinish = true;
    return step;
  });
  return { startedAt, migrated: evs[0]?.type === "migrated", staged, steps };
}
