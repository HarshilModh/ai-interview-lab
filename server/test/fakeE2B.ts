import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as e2b from "e2b";
import { clock } from "../src/clock.js";
import { ROOT } from "../src/config.js";
import type { Library } from "../src/sandbox/E2BSandbox.js";

/**
 * A stand-in for E2B's library: a "machine" is a temporary folder of this computer, and the commands
 * the server sends really run there, as the developer's user. Failures are switched on by the test.
 * It has only what E2BSandbox uses.
 */
export function fakeE2B() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-fake-e2b-")));
  const machines: FakeMachine[] = [];
  const calls: string[] = [];
  const fail: {
    create?: Error; list?: Error; getInfo?: Error; template?: Error; connect?: Error; pause?: Error; extend?: Error; kill?: Error;
    /** Thrown by a command that contains the text. */
    command?: { has: string; error: Error };
  } = {};
  const images = new Set<string>();
  /** Removed machines that the list still shows. */
  const ghosts: string[] = [];

  class FakeMachine {
    readonly sandboxId = randomUUID();
    alive = true;
    startedAt = clock.now();
    endAt: number;
    private asleep = false;
    /** Paused, by a call or because its time limit has passed. */
    get paused(): boolean {
      if (!this.asleep && clock.now() >= this.endAt) this.pause(this.endAt);
      return this.asleep;
    }
    pause(at = clock.now()) { this.asleep = true; this.endAt = at; }
    resume(ms: number) {
      if (this.paused) { this.asleep = false; this.startedAt = clock.now(); this.endAt = 0; }
      this.endAt = Math.max(this.endAt, clock.now() + ms);
    }
    /** Called before each command, to change something at that moment. */
    before: (command: string) => void = () => {};
    readonly dir = path.join(base, this.sandboxId);
    constructor(readonly image: string, readonly options: any) {
      this.endAt = this.startedAt + options.timeoutMs;
      for (const d of ["workspace", "out", "uploads"]) fs.mkdirSync(path.join(this.dir, d), { recursive: true });
    }
    at = (...p: string[]) => path.join(this.dir, "workspace", ...p);
    private need() {
      if (!this.alive || this.paused) throw new e2b.SandboxNotRunningError("sandbox not found");
    }
    /** The paths of the image, as they are here. */
    private here = (text: string) => text
      .replaceAll("/usr/local/bin/node /etc/lab/lab-files.mjs", `'${process.execPath}' '${path.join(ROOT, "sandbox/lab-files.mjs")}'`)
      .replaceAll("runuser -u sandbox -- ", "")
      .replaceAll(/pkill -\w+ -u sandbox;/g, "") // this is the developer's computer
      .replaceAll("base64 -w0", "base64 | tr -d '\\n'") // macOS has no -w
      .replaceAll("/var/lib/lab/", `${this.dir}/uploads/`)
      .replaceAll(/(?<![\w-])\/(workspace|out)\b/g, `${this.dir}/$1`);

    files = {
      write: async (file: string, data: Blob, o: any) => {
        this.need();
        calls.push(`write as ${o.user}`);
        fs.writeFileSync(this.here(file), Buffer.from(await data.arrayBuffer()));
      },
      remove: async (file: string) => fs.rmSync(this.here(file), { force: true }),
    };
    commands = {
      run: async (command: string, o: any) => {
        this.need();
        calls.push(`run as ${o.user}: ${command}`);
        this.before(command);
        if (fail.command && command.includes(fail.command.has)) throw fail.command.error;
        const child: ChildProcess = spawn("/bin/bash", ["-c", this.here(command)], { cwd: this.here(o.cwd), detached: true });
        let stdout = "";
        let stderr = "";
        child.stdout!.on("data", (d) => { stdout += d; o.onStdout?.(String(d)); });
        child.stderr!.on("data", (d) => { stderr += d; o.onStderr?.(String(d)); });
        const ended = new Promise<any>((resolve, reject) => child.once("close", (code) => {
          const result = { exitCode: code ?? 137, stdout, stderr };
          if (result.exitCode === 0) resolve(result);
          else reject(new e2b.CommandExitError(result));
        }));
        ended.catch(() => {});
        const kill = async () => {
          try { process.kill(-child.pid!, "SIGKILL"); } catch { /* it has ended */ }
          return true;
        };
        return o.background ? { pid: child.pid, wait: () => ended, kill, disconnect: async () => {} } : ended;
      },
    };
    isRunning = async () => this.alive && !this.paused;
    kill = async () => {
      calls.push("kill");
      this.alive = false;
      return true;
    };
  }

  const there = (id: string) => {
    const m = machines.find((x) => x.sandboxId === id && x.alive);
    if (!m) throw new e2b.SandboxNotFoundError("not found");
    return m;
  };
  const infoOf = (m: FakeMachine) => ({
    sandboxId: m.sandboxId, metadata: m.options.metadata, state: m.paused ? "paused" : "running",
    startedAt: new Date(m.startedAt), endAt: new Date(m.endAt),
  });

  const Sandbox = {
    create: async (image: string, options: any) => {
      calls.push("create");
      if (fail.create) throw fail.create;
      const m = new FakeMachine(image, options);
      machines.push(m);
      return m;
    },
    list: (o: any) => ({
      hasNext: false,
      nextItems: async () => {
        calls.push("list");
        if (fail.list) throw fail.list;
        const wanted = Object.entries(o.query?.metadata ?? {});
        return machines.filter((m) => (m.alive || ghosts.includes(m.sandboxId)) && wanted.every(([k, v]) => m.options.metadata[k] === v))
          .filter((m) => (o.query?.state ?? ["running", "paused"]).includes(m.paused ? "paused" : "running")).map(infoOf);
      },
    }),
    connect: async (id: string, o: any) => {
      calls.push("connect");
      if (fail.connect) throw fail.connect;
      const m = there(id);
      m.resume(o.timeoutMs);
      return m;
    },
    pause: async (id: string) => {
      calls.push("pause");
      if (fail.pause) throw fail.pause;
      const m = there(id);
      if (m.paused) return false;
      m.pause();
      return true;
    },
    setTimeout: async (id: string, ms: number) => {
      calls.push(`limit ${ms / 60_000}`);
      if (fail.extend) throw fail.extend;
      const m = there(id);
      if (m.paused) throw new e2b.SandboxNotFoundError("not found");
      m.endAt = clock.now() + ms;
    },
    kill: async (id: string) => {
      if (fail.kill) throw fail.kill;
      const m = machines.find((x) => x.sandboxId === id && x.alive);
      if (!m) return false;
      return m.kill();
    },
    getInfo: async (id: string) => {
      if (fail.getInfo) throw fail.getInfo;
      return infoOf(there(id));
    },
  };
  const Template = {
    getInfo: async (name: string) => {
      calls.push("image");
      if (fail.template) throw fail.template;
      if (!images.has(name)) throw new e2b.TemplateNotFoundError("not found");
      return { defaultBuild: {} };
    },
  };
  return {
    library: { Sandbox, Template } as unknown as Library,
    machines, calls, fail, images, ghosts,
    alive: () => machines.filter((m) => m.alive),
    remove: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}
