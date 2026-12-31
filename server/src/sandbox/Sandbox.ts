import type { Runtime } from "../runtimes.js";

/** A set of installed packages. Read-only in the sandbox. */
export interface Packages {
  /** The Docker volume that holds them. */
  volume: string;
  /** Where that volume is mounted. */
  target: string;
  /** What is in them: a cloud image is named after these two. */
  runtime: Runtime;
  hash: string;
}

/** What a sandbox needs to know to host one attempt (its terminal lives here). */
export interface SandboxSpec {
  attemptId: string;
  /** Host folder mounted read-write at /workspace. */
  workspaceDir: string;
  /** What is installed for the challenge. A cloud sandbox takes exactly one. */
  deps: Packages[];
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
  deps: Packages[];
  /** Wait when too many sandboxes are in use, instead of being refused. */
  waits?: boolean;
}

export interface ExecOptions {
  timeoutMs?: number;
  /** Called with output chunks (stdout and stderr interleaved) as they arrive. */
  onOutput?: (chunk: string) => void;
  /** Ends a scored run in the cloud before it is done, with the signal's reason as the error. */
  signal?: AbortSignal;
}

export interface PullOptions {
  /** The round is over: wait when too many sandboxes are in use, instead of being refused. */
  last?: boolean;
  /**
   * The page looks for changes by itself. That is not use of the round: a paused sandbox stays
   * paused, and what is here already is shown.
   */
  glance?: boolean;
}

export interface ExecResult {
  /** null when the command was stopped (timeout) or could not be started. */
  exitCode: number | null;
  timedOut: boolean;
  output: string;
}

/** What the user should do before rounds can be played. Written by the implementation, which knows its own engine. */
export interface Todo {
  /** The heading of the page's notice, e.g. "Finish setup". */
  title: string;
  /** Full sentences, for the page's notice. */
  message: string;
  /** The same in short and without its last full stop, so ", then try again." can follow. */
  short: string;
}

export interface Availability {
  /** The sandbox engine answers. */
  engine: boolean;
  /** missing: never built. outdated: built by an earlier version; setup must be rerun. */
  image: "current" | "outdated" | "missing";
  /** Null when the engine answers and the image is current. */
  todo: Todo | null;
}

export interface ShellSize {
  cols: number;
  rows: number;
}

/** An open interactive shell. */
export interface Shell {
  /** Called with everything the shell prints, in order. Nothing printed before this call is lost. */
  onData(listener: (data: Buffer) => void): void;
  /** Called once. `reason` is a sentence for the candidate, when it was not the shell itself that ended. */
  onExit(listener: (reason?: string) => void): void;
  write(data: string): void;
  resize(size: ShellSize): void;
  /** Close the connection to the shell. Does nothing when it is already closed. */
  kill(): void;
}

/** A file the server changed in its copy of the workspace. */
export interface WorkspaceChange {
  /** Relative to the workspace, with forward slashes. */
  path: string;
  /** The new content, or null when the file was deleted. */
  content: Buffer | null;
}

/** An error whose message may be shown to the candidate. It must hold no key and no path of this computer. */
export class SandboxError extends Error {}

export type SandboxState = "running" | "missing";

/**
 * Isolated execution environment. Implementations must never fall back to
 * running code on the host.
 */
export interface Sandbox {
  available(): Promise<Availability>;
  /** What to do when setup was never completed, e.g. when `depsReady` is false. */
  readonly setupTodo: Todo;
  /** True when setup has installed exactly these packages. */
  depsReady(packages: Packages): Promise<boolean>;
  start(spec: SandboxSpec): Promise<void>;
  /** Start the sandbox if it is not running (recovery after an engine restart). */
  ensure(spec: SandboxSpec): Promise<void>;
  /** Run a short command in the attempt's sandbox. */
  exec(attemptId: string, cmd: string[], opts?: ExecOptions): Promise<ExecResult>;
  /**
   * Run a short shell command that only tidies up. A sandbox that is paused is not continued
   * for it: it is done with the next use. Never fails.
   */
  tidy(attemptId: string, script: string): Promise<void>;
  /**
   * Run a command in a fresh sandbox that exists only for this call and shares
   * no processes with the attempt's sandbox. Always removed afterwards.
   */
  runOnce(spec: RunSpec, cmd: string[], opts?: ExecOptions): Promise<ExecResult>;
  /** Open an interactive shell in the attempt's sandbox, in the workspace. */
  openShell(attemptId: string, size: ShellSize): Promise<Shell>;
  /**
   * Put files the server changed into the attempt's sandbox. Does nothing where the sandbox
   * shares the workspace folder. Call it through sync.ts, which turns a failure into a refusal.
   */
  push(attemptId: string, changes: WorkspaceChange[]): Promise<void>;
  /**
   * Bring files changed in the attempt's sandbox into the server's copy of the workspace.
   * Does nothing where they share the folder, or when the sandbox no longer exists. Rejects
   * when the sandbox cannot be reached, so that old files are never taken for new ones.
   * False when it is known that there is no sandbox.
   */
  pull(attemptId: string, opts?: PullOptions): Promise<boolean | void>;
  stop(attemptId: string): Promise<void>;
  status(attemptId: string): Promise<SandboxState>;
  /**
   * Remove sandboxes left by an earlier server run. Returns how many. `keep` names the
   * attempts that have not ended: a sandbox that holds files of its own is kept for them.
   */
  cleanupOrphans(keep: string[]): Promise<number>;
}
