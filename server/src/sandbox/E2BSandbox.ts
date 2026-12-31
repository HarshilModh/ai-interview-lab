import { randomUUID } from "node:crypto";
import * as e2b from "e2b";
import { alertOwner } from "../alert.js";
import { clock } from "../clock.js";
import { CANDIDATE_ENV, imageName, MACHINE } from "./cloudImage.js";
import { CloudPlaces } from "./cloudPlaces.js";
import { CloudRound, LIFE, MachineGone, type Life, type MachineInfo, type MachineService } from "./cloudRound.js";
import { CloudShell, ShellGone, type CloudShellOptions, type Connection } from "./cloudShell.js";
import {
  SandboxError, type Availability, type ExecOptions, type ExecResult, type Packages, type PullOptions, type RunSpec, type Sandbox,
  type SandboxSpec, type SandboxState, type Shell, type ShellSize, type Todo,
} from "./Sandbox.js";
import { UnusableFiles, WORKSPACE_LIMITS, type FileLimits } from "./untrusted.js";
import { archiveOf, listingOptions, readFolder, WorkspaceCopy, type Packed, type RemoteFiles } from "./WorkspaceCopy.js";

// ======================================================================
// CODE RUNS AT E2B
// ======================================================================
//
// Hosted mode's sandbox: one small virtual machine for each round, and one more for each scored
// run. When a round's machine is paused and continued is decided in cloudRound.ts. This is the only file of the server that uses E2B's library, and it is loaded in hosted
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
  /** The installation's name, asked for when the first machine is started or looked for. */
  installation: () => string | Promise<string>;
  /** The most machines that run at once. */
  maxSandboxes?: number;
  /** A machine ran. For a round's machine it is told again and again, with a later `to`. */
  onUse?: (use: MachineUse) => void | Promise<void>;
  library?: Library;
  shell?: CloudShellOptions;
  life?: Partial<Life>;
}

export interface MachineUse {
  attemptId: string;
  kind: "round" | "runs";
  from: number;
  to: number;
  vcpu: number;
  gib: number;
}

const MIN = 60_000;
/** A paused round is deleted after this long. It then goes on from the server's copy. */
const KEEP_PAUSED_MS = 7 * 24 * 60 * MIN;
/** How often it is looked whether a round's machine has to be paused or extended. */
const TEND_EVERY_MS = 15_000;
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

/** The machine is not there, or it is paused: the errors do not tell the two apart. */
const isGone = (e: unknown) => e instanceof e2b.SandboxNotRunningError || e instanceof e2b.SandboxNotFoundError || e instanceof MachineGone;

/** E2B refuses to run anything for an account without credit and without a payment method. */
const isBlocked = (e: unknown) => e instanceof e2b.SandboxError && /\bteam is blocked\b/i.test(e.message);
const NO_CREDIT = "E2B runs no more sandboxes for this account: its credit is used up, or a spending limit was reached. The files of your rounds are kept.";

/** Say it so that the candidate may read it. */
function explain(e: unknown): SandboxError {
  if (e instanceof SandboxError) return e;
  if (e instanceof e2b.AuthenticationError) {
    alertOwner("e2b", "E2B refuses the key, so no round can run.");
    return new SandboxError(CORRECT_KEY.message);
  }
  if (e instanceof e2b.TemplateNotFoundError) return new SandboxError(RUN_SETUP.message);
  if (isBlocked(e)) {
    alertOwner("e2b", "E2B runs no more sandboxes for this account: its credit is used up, a spending limit was reached, or it was blocked.");
    return new SandboxError(NO_CREDIT);
  }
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
const infoOf = (i: e2b.SandboxInfo): MachineInfo => ({ running: i.state === "running", from: i.startedAt.getTime(), until: i.endAt.getTime() });
const quiet = (work: Promise<unknown>) => void work.catch(() => {});

interface Round {
  life: CloudRound<Machine>;
  /** Made with the first connection. */
  copy: WorkspaceCopy | null;
}
/** A round's machine while it is being used. */
interface InUse {
  machine: Machine;
  copy: WorkspaceCopy;
  life: CloudRound<Machine>;
}

export class E2BSandbox implements Sandbox {
  readonly setupTodo = RUN_SETUP;
  private readonly library: Library;
  /** The rounds whose sandbox was looked up. Null: there is none. */
  private readonly rounds = new Map<string, Round | null>();
  private service: { at: number; answer: Promise<Availability> } | null = null;
  private readonly images = new Map<string, { at: number; answer: Promise<"yes" | "no" | "unknown"> }>();

  private readonly places: CloudPlaces;
  /** Tells the machines of this server from those of one before it. */
  private readonly server = randomUUID();
  private timer: NodeJS.Timeout | null = null;
  /** Rounds whose machine could not be removed. It is tried again. */
  private readonly unremoved = new Set<string>();
  private triedAt = 0;

  constructor(private readonly options: E2BSandboxOptions) {
    this.library = options.library ?? e2b;
    this.places = new CloudPlaces(options.maxSandboxes ?? 4);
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
    if (known && ((await known.answer) === "yes" || clock.now() - known.at < REMEMBER_MS)) return (await known.answer) !== "no";
    const answer = this.imageExists(name);
    this.images.set(name, { at: clock.now(), answer });
    return (await answer) !== "no";
  }

  /**
   * "unknown" when the service did not say. That must not ask anyone to run the setup again, so
   * it passes for ready: should the image be missing after all, the start of the round says so.
   */
  private async imageExists(name: string): Promise<"yes" | "no" | "unknown"> {
    try {
      // A build that failed takes the name too, so ask for one that is ready.
      const { defaultBuild } = await this.library.Template.getInfo(name, { apiKey: this.apiKey, requestTimeoutMs: 10_000 });
      return defaultBuild === undefined ? "no" : "yes";
    } catch (e) {
      if (e instanceof e2b.TemplateNotFoundError) return "no";
      explain(e); // for the log
      return "unknown";
    }
  }

  // ---- Machines ----------------------------------------------------------

  private async create(deps: Packages[], kind: "round" | "run", attemptId: string, timeoutMs: number): Promise<Machine> {
    if (deps.length !== 1) throw new Error("a cloud sandbox needs exactly one set of packages");
    const name = imageName(deps[0]);
    try {
      return await this.library.Sandbox.create(name, {
        apiKey: this.apiKey,
        timeoutMs,
        lifecycle: kind === "round" ? { onTimeout: "pause", pausedRetentionMs: KEEP_PAUSED_MS } : { onTimeout: "kill" },
        allowInternetAccess: false,
        network: { allowPublicTraffic: false },
        envs: CANDIDATE_ENV,
        metadata: { ...(await this.labels()), server: this.server, kind, attempt: attemptId },
      });
    } catch (e) {
      if (e instanceof e2b.TemplateNotFoundError) this.images.delete(name);
      throw e;
    }
  }

  private async labels(): Promise<Record<string, string>> {
    return { app: "rehearse", installation: await this.options.installation() };
  }

  async start(spec: SandboxSpec): Promise<void> {
    await orExplain((async () => {
      const place = this.places.round();
      try {
        const from = clock.now();
        const limitMs = this.options.life?.limitMs ?? LIFE.limitMs;
        const machine = await this.create(spec.deps, "round", spec.attemptId, limitMs);
        try {
          await this.send(machine, "/workspace", readFolder(spec.workspaceDir));
        } catch (e) {
          await machine.kill().catch(explain);
          throw e;
        }
        this.rounds.set(spec.attemptId, this.round(spec.attemptId, machine.sandboxId, { running: true, from, until: from + limitMs }, machine, place));
      } catch (e) {
        place();
        throw e;
      }
    })());
  }

  private round(attemptId: string, id: string, info: MachineInfo, machine: Machine | null = null, place: (() => void) | null = null): Round {
    const copyOf = (m: Machine) => new WorkspaceCopy(this.options.workspaceDir(attemptId), this.filesOf(m, "/workspace"));
    const life = new CloudRound<Machine>({
      id,
      service: this.machines,
      places: this.places,
      life: this.options.life,
      takeOver: async (m) => {
        // The terminals of the earlier server are gone for good. What still runs in them would
        // only be in the way, for example a service on its port.
        await m.commands.run("pkill -HUP -u sandbox; sleep 0.3; pkill -KILL -u sandbox; true", { user: "root", cwd: "/", shell: PLAIN_SHELL, timeoutMs: 10_000 });
        round.copy = copyOf(m);
      },
      ran: (from, to) => this.used(attemptId, "round", from, to),
      lost: () => { if (this.rounds.get(attemptId) === round) this.rounds.set(attemptId, null); },
      log: explain,
    }, info, machine, place);
    const round: Round = { life, copy: machine && copyOf(machine) };
    this.tendRegularly();
    return round;
  }

  private tendRegularly(): void {
    this.timer ??= setInterval(() => void this.tend(), TEND_EVERY_MS).unref();
  }

  /** Pause, extend and refresh the machines of the rounds. Called every few seconds. */
  async tend(): Promise<void> {
    await Promise.all([...this.rounds.values()].map((round) => round?.life.tend()));
    if (this.unremoved.size > 0 && clock.now() - this.triedAt >= REMEMBER_MS) await this.removeAgain();
  }

  private async removeAgain(): Promise<void> {
    this.triedAt = clock.now();
    for (const attempt of this.unremoved) {
      try {
        for (const { sandboxId } of await this.listed({ kind: "round", attempt })) await this.machines.remove(sandboxId);
        this.unremoved.delete(attempt);
      } catch {
        return; // it was reported the first time; it ends with its time limit, or when the server starts again
      }
    }
  }

  private used(attemptId: string, kind: MachineUse["kind"], from: number, to: number): void {
    const { cpuCount: vcpu, memoryMB } = MACHINE;
    void (async () => this.options.onUse?.({ attemptId, kind, from, to, vcpu, gib: memoryMB / 1024 }))()
      .catch((e) => console.error("[sandbox] could not record the use of a sandbox:", e instanceof Error ? e.message : e));
  }

  /** What a round's life needs of the service. */
  private readonly machines: MachineService<Machine> = {
    connect: (id, timeoutMs) => this.library.Sandbox.connect(id, { apiKey: this.apiKey, timeoutMs }),
    pause: async (id) => void (await this.library.Sandbox.pause(id, { apiKey: this.apiKey })),
    extend: (id, timeoutMs) => this.library.Sandbox.setTimeout(id, timeoutMs, { apiKey: this.apiKey }),
    remove: async (id) => void (await this.library.Sandbox.kill(id, { apiKey: this.apiKey })),
    look: async (id) => {
      try {
        return infoOf(await this.library.Sandbox.getInfo(id, { apiKey: this.apiKey }));
      } catch (e) {
        if (e instanceof e2b.SandboxNotFoundError) return null;
        throw e;
      }
    },
    answers: (machine) => machine.isRunning({ requestTimeoutMs: 10_000 }),
    isGone,
  };

  /** This installation's machines, running and paused. */
  private async listed(labels: Record<string, string>): Promise<e2b.SandboxInfo[]> {
    const own = await this.labels();
    const pages = this.library.Sandbox.list({ apiKey: this.apiKey, query: { metadata: { ...own, ...labels }, state: ["running", "paused"] } });
    const all: e2b.SandboxInfo[] = [];
    do all.push(...(await pages.nextItems())); while (pages.hasNext);
    return all;
  }

  /** An attempt's machine: the one this server started, or one from before it was restarted. */
  private async find(attemptId: string): Promise<Round | null> {
    const known = this.rounds.get(attemptId);
    if (known !== undefined) return known;
    for (const { sandboxId } of await this.listed({ kind: "round", attempt: attemptId })) {
      // A machine stays on the list for up to a second after it was removed.
      const info = await this.machines.look(sandboxId);
      if (info) return this.adopt(attemptId, sandboxId, info);
    }
    if (!this.rounds.has(attemptId)) this.rounds.set(attemptId, null);
    return this.rounds.get(attemptId)!;
  }

  private adopt(attemptId: string, sandboxId: string, info: MachineInfo): Round | null {
    // Another request may have looked too, or started one meanwhile.
    if (!this.rounds.has(attemptId)) {
      this.rounds.set(attemptId, this.round(attemptId, sandboxId, info));
      // Paused by its limit while no server was there to count it.
      if (!info.running) this.used(attemptId, "round", info.from, info.until);
    }
    return this.rounds.get(attemptId)!;
  }

  /**
   * Do something in an attempt's machine, which is continued first when it is paused. Undefined
   * when there is none, also when that only shows while doing it. Any other failure is thrown,
   * because then it is not known: a machine that does not answer may hold the only copy of the
   * last edits.
   */
  private async inRound<T>(attemptId: string, work: (round: InUse) => Promise<T>, { last, glance }: PullOptions = {}): Promise<T | undefined> {
    try {
      const round = await this.find(attemptId);
      if (!round) return undefined;
      for (let again = false; ; again = true) {
        try {
          const act = (machine: Machine) => work({ machine, copy: round.copy!, life: round.life });
          return await (glance ? round.life.glance(act) : round.life.use(act, last));
        } catch (e) {
          if (!isGone(e)) throw e;
          const state = await round.life.recheck();
          if (state === "gone") return undefined;
          // Paused without this server: continue it and try once more.
          if (state === "running" || again) throw e;
        }
      }
    } catch (e) {
      throw explain(e);
    }
  }

  async status(attemptId: string): Promise<SandboxState> {
    try {
      const round = await this.find(attemptId);
      return round && (await round.life.exists()) ? "running" : "missing";
    } catch (e) {
      explain(e);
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

  async stop(attemptId: string): Promise<void> {
    try {
      const round = await this.find(attemptId);
      this.rounds.set(attemptId, null);
      await round?.life.end();
    } catch (e) {
      if (isGone(e)) return;
      explain(e);
      this.unremoved.add(attemptId);
      this.triedAt = clock.now();
      this.tendRegularly();
    }
  }

  /** Those of attempts that have not ended go on, with this server looking after them. */
  async cleanupOrphans(keep: string[]): Promise<number> {
    if (!this.options.apiKey) return 0;
    const kept = new Set(keep);
    let removed = 0;
    await Promise.all((await this.listed({})).map(async (found) => {
      const { attempt, kind, server } = found.metadata;
      if (server === this.server) return; // started since
      if (kind === "round" && kept.has(attempt)) {
        const info = await this.machines.look(found.sandboxId);
        if (info) this.adopt(attempt, found.sandboxId, info);
        return;
      }
      const { running, from, until } = infoOf(found);
      if (attempt) this.used(attempt, kind === "round" ? "round" : "runs", from, running ? clock.now() : until);
      if (await this.library.Sandbox.kill(found.sandboxId, { apiKey: this.apiKey })) removed++;
    }).map((work) => work.catch(explain)));
    return removed;
  }

  // ---- Files -------------------------------------------------------------

  async push(attemptId: string, changes: Parameters<Sandbox["push"]>[1]): Promise<void> {
    // Without a machine there is nothing to do: a new one starts from the copy.
    await this.inRound(attemptId, ({ copy }) => copy.push(changes));
  }

  async pull(attemptId: string, opts?: PullOptions): Promise<boolean | void> {
    const pulled = await this.inRound(attemptId, async ({ copy }) => {
      await copy.pull();
      return true;
    }, opts);
    // A glance does nothing when the machine is paused, so it says nothing.
    if (!opts?.glance) return pulled ?? false;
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

  async tidy(attemptId: string, script: string): Promise<void> {
    const round = this.rounds.get(attemptId);
    await round?.life.tidy((machine) => this.run(machine, ["sh", "-c", script], {}, 10_000)).catch(explain);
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
    const stopped = new Promise<never>((_, reject) => opts.signal?.addEventListener("abort", () => reject(opts.signal!.reason), { once: true }));
    try {
      const ended = running.wait().then((r) => r.exitCode, (e) => {
        if (e instanceof e2b.CommandExitError) return e.exitCode;
        throw e;
      });
      quiet(ended); // when the limit comes first
      const first = await Promise.race([ended, limit, stopped]);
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
      const place = await this.places.run(spec.waits);
      const from = clock.now();
      let machine: Machine | undefined;
      try {
        opts.signal?.throwIfAborted();
        machine = await this.create(spec.deps, "run", spec.attemptId, timeoutMs + RUN_EXTRA_MS);
        opts.signal?.throwIfAborted();
        await this.send(machine, "/workspace", readFolder(spec.workDir));
        opts.signal?.throwIfAborted();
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
        if (machine) {
          await machine.kill().catch(explain); // logged; it ends with its time limit
          this.used(spec.attemptId, "runs", from, clock.now());
        }
        place();
      }
    })());
  }

  // ---- The terminal ------------------------------------------------------

  async openShell(attemptId: string, size: ShellSize): Promise<Shell> {
    const shell = await this.inRound(attemptId, ({ machine, life }) => this.shellIn(attemptId, machine, life, size));
    if (!shell) throw new SandboxError("The sandbox no longer exists. Reconnect to get a new one with your files.");
    return shell;
  }

  private async shellIn(attemptId: string, machine: Machine, life: CloudRound<Machine>, size: ShellSize): Promise<Shell> {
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
    const shell = await CloudShell.open(
      {
        connect: async (onData) => {
          try {
            return connection(await life.use((m) => m.pty.connect(pid, { onData: (d) => onData(Buffer.from(d)), timeoutMs: 0, requestTimeoutMs: 10_000 })));
          } catch (e) {
            if (e instanceof e2b.NotFoundError) throw new ShellGone(); // the machine is there, the shell is not
            if (isGone(e) && (await life.recheck()) === "gone") throw new ShellGone();
            throw e;
          }
        },
        markers: async () => {
          // The end of it is enough: only what was missed is looked for.
          const r = await machine.commands.run(`tail -c 1000000 ${markerFile}`, { user: "sandbox", cwd: "/", shell: PLAIN_SHELL, timeoutMs: 10_000 });
          return r.stdout;
        },
        kill: async () => void (await machine.pty.kill(pid)),
        used: () => life.touch(),
        wake: () => this.inRound(attemptId, async () => {}),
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
    life.shells.add(shell);
    return shell;
  }
}
