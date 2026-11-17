export interface Health {
  engine: boolean;
  image: boolean;
  depsMissing: string[];
  ready: boolean;
  action: string | null;
}
export interface ChallengeInfo {
  id: string;
  title: string;
  stack: string;
  mode: string;
  bugCount: number;
}
export interface Score {
  passed: number;
  total: number;
  regressions: string[];
}
export interface Attempt {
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
  timeLimitMin: number;
  outcome: "finished" | "abandoned" | null;
  /** While finishing: the tickets whose bugs are fixed, to be explained. */
  fixedTickets: string[] | null;
  /** While finishing: the final run has not been recorded yet. */
  finalRunPending: boolean;
  running?: boolean;
}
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
export interface Report {
  rulesVersion: number;
  generatedAt: string;
  attemptId: string;
  challenge: { id: string; title: string };
  outcome: "finished" | "abandoned";
  finalScore: Score | null;
  finalRun: { status: "scored" | "errored" | "timeout"; note: string | null } | null;
  band: "on track" | "borderline" | "needs work";
  bandRule: string;
  areas: ReportArea[];
  tickets: ReportTicket[];
  suggestions: { area: string; text: string }[];
  explanations: { status: "submitted" | "skipped" | "none"; answered: number };
  notes: string[];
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
  message: string | null;
  durationMs: number;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Set when a save was refused because the file changed on disk. */
    public conflict = false,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Is `npm run dev` still running?");
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON (for example a proxy error page) */
  }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `Cannot reach the server (${res.status}).`, json?.conflict === true);
  return json as T;
}

const file = (id: string, path: string) => `/api/attempts/${id}/file?path=${encodeURIComponent(path)}`;

export const api = {
  health: () => request<Health>("GET", "/api/health"),
  challenges: () => request<{ challenges: ChallengeInfo[] }>("GET", "/api/challenges").then((r) => r.challenges),
  startAttempt: (challengeId: string) => request<Attempt>("POST", "/api/attempts", { challengeId }),
  attempt: (id: string) => request<Attempt>("GET", `/api/attempts/${id}`),
  /** Abandon: ends the attempt at once, with no final run or explain step. */
  abandonAttempt: (id: string) => request<Attempt>("DELETE", `/api/attempts/${id}`),
  explain: (id: string, body: { answers: Record<string, string> } | { skip: true }) =>
    request<Attempt>("POST", `/api/attempts/${id}/explanations`, body),
  report: (id: string) => request<Report>("GET", `/api/attempts/${id}/report`),
  tree: (id: string) => request<{ tree: TreeNode[] }>("GET", `/api/attempts/${id}/tree`).then((r) => r.tree),
  readFile: (id: string, path: string) => request<{ content: string; version: string }>("GET", file(id, path)),
  /**
   * baseVersion: the version last read (null for a file believed not to exist).
   * The server refuses with a conflict if the file changed on disk, unless force is set.
   */
  writeFile: (id: string, path: string, content: string, baseVersion: string | null, force = false) =>
    request<{ ok: true; version: string }>("PUT", file(id, path), { content, baseVersion, force }),
  /** Report editor activity for the session log. Never throws: logging must not interrupt editing. */
  reportEvent(id: string, type: "file-open" | "paste", data: Record<string, unknown>): void {
    fetch(`/api/attempts/${id}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type, data }),
    }).catch(() => {});
  },
  terminalUrl(id: string, cols: number, rows: number): string {
    const scheme = window.location.protocol === "https:" ? "wss" : "ws";
    return `${scheme}://${window.location.host}/api/attempts/${id}/terminal?cols=${cols}&rows=${rows}`;
  },

  /** Run tests; calls onOutput with chunks as they arrive and resolves with the final result. */
  runTests: (id: string, onOutput: (chunk: string) => void) => streamRun(`/api/attempts/${id}/test-runs`, onOutput),
  /** Finish: freezes the attempt and streams the final run like any other run. */
  finish: (id: string, onOutput: (chunk: string) => void) => streamRun(`/api/attempts/${id}/finish`, onOutput),
};

async function streamRun(url: string, onOutput: (chunk: string) => void): Promise<RunResult> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST" });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Is `npm run dev` still running?");
  }
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => null);
    throw new ApiError(res.status, j?.error ?? `The test run could not start (${res.status}).`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: RunResult | null = null;
  let error: string | null = null;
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
      if (!event || !data) continue;
      const payload = JSON.parse(data);
      if (event === "output") onOutput(payload.chunk);
      else if (event === "result") result = payload;
      else if (event === "error") error = payload.message;
    }
  }
  if (error) throw new ApiError(500, error);
  if (!result) throw new ApiError(500, "The test run ended without a result.");
  return result;
}
