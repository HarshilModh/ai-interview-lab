import { randomUUID } from "node:crypto";
import * as e2b from "e2b";
import { clock } from "../clock.js";
import { CANDIDATE_ENV, imageName } from "./cloudImage.js";
import { CloudShell, ShellGone, type CloudShellOptions, type Connection } from "./cloudShell.js";
import {
  SandboxError, type Availability, type ExecOptions, type ExecResult, type Packages, type RunSpec, type Sandbox, type SandboxSpec,
  type SandboxState, type Shell, type ShellSize, type Todo,
} from "./Sandbox.js";
import { UnusableFiles, WORKSPACE_LIMITS, type FileLimits } from "./untrusted.js";
import { archiveOf, listingOptions, readFolder, WorkspaceCopy, type Packed, type RemoteFiles } from "./WorkspaceCopy.js";

// ======================================================================
// CODE RUNS AT E2B
// ======================================================================
//
// Hosted mode's sandbox: one small virtual machine for each round, and one more for each scored
// run. This is the only file of the server that uses E2B's library, and it is loaded in hosted
// mode only (services.ts).
//
// Inside, everything runs as the candidate's user. The server is root in one place, when it
// puts an upload where the candidate can read it but not replace it.

/** The parts of E2B's library used here. Tests pass a stand-in. */
export type Library = Pick<typeof e2b, "Sandbox" | "Template">;
type Machine = e2b.Sandbox;

export interface E2BSandboxOptions {
  apiKey: string | undefined;
  /** The server's copy of an attempt's workspace. */
  workspaceDir: (attemptId: string) => string;
  library?: Library;
  shell?: CloudShellOptions;
}

const MIN = 60_000;
/** How long a round's sandbox lives. The free plan allows no more without a pause. */
const ROUND_MS = 60 * MIN;
/** Added to a run's time limit, for sending the files and fetching the report. */
const RUN_EXTRA_MS = MIN;
const DEFAULT_RUN_MS = 2 * MIN;
/** One exchange of files. */
const FILES_MS = MIN;
/** How long an answer about the service, or about a missing image, is used again. */
const REMEMBER_MS = 30_000;
/** What `/out` may hold after a run: one report. */
const REPORT_LIMITS: FileLimits = { fileBytes: 10 * 1024 * 1024, totalBytes: 10 * 1024 * 1024, entries: 50 };
/** The most output of one command that is passed on and kept. */
const MAX_OUTPUT = 5 * 1024 * 1024;

/** Not a login shell: that would run the candidate's own start files. */
const PLAIN_SHELL = ["/bin/bash", "-c"];
const PROGRAM = "/usr/local/bin/node /etc/lab/lab-files.mjs";

const ADD_KEY: Todo = {
  title: "Add your E2B key",
  message: "Hosted mode runs code at E2B and needs a key for it. Make one at e2b.dev, set E2B_API_KEY in .env, and start the server again.",
  short: "E2B_API_KEY is not set. Add it to .env and start the server again",
};
const CORRECT_KEY: Todo = {
  title: "Correct your E2B key",
  message: "E2B refused the key. Correct E2B_API_KEY in .env, and start the server again.",
  short: "E2B refused the key. Correct E2B_API_KEY in .env and start the server again",
};
const UNREACHABLE: Todo = {
  title: "E2B cannot be reached",
  message: "Hosted mode runs code at E2B, which does not answer. Check the internet connection. This page tries again by itself.",
  short: "E2B cannot be reached. Check the internet connection",
};
const RUN_SETUP: Todo = {
  title: "Finish setup",
  message: "Setup is incomplete. Run `npm run setup:hosted` in the project folder.",
  short: "Setup is incomplete. Run `npm run setup:hosted`",
};

/** The machine is not there any more. */
const isGone = (e: unknown) => e instanceof e2b.SandboxNotRunningError || e instanceof e2b.SandboxNotFoundError;

/** Say it so that the candidate may read it. */
function explain(e: unknown): SandboxError {
  if (e instanceof SandboxError) return e;
  if (e instanceof e2b.AuthenticationError) return new SandboxError(CORRECT_KEY.message);
  if (e instanceof e2b.TemplateNotFoundError) return new SandboxError(RUN_SETUP.message);
  if (e instanceof e2b.RateLimitError) return new SandboxError("Too many cloud sandboxes are in use. Try again in a few minutes.");
  if (e instanceof e2b.NotEnoughSpaceError) return new SandboxError(DISK_FULL);
  // The details are for the log only, and never with a key in them.
  console.error("[sandbox] E2B:", (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).replace(/e2b_\w+/g, "e2b_***"));
  return new SandboxError("The cloud sandbox could not be reached. Try again in a moment.");
}
const orExplain = async <T>(work: Promise<T>): Promise<T> => {
  try {
    return await work;
  } catch (e) {
    throw explain(e);
  }
};
const DISK_FULL = "The sandbox's disk is full. Delete what is not needed in the terminal, then try again.";

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
const quiet = (work: Promise<unknown>) => void work.catch(() => {});

interface Round {
  machine: Machine;
  copy: WorkspaceCopy;
}

export class E2BSandbox implements Sandbox {
  readonly setupTodo = RUN_SETUP;
  private readonly library: Library;
  /** The rounds whose sandbox was looked up. Null: there is none. */
  private readonly rounds = new Map<string, Round | null>();
  private service: { at: number; answer: Promise<Availability> } | null = null;
  private readonly images = new Map<string, { at: number; ready: Promise<boolean> }>();

  constructor(private readonly options: E2BSandboxOptions) {
    this.library = options.library ?? e2b;
  }

  // ---- Is it ready? ------------------------------------------------------

  /** The key, never empty: with an empty one the library would look for another by itself. */
  private get apiKey(): string {
    if (!this.options.apiKey) throw new SandboxError(ADD_KEY.message);
    return this.options.apiKey;
  }

  available(): Promise<Availability> {
    if (!this.options.apiKey) return Promise.resolve({ engine: false, image: "missing", todo: ADD_KEY });
    if (!this.service || clock.now() - this.service.at >= REMEMBER_MS) this.service = { at: clock.now(), answer: this.ask() };
    return this.service.answer;
  }

  private async ask(): Promise<Availability> {
    try {
      await this.library.Sandbox.list({ apiKey: this.apiKey, limit: 1, requestTimeoutMs: 10_000 }).nextItems();
      return { engine: true, image: "current", todo: null }; // each challenge's image is asked for by depsReady
    } catch (e) {
      return { engine: false, image: "missing", todo: e instanceof e2b.AuthenticationError ? CORRECT_KEY : UNREACHABLE };
    }
  }

  /** An image that is ready stays so. One that is missing is looked for again after a while. */
  async depsReady(packages: Packages): Promise<boolean> {
    const name = imageName(packages);
    const known = this.images.get(name);
    if (known && ((await known.ready) || clock.now() - known.at < REMEMBER_MS)) return known.ready;
    const ready = this.imageExists(name).catch(() => false);
    this.images.set(name, { at: clock.now(), ready });
    return ready;
  }

  private async imageExists(name: string): Promise<boolean> {
    // A build that failed takes the name too, so ask for one that is ready.
    return (await this.library.Template.getInfo(name, { apiKey: this.apiKey })).defaultBuild !== undefined;
  }

  // ---- Machines ----------------------------------------------------------

  private async create(deps: Packages[], timeoutMs: number, labels: Record<string, string>): Promise<Machine> {
    if (deps.length !== 1) throw new Error("a cloud sandbox needs exactly one set of packages");
    const name = imageName(deps[0]);
    try {
      return await this.library.Sandbox.create(name, {
        apiKey: this.apiKey,
        timeoutMs,
        lifecycle: { onTimeout: "kill" },
        allowInternetAccess: false,
        network: { allowPublicTraffic: false },
        envs: CANDIDATE_ENV,
        metadata: { app: "rehearse", ...labels },
      });
    } catch (e) {
      if (e instanceof e2b.TemplateNotFoundError) this.images.delete(name);
      throw e;
    }
  }

  async start(spec: SandboxSpec): Promise<void> {
    await orExplain((async () => {
      const machine = await this.create(spec.deps, ROUND_MS, { kind: "round", attempt: spec.attemptId });
      try {
        await this.send(machine, "/workspace", readFolder(spec.workspaceDir));
      } catch (e) {
        await machine.kill().catch(explain);
        throw e;
      }
      this.rounds.set(spec.attemptId, this.round(spec.attemptId, machine));
    })());
  }

  private round(attemptId: string, machine: Machine): Round {
    return { machine, copy: new WorkspaceCopy(this.options.workspaceDir(attemptId), this.filesOf(machine, "/workspace")) };
  }

  /** An attempt's machine: the one this server started, or one from before it was restarted. */
  private async find(attemptId: string): Promise<Round | null> {
    const known = this.rounds.get(attemptId);
    if (known !== undefined) return known;
    const { Sandbox } = this.library;
    const metadata = { app: "rehearse", kind: "round", attempt: attemptId };
    const listed = await Sandbox.list({ apiKey: this.apiKey, query: { metadata, state: ["running"] } }).nextItems();
    let round: Round | null = null;
    // A machine stays on the list for up to a second after it was removed.
    for (const found of listed) {
      if (round) break;
      try {
        round = this.round(attemptId, await Sandbox.connect(found.sandboxId, { apiKey: this.apiKey }));
      } catch (e) {
        if (!isGone(e)) throw e;
      }
    }
    // Another request may have looked too, or started one meanwhile.
    if (!this.rounds.has(attemptId)) this.rounds.set(attemptId, round);
    return this.rounds.get(attemptId)!;
  }

  /**
   * Do something in an attempt's machine. Undefined when there is none, also when that only shows
   * while doing it. Any other failure is thrown, because then it is not known.
   */
  private async inRound<T>(attemptId: string, work: (round: Round) => Promise<T>): Promise<T | undefined> {
    let round: Round | null = null;
    try {
      round = await this.find(attemptId);
      return round ? await work(round) : undefined;
    } catch (e) {
      if (!round || !isGone(e) || !(await this.isLost(round.machine))) throw explain(e);
      if (this.rounds.get(attemptId) === round) this.rounds.set(attemptId, null);
      return undefined;
    }
  }

  /** Ask the service itself. A machine that does not answer is not proof that it is gone, and its files may be the only ones. */
  private async isLost(machine: Machine): Promise<boolean> {
    try {
      await this.library.Sandbox.getInfo(machine.sandboxId, { apiKey: this.apiKey });
      return false;
    } catch (e) {
      if (e instanceof e2b.SandboxNotFoundError) return true;
      throw explain(e);
    }
  }

  async status(attemptId: string): Promise<SandboxState> {
    try {
      const running = await this.inRound(attemptId, async ({ machine }) => {
        if (await machine.isRunning({ requestTimeoutMs: 10_000 })) return true;
        if (!(await this.isLost(machine))) return true;
        this.rounds.set(attemptId, null);
        return false;
      });
      return running ? "running" : "missing";
    } catch {
      // Not known. What was started is taken to be there still, so that it is not replaced.
      return this.rounds.get(attemptId) ? "running" : "missing";
    }
  }

  async ensure(spec: SandboxSpec): Promise<void> {
    // Not with status(): when the service does not answer, a second machine must not be started.
    const running = await this.inRound(spec.attemptId, async ({ machine }) => {
      if (!(await machine.isRunning())) throw new e2b.SandboxNotRunningError("not running");
      return true;
    });
    if (!running) await this.start(spec);
  }

  /** What cannot be removed now ends with its time limit. */
  async stop(attemptId: string): Promise<void> {
    try {
      const round = await this.find(attemptId);
      this.rounds.set(attemptId, null);
      await round?.machine.kill();
    } catch (e) {
      if (!isGone(e)) explain(e);
    }
  }

  /** Sandboxes of an earlier run end with their time limit. A round that goes on finds its own again. */
  async cleanupOrphans(): Promise<number> {
    return 0;
  }

  // ---- Files -------------------------------------------------------------

  async push(attemptId: string, changes: Parameters<Sandbox["push"]>[1]): Promise<void> {
    // Without a machine there is nothing to do: a new one starts from the copy.
    await this.inRound(attemptId, ({ copy }) => copy.push(changes));
  }

  async pull(attemptId: string): Promise<void> {
    await this.inRound(attemptId, ({ copy }) => copy.pull());
  }

  private filesOf(machine: Machine, folder: string, limits = WORKSPACE_LIMITS): RemoteFiles {
    const options = quote(listingOptions(limits));
    return {
      list: (maxBytes) => this.fetch(machine, `${PROGRAM} list ${folder} ${options}`, maxBytes),
      pack: async (paths, maxBytes) => {
        const file = await this.upload(machine, Buffer.from(JSON.stringify(paths)));
        try {
          return await this.fetch(machine, `${PROGRAM} pack ${folder} ${options} < ${file}`, maxBytes);
        } finally {
          quiet(machine.files.remove(file, { user: "root" }));
        }
      },
      put: (changes) => this.send(machine, folder, changes.map(({ path, content }) => (content ? { path, type: "file", content } : { path, type: "gone" }))),
    };
  }

  /**
   * What a program prints. As base64, because the service hands output over as text. Stops
   * receiving once there is more than `maxBytes`.
   */
  private async fetch(machine: Machine, command: string, maxBytes: number): Promise<Buffer> {
    const max = Math.ceil(maxBytes / 3) * 4 + 4;
    const chunks: string[] = [];
    let length = 0;
    let handle: { kill(): Promise<boolean>; disconnect(): Promise<void> } | undefined;
    const stop = () => {
      if (!handle) return;
      quiet(handle.kill());
      quiet(handle.disconnect());
    };
    const running = await machine.commands.run(`set -o pipefail; ${command} | base64 -w0`, {
      background: true, user: "sandbox", cwd: "/", shell: PLAIN_SHELL, timeoutMs: FILES_MS, retainOutput: false,
      onStdout: (text) => {
        if (length > max) return;
        chunks.push(text);
        length += text.length;
        if (length > max) stop();
      },
    });
    handle = running;
    if (length > max) stop();
    try {
      await running.wait();
    } catch (e) {
      // Ended with an error, or by us: what arrived says by itself that it is not complete.
      if (length <= max && !(e instanceof e2b.CommandExitError)) throw e;
    }
    return Buffer.from(chunks.join(""), "base64");
  }

  /** Put bytes where the candidate's programs can read them, but not change them or put a link in their place. */
  private async upload(machine: Machine, bytes: Buffer): Promise<string> {
    const file = `/var/lib/lab/${randomUUID()}`;
    await machine.files.write(file, new Blob([new Uint8Array(bytes)]), { user: "root", gzip: true, requestTimeoutMs: FILES_MS });
    return file;
  }

  /** Write, replace or delete files, as the candidate's user. */
  private async send(machine: Machine, folder: string, entries: Packed[]): Promise<void> {
    if (entries.length === 0) return;
    const file = await this.upload(machine, archiveOf(entries));
    try {
      await machine.commands.run(`runuser -u sandbox -- ${PROGRAM} unpack ${folder} < ${file}; status=$?; rm -f ${file}; exit $status`, {
        user: "root", cwd: "/", shell: PLAIN_SHELL, timeoutMs: FILES_MS,
      });
    } catch (e) {
      if (!(e instanceof e2b.CommandExitError)) throw e;
      if (/^ENOSPC|^EDQUOT/.test(e.stdout)) throw new SandboxError(DISK_FULL);
      if (/^(EACCES|EPERM)/.test(e.stdout)) throw new SandboxError("The sandbox does not allow it to be written. Correct its permissions in the terminal, then try again.");
      console.error("[sandbox] could not write in the sandbox:", JSON.stringify((e.stdout + e.stderr).slice(0, 300)));
      throw new SandboxError("It could not be written in the sandbox. Try again.");
    }
  }

  // ---- Commands ----------------------------------------------------------

  async exec(attemptId: string, cmd: string[], opts: ExecOptions = {}): Promise<ExecResult> {
    const result = await this.inRound(attemptId, ({ machine }) => this.run(machine, cmd, opts, opts.timeoutMs ?? DEFAULT_RUN_MS));
    if (!result) throw new SandboxError("The sandbox no longer exists.");
    return result;
  }

  private async run(machine: Machine, cmd: string[], opts: ExecOptions, timeoutMs: number): Promise<ExecResult> {
    let output = "";
    let full = false;
    const onOutput = (text: string) => {
      if (full) return;
      full = output.length + text.length > MAX_OUTPUT;
      const chunk = full ? "\n[There is more output than can be shown.]\n" : text;
      output += chunk;
      opts.onOutput?.(chunk);
    };
    const running = await machine.commands.run(`exec ${cmd.map(quote).join(" ")}`, {
      background: true, user: "sandbox", cwd: "/workspace", shell: PLAIN_SHELL, retainOutput: false,
      timeoutMs: 0, // the limit is kept here, so that it cannot be mistaken for a lost connection
      onStdout: onOutput, onStderr: onOutput,
    });
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), timeoutMs); });
    try {
      const ended = running.wait().then((r) => r.exitCode, (e) => {
        if (e instanceof e2b.CommandExitError) return e.exitCode;
        throw e;
      });
      quiet(ended); // when the limit comes first
      const first = await Promise.race([ended, limit]);
      if (first !== "timeout") return { exitCode: first, timedOut: false, output };
      full = true; // nothing more is passed on
      quiet(running.kill());
      quiet(running.disconnect());
      return { exitCode: null, timedOut: true, output };
    } finally {
      clearTimeout(timer);
    }
  }

  runOnce(spec: RunSpec, cmd: string[], opts: ExecOptions = {}): Promise<ExecResult> {
    return orExplain((async () => {
      const timeoutMs = opts.timeoutMs ?? DEFAULT_RUN_MS;
      const machine = await this.create(spec.deps, timeoutMs + RUN_EXTRA_MS, { kind: "run", attempt: spec.attemptId });
      try {
        await this.send(machine, "/workspace", readFolder(spec.workDir));
        const result = await this.run(machine, cmd, opts, timeoutMs);
        if (result.timedOut) return result;
        try {
          await new WorkspaceCopy(spec.outDir, this.filesOf(machine, "/out", REPORT_LIMITS), REPORT_LIMITS).pull();
          return result;
        } catch (e) {
          if (!(e instanceof UnusableFiles)) throw e;
          // The run's own fault, so it counts as a run without a report.
          const note = "\n[The test report cannot be used: it is too large, or not what a test run writes.]\n";
          opts.onOutput?.(note);
          return { ...result, output: result.output + note };
        }
      } finally {
        await machine.kill().catch(explain); // logged; it ends with its time limit
      }
    })());
  }

  // ---- The terminal ------------------------------------------------------

  async openShell(attemptId: string, size: ShellSize): Promise<Shell> {
    const shell = await this.inRound(attemptId, ({ machine }) => this.shellIn(machine, size));
    if (!shell) throw new SandboxError("The sandbox no longer exists. Reconnect to get a new one with your files.");
    return shell;
  }

  private shellIn(machine: Machine, size: ShellSize): Promise<Shell> {
    const markerFile = `/tmp/.lab-markers-${randomUUID()}`;
    let pid = 0;
    const connection = (handle: e2b.CommandHandle): Connection => {
      const input = machine.pty.streamInput(handle.pid, { timeoutMs: 0 });
      return {
        write: (data) => input.send(data),
        resize: (s) => machine.pty.resize(handle.pid, s),
        // A shell that ends with an error has ended too: its last command failed.
        ended: handle.wait().then(() => {}, (e) => { if (!(e instanceof e2b.CommandExitError)) throw e; }),
        close: () => {
          quiet(input.close());
          quiet(handle.disconnect());
        },
      };
    };
    return CloudShell.open(
      {
        connect: async (onData) => {
          try {
            return connection(await machine.pty.connect(pid, { onData: (d) => onData(Buffer.from(d)), timeoutMs: 0, requestTimeoutMs: 10_000 }));
          } catch (e) {
            if (e instanceof e2b.NotFoundError) throw new ShellGone(); // the machine is there, the shell is not
            if (isGone(e) && (await this.isLost(machine))) throw new ShellGone();
            throw e;
          }
        },
        markers: async () => {
          // The end of it is enough: only what was missed is looked for.
          const r = await machine.commands.run(`tail -c 1000000 ${markerFile}`, { user: "sandbox", cwd: "/", shell: PLAIN_SHELL, timeoutMs: 10_000 });
          return r.stdout;
        },
        kill: async () => void (await machine.pty.kill(pid)),
      },
      size,
      async (onData) => {
        const handle = await machine.pty.create({
          ...size, user: "sandbox", cwd: "/workspace", envs: { LAB_MARKERS: markerFile }, timeoutMs: 0, onData: (d) => onData(Buffer.from(d)),
        });
        pid = handle.pid;
        return connection(handle);
      },
      this.options.shell,
    );
  }
}
