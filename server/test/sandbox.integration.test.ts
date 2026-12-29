import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IMAGE, dockerReady, rid, testSandbox, tmpSpec } from "./helpers.js";

describe.skipIf(!dockerReady)("DockerSandbox (needs Docker)", () => {
  const sandbox = testSandbox();
  const spec = tmpSpec();
  const sh = (script: string, timeoutMs = 60_000) => sandbox.exec(spec.attemptId, ["sh", "-c", script], { timeoutMs });

  beforeAll(async () => {
    await sandbox.start(spec);
  }, 60_000);
  afterAll(async () => {
    await sandbox.cleanupOrphans();
  }, 60_000);

  it("reports availability", async () => {
    expect(await sandbox.available()).toEqual({ engine: true, image: "current", todo: null });
  });

  it("starts a labelled container named for the attempt", async () => {
    expect(await sandbox.status(spec.attemptId)).toBe("running");
    const names = execFileSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8" });
    expect(names).toContain(spec.attemptId);
  });

  it("streams output incrementally and returns the exit code", async () => {
    const stamps: number[] = [];
    const r = await sandbox.exec(spec.attemptId, ["sh", "-c", "echo one; sleep 1; echo two; exit 3"], {
      onOutput: () => stamps.push(Date.now()),
    });
    expect(r.exitCode).toBe(3);
    expect(r.output).toBe("one\ntwo\n");
    expect(stamps.length).toBeGreaterThanOrEqual(2);
    expect(stamps[stamps.length - 1] - stamps[0]).toBeGreaterThan(500);
  });

  it("stops a command at the timeout and stays usable", async () => {
    const t0 = Date.now();
    const r = await sh("sleep 60", 1500);
    expect(r.timedOut).toBe(true);
    expect(r.exitCode).toBeNull();
    expect(Date.now() - t0).toBeLessThan(15_000);
    expect(await sandbox.status(spec.attemptId)).toBe("running");
    const next = await sh("echo still-here");
    expect(next.output.trim()).toBe("still-here");
    const left = await sh("ps -eo comm | grep -c '^sleep$' || true");
    expect(Number(left.output.trim())).toBeLessThanOrEqual(1); // only PID-1's child `sleep infinity`
  }, 30_000);

  it("has no network", async () => {
    const r = await sh("curl -sS -m 5 https://example.com");
    expect(r.exitCode).not.toBe(0);
  }, 30_000);

  it("allows loopback inside the sandbox", async () => {
    const r = await sh(
      `node -e "require('http').createServer((q,s)=>s.end('pong')).listen(8080)" & sleep 1; curl -sS -m 5 http://127.0.0.1:8080; kill %1`,
    );
    expect(r.output).toContain("pong");
  }, 30_000);

  it("does not expose host folders", async () => {
    expect((await sh("ls /Users")).exitCode).not.toBe(0);
    expect((await sh("ls /home")).output).not.toMatch(/harshil/);
    const mounts = (await sh("cat /proc/mounts")).output;
    expect(mounts).toContain(" /workspace ");
    expect(mounts).not.toContain("/Users/");
  });

  it("does not run as root and cannot gain privileges", async () => {
    expect((await sh("id -u")).output.trim()).not.toBe("0");
    expect((await sh("grep -E '^CapEff' /proc/self/status")).output).toMatch(/0000000000000000/);
  });

  it("shares workspace files with the host immediately, both ways", async () => {
    fs.writeFileSync(path.join(spec.workspaceDir, "from-host.txt"), "hello");
    expect((await sh("cat /workspace/from-host.txt")).output).toBe("hello");
    await sh("echo from-box > /workspace/from-box.txt");
    expect(fs.readFileSync(path.join(spec.workspaceDir, "from-box.txt"), "utf8").trim()).toBe("from-box");
  });

  it("kills a process that allocates 3 GB", async () => {
    const r = await sh(
      `node --max-old-space-size=8192 -e "const a=[];for(let i=0;i<30;i++){a.push(Buffer.alloc(100*1024*1024,1))};console.log('survived')"`,
    );
    expect(r.output).not.toContain("survived");
    expect(r.exitCode).not.toBe(0);
    expect(await sandbox.status(spec.attemptId)).toBe("running");
  }, 60_000);

  it("caps runaway process creation and can be replaced afterwards", async () => {
    const bomb = `const {spawn}=require("child_process");let ok=0,fail=0;
for(let i=0;i<2000;i++){try{const c=spawn("sleep",["30"]);c.on("error",()=>{});c.unref();if(c.pid)ok++;else fail++}catch(e){fail++}}
console.log(JSON.stringify({ok,fail}));process.exit(0)`;
    const r = await sandbox.exec(spec.attemptId, ["node", "-e", bomb], { timeoutMs: 30_000 });
    const { ok, fail } = JSON.parse(r.output.trim().split("\n").pop()!);
    expect(ok).toBeGreaterThan(100);
    expect(ok).toBeLessThanOrEqual(512);
    expect(fail).toBeGreaterThan(0);
    // ~500 orphaned processes remain; replacing the sandbox must work even at the limit.
    await sandbox.stop(spec.attemptId);
    await sandbox.ensure(spec);
    expect(await sandbox.status(spec.attemptId)).toBe("running");
    expect((await sh("echo ok")).output.trim()).toBe("ok");
    expect(Number((await sh("ls -d /proc/[0-9]* | wc -l")).output.trim())).toBeLessThan(20);
  }, 90_000);

  it("recovers when the container has been removed", async () => {
    execFileSync("docker", ["rm", "-f", `${(sandbox as any).opts.containerPrefix}${spec.attemptId}`]);
    expect(await sandbox.status(spec.attemptId)).toBe("missing");
    await sandbox.ensure(spec);
    expect((await sh("cat /workspace/from-host.txt")).output).toBe("hello");
  }, 60_000);

  it("stop removes the container but keeps the files", async () => {
    await sandbox.stop(spec.attemptId);
    expect(await sandbox.status(spec.attemptId)).toBe("missing");
    expect(fs.existsSync(path.join(spec.workspaceDir, "from-host.txt"))).toBe(true);
  }, 30_000);
});

describe.skipIf(!dockerReady)("orphan cleanup (needs Docker)", () => {
  it("removes only containers with this sandbox's label", async () => {
    const a = testSandbox();
    const b = testSandbox();
    const sa = tmpSpec();
    const sb = tmpSpec();
    await a.start(sa);
    await b.start(sb);
    try {
      expect(await a.cleanupOrphans()).toBe(1);
      expect(await a.status(sa.attemptId)).toBe("missing");
      expect(await b.status(sb.attemptId)).toBe("running");
    } finally {
      await b.cleanupOrphans();
    }
  }, 60_000);
});

describe.skipIf(!dockerReady)("Python in the sandbox (needs Docker)", () => {
  const sandbox = testSandbox();
  // A dependency volume holding a virtual environment, as setup makes for a Python
  // challenge (built here without pip, so the test needs no network).
  const volume = `labtest-venv-${rid(4)}`;
  const spec = tmpSpec([{ volume, target: "/opt/venv", runtime: "python", hash: "" }]);
  const run = (cmd: string[]) => sandbox.exec(spec.attemptId, cmd, { timeoutMs: 30_000 });
  /** A command in the candidate's terminal shell, with the session-log markers removed. */
  const terminal = async (script: string) =>
    (await run(["bash", "--rcfile", "/etc/lab/bashrc", "-ic", script])).output.replace(/\x1b\]697;[^\x07]*\x07/g, "");

  beforeAll(async () => {
    execFileSync("docker", ["volume", "create", "--label", "ai-interview-lab-test=1", volume]);
    execFileSync("docker", ["run", "--rm", "--user", "root", "-v", `${volume}:/opt/venv`, IMAGE, "python3", "-m", "venv", "--without-pip", "/opt/venv"]);
    fs.writeFileSync(path.join(spec.workspaceDir, "greet.py"), "def hello():\n    return 'hi'\n");
    await sandbox.start(spec);
  }, 120_000);
  afterAll(async () => {
    await sandbox.cleanupOrphans();
    execFileSync("docker", ["volume", "rm", "-f", volume]);
  }, 60_000);

  it("the terminal runs the challenge's virtual environment", async () => {
    const out = await terminal("command -v python; python -c 'import sys; print(sys.prefix)'");
    expect(out).toContain("/opt/venv/bin/python");
    expect(out).toContain("\n/opt/venv");
  });

  it("a scored run's login shell reaches it by its full path", async () => {
    const r = await run(["sh", "-lc", "/opt/venv/bin/python -c 'import greet; print(greet.hello())'"]);
    expect(r.exitCode).toBe(0);
    expect(r.output.trim()).toBe("hi");
  });

  it("writes no compiled files into the workspace", async () => {
    await run(["sh", "-c", "cd /workspace && python3 -c 'import greet'"]);
    expect(fs.existsSync(path.join(spec.workspaceDir, "__pycache__"))).toBe(false);
  });

  it("the installed packages are read-only", async () => {
    const r = await run(["sh", "-c", "touch /opt/venv/lib/planted.py"]);
    expect(r.exitCode).not.toBe(0);
    expect(r.output).toMatch(/Read-only file system/);
  });

  it("has no network from Python either", async () => {
    const r = await run(["python3", "-c", "import urllib.request; urllib.request.urlopen('https://example.com', timeout=5)"]);
    expect(r.exitCode).not.toBe(0);
  });
});
