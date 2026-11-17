/** What a sandbox needs to know to host one attempt (its terminal lives here). */
export interface SandboxSpec {
  attemptId: string;
  /** Host folder mounted read-write at /workspace. */
  workspaceDir: string;
  /** Read-only dependency mounts, e.g. a volume at /workspace/node_modules. */
  deps: { volume: string; target: string }[];
}

/** A one-off scored run: its own folders, shared with nothing else. */
export interface RunSpec {
  attemptId: string;
  /** Distinguishes runs of one attempt; lowercase letters and digits. */
  runId: string;
  /** Host folder mounted read-write at /workspace for this run only. */
  workDir: string;
  /** Host folder mounted read-write at /out for this run only. */
  outDir: string;
  deps: { volume: string; target: string }[];
}

export interface ExecOptions {
  timeoutMs?: number;
  /** Called with output chunks (stdout and stderr interleaved) as they arrive. */
  onOutput?: (chunk: string) => void;
}

export interface ExecResult {
  /** null when the command was stopped (timeout) or could not be started. */
  exitCode: number | null;
  timedOut: boolean;
  output: string;
}

export interface Availability {
  /** The sandbox engine answers. */
  engine: boolean;
  /** missing: never built. outdated: built by an earlier version; setup must be rerun. */
  image: "current" | "outdated" | "missing";
}

export type SandboxState = "running" | "missing";

/**
 * Isolated execution environment. Implementations must never fall back to
 * running code on the host.
 */
export interface Sandbox {
  available(): Promise<Availability>;
  /** True when the named dependency volume exists and matches the given hash. */
  depsReady(volume: string, lockHash: string): Promise<boolean>;
  start(spec: SandboxSpec): Promise<void>;
  /** Start the sandbox if it is not running (recovery after an engine restart). */
  ensure(spec: SandboxSpec): Promise<void>;
  /** Run a short command in the attempt's sandbox. */
  exec(attemptId: string, cmd: string[], opts?: ExecOptions): Promise<ExecResult>;
  /**
   * Run a command in a fresh sandbox that exists only for this call and shares
   * no processes with the attempt's sandbox. Always removed afterwards.
   */
  runOnce(spec: RunSpec, cmd: string[], opts?: ExecOptions): Promise<ExecResult>;
  /** Program and arguments that open an interactive shell in the attempt's sandbox. */
  shell(attemptId: string): { file: string; args: string[] };
  stop(attemptId: string): Promise<void>;
  status(attemptId: string): Promise<SandboxState>;
  /** Remove sandboxes left by an earlier server run. Returns how many. */
  cleanupOrphans(): Promise<number>;
}
