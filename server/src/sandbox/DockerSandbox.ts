import { spawn } from "node:child_process";
import type { Availability, ExecOptions, ExecResult, RunSpec, Sandbox, SandboxSpec, SandboxState } from "./Sandbox.js";

export interface DockerSandboxOptions {
  image: string;
  /** "key=value" label put on every container; cleanup removes by this label only. */
  label: string;
  containerPrefix: string;
  /** Image version the server requires (label lab.image.version). */
  imageVersion: number;
  cpus?: string;
  memory?: string;
  pidsLimit?: number;
}

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Run the docker CLI with an argument array (never a shell string). */
function docker(args: string[], timeoutMs = 60_000): Promise<Run> {
  return new Promise((resolve) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: stderr + String(e) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

const ID_RE = /^[a-z0-9]{6,40}$/;

/**
 * Kill every process in the container except init (PID 1), the keep-alive
 * process (init's first child) and this shell. `kill -9 -1` is not usable: it
 * also kills the keep-alive process, which stops the container.
 */
const KILL_ALL = `keep=$(cut -d' ' -f1 /proc/1/task/1/children 2>/dev/null)
for round in 1 2 3; do
  for d in /proc/[0-9]*; do
    p=\${d#/proc/}
    [ "$p" = 1 ] || [ "$p" = "$keep" ] || [ "$p" = "$$" ] || kill -9 "$p" 2>/dev/null
  done
done
true`;

export class DockerSandbox implements Sandbox {
  constructor(private readonly opts: DockerSandboxOptions) {}

  private name(attemptId: string): string {
    if (!ID_RE.test(attemptId)) throw new Error(`invalid attempt id: ${attemptId}`);
    return `${this.opts.containerPrefix}${attemptId}`;
  }

  async available(): Promise<Availability> {
    const info = await docker(["info", "--format", "{{.ServerVersion}}"], 10_000);
    const engine = info.code === 0 && info.stdout.trim() !== "";
    if (!engine) return { engine: false, image: "missing" };
    const img = await docker(["image", "inspect", "--format", '{{index .Config.Labels "lab.image.version"}}', this.opts.image], 10_000);
    if (img.code !== 0) return { engine: true, image: "missing" };
    return { engine: true, image: Number(img.stdout.trim()) >= this.opts.imageVersion ? "current" : "outdated" };
  }

  /** Flags shared by attempt containers and one-off run containers. */
  private limits(): string[] {
    const uid = process.getuid?.() ?? 1000;
    const gid = process.getgid?.() ?? 1000;
    const memory = this.opts.memory ?? "2g";
    return [
      "--init",
      "--label", this.opts.label,
      "--network", "none",
      "--cpus", this.opts.cpus ?? "2",
      "--memory", memory,
      "--memory-swap", memory, // no swap beyond the memory limit
      "--pids-limit", String(this.opts.pidsLimit ?? 512),
      "--user", `${uid}:${gid}`,
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges",
      "--tmpfs", "/home/sandbox:rw,mode=1777,size=256m",
      "-e", "HOME=/home/sandbox",
      "-w", "/workspace",
    ];
  }

  async depsReady(volume: string, lockHash: string): Promise<boolean> {
    const r = await docker(["volume", "inspect", "-f", '{{index .Labels "lab.lockhash"}}', volume], 10_000);
    return r.code === 0 && r.stdout.trim() === lockHash;
  }

  async start(spec: SandboxSpec): Promise<void> {
    const args = [
      "run", "-d", "--name", this.name(spec.attemptId),
      ...this.limits(),
      "-v", `${spec.workspaceDir}:/workspace`,
      ...spec.deps.flatMap((d) => ["-v", `${d.volume}:${d.target}:ro`]),
      this.opts.image,
      "sleep", "infinity",
    ];
    const r = await docker(args);
    if (r.code !== 0) throw new Error(`could not start sandbox: ${r.stderr.trim() || r.stdout.trim()}`);
  }

  runOnce(spec: RunSpec, cmd: string[], opts: ExecOptions = {}): Promise<ExecResult> {
    if (!/^[a-z0-9]{1,20}$/.test(spec.runId)) throw new Error(`invalid run id: ${spec.runId}`);
    const name = `${this.name(spec.attemptId)}-run-${spec.runId}`;
    return new Promise((resolve) => {
      const child = spawn(
        "docker",
        [
          "run", "--rm", "--name", name,
          ...this.limits(),
          "-v", `${spec.workDir}:/workspace`,
          "-v", `${spec.outDir}:/out`,
          ...spec.deps.flatMap((d) => ["-v", `${d.volume}:${d.target}:ro`]),
          this.opts.image,
          ...cmd,
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      let output = "";
      let timedOut = false;
      const onData = (d: Buffer) => {
        const s = d.toString("utf8");
        output += s;
        opts.onOutput?.(s);
      };
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);
      const timer = opts.timeoutMs
        ? setTimeout(() => {
            timedOut = true;
            // Removing the container stops everything in it, whatever state it is in.
            void docker(["rm", "-f", name], 30_000).finally(() => child.kill("SIGKILL"));
          }, opts.timeoutMs)
        : null;
      const done = (exitCode: number | null, extra = "") => {
        if (timer) clearTimeout(timer);
        // --rm normally removes it; this covers a client that died first.
        void docker(["rm", "-f", name], 30_000).finally(() =>
          resolve({ exitCode: timedOut ? null : exitCode, timedOut, output: output + extra }),
        );
      };
      child.on("error", (e) => done(null, String(e)));
      child.on("close", (code) => done(code));
    });
  }

  shell(attemptId: string): { file: string; args: string[] } {
    return {
      file: "docker",
      args: ["exec", "-it", "-e", "TERM=xterm-256color", this.name(attemptId), "bash", "--rcfile", "/etc/lab/bashrc", "-i"],
    };
  }

  async ensure(spec: SandboxSpec): Promise<void> {
    if ((await this.status(spec.attemptId)) === "running") return;
    await this.stop(spec.attemptId); // clear a stopped container with the same name
    await this.start(spec);
  }

  async status(attemptId: string): Promise<SandboxState> {
    const r = await docker(["inspect", "--format", "{{.State.Running}}", this.name(attemptId)], 10_000);
    return r.code === 0 && r.stdout.trim() === "true" ? "running" : "missing";
  }

  exec(attemptId: string, cmd: string[], opts: ExecOptions = {}): Promise<ExecResult> {
    const name = this.name(attemptId);
    return new Promise((resolve) => {
      const child = spawn("docker", ["exec", name, ...cmd], { stdio: ["ignore", "pipe", "pipe"] });
      let output = "";
      let timedOut = false;
      const onData = (d: Buffer) => {
        const s = d.toString("utf8");
        output += s;
        opts.onOutput?.(s);
      };
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);
      const timer = opts.timeoutMs
        ? setTimeout(() => {
            timedOut = true;
            // Kill what the command started, then drop the host-side client.
            void this.killAll(attemptId).finally(() => child.kill("SIGKILL"));
          }, opts.timeoutMs)
        : null;
      child.on("error", (e) => {
        if (timer) clearTimeout(timer);
        resolve({ exitCode: null, timedOut, output: output + String(e) });
      });
      child.on("close", (code) => {
        if (timer) clearTimeout(timer);
        resolve({ exitCode: timedOut ? null : code, timedOut, output });
      });
    });
  }

  /** Stop what a timed-out exec started; the sandbox itself keeps running. */
  private async killAll(attemptId: string): Promise<void> {
    const name = this.name(attemptId);
    const r = await docker(["exec", name, "sh", "-c", KILL_ALL], 15_000);
    // At the process limit `docker exec` itself cannot start, so the kill never
    // runs. Restart the container instead: files live on the host, nothing is lost.
    if (r.code !== 0) await docker(["restart", "-t", "0", name], 30_000);
  }

  async stop(attemptId: string): Promise<void> {
    await docker(["rm", "-f", this.name(attemptId)]);
  }

  async cleanupOrphans(): Promise<number> {
    const r = await docker(["ps", "-aq", "--filter", `label=${this.opts.label}`]);
    const ids = r.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
    if (ids.length) await docker(["rm", "-f", ...ids]);
    return ids.length;
  }
}
