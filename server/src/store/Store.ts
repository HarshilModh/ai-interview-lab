export interface Score {
  /** Target tests (those broken by the attempt's bugs) that now pass. */
  passed: number;
  total: number;
  /** Tests that are not targets and fail. */
  regressions: string[];
}

export interface AttemptRecord {
  id: string;
  challengeId: string;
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
  /** How the attempt ended. Set when it ends. */
  outcome?: "finished" | "abandoned";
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

/**
 * Attempt metadata and session log. Workspace file contents are handled by
 * workspace.ts; everything here is hidden from the candidate.
 */
export interface Store {
  create(record: AttemptRecord): Promise<void>;
  get(id: string): Promise<AttemptRecord | null>;
  update(id: string, patch: Partial<AttemptRecord>): Promise<AttemptRecord>;
  list(): Promise<AttemptRecord[]>;
  /** Host folder holding this attempt's workspace/, baseline/ and meta/. */
  attemptDir(id: string): string;

  appendEvent(id: string, type: string, data: Record<string, unknown>): Promise<LabEvent>;
  readEvents(id: string): Promise<LabEvent[]>;
  /** Store content addressed by its hash; returns the hash. Identical content is stored once. */
  putSnapshot(id: string, content: string | Buffer): Promise<string>;
  getSnapshot(id: string, hash: string): Promise<Buffer | null>;

  /** Save the report of an ended attempt: machine-readable and readable forms. */
  putReport(id: string, report: unknown, markdown: string): Promise<void>;
  getReport(id: string): Promise<unknown | null>;
}
