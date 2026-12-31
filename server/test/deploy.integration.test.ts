import { execFile, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ROOT } from "../src/config.js";

// deploy/server.sh with real containers of a tiny stand-in for the server, and a stand-in for AWS.

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const engine = (() => {
  try {
    docker("image", "inspect", "node:22-bookworm-slim");
    return true;
  } catch {
    return false;
  }
})();

const NAME = `rehearse-try-${process.pid}`;
const PORT = 20000 + (process.pid % 20000);
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-deploy-")));

/** Answers with its version and one of its settings. */
const SERVER = `
const http = require("node:http");
if (process.env.VERSION === "crash" || process.env.LIMIT === "wrong") process.exit(1);
process.on("SIGTERM", () => { console.log("goodbye"); process.exit(0); });
if (process.env.VERSION === "hang") setInterval(() => {}, 1000);
else http.createServer((q, r) => r.end(process.env.VERSION + " " + process.env.LIMIT)).listen(4310, "0.0.0.0");
`;

const settings = (limit: string) => fs.writeFileSync(path.join(tmp, "parameters"), `/rehearse/LIMIT\t${limit}\n/rehearse/SECRET\ta=b $c "d"\n`);
const run = (...args: string[]) => new Promise<{ code: number; out: string }>((resolve) => {
  execFile("bash", [path.join(ROOT, "deploy/server.sh"), ...args], { env: { ...process.env, REHEARSE_TRY: path.join(tmp, "try.sh") } }, (e, out, err) =>
    resolve({ code: e ? Number(e.code ?? 1) : 0, out: out + err }));
});
const answer = async () => (await fetch(`http://127.0.0.1:${PORT}/api/health/live`)).text();
const containers = () => docker("ps", "-a", "--filter", `name=${NAME}`, "--format", "{{.Names}} {{.State}}").split("\n").filter(Boolean).sort();
const image = (version: string) => `${NAME}:${version}`;
const clean = () => {
  for (const suffix of ["", "-old", "-previous"]) {
    try { docker("rm", "-f", NAME + suffix); } catch { /* it was not there */ }
  }
};

describe.skipIf(!engine)("changing the version on the server", { timeout: 60_000 }, () => {
  beforeAll(() => {
    const dir = path.join(tmp, "image");
    fs.mkdirSync(path.join(dir, "node_modules/tsx"), { recursive: true });
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "node_modules/tsx/index.js"), "");
    fs.writeFileSync(path.join(dir, "server.js"), SERVER);
    fs.writeFileSync(path.join(dir, "src/prepare.ts"), `if (process.env.VERSION === "tables") process.exit(1);\nconsole.log("prepared");\n`);
    fs.writeFileSync(path.join(dir, "Dockerfile"), `FROM node:22-bookworm-slim\nARG V\nENV VERSION=$V\nWORKDIR /app\nCOPY . .\nUSER node\nCMD ["node", "server.js"]\n`);
    for (const v of ["one", "two", "crash", "hang", "tables"]) docker("build", "-q", "-t", image(v), "--build-arg", `V=${v}`, dir);
    fs.writeFileSync(path.join(tmp, "try.sh"), [
      `NAME=${NAME}`, `PORT=${PORT}`, `FOLDER='${tmp}'`, `IMAGE_RULE='^${NAME}:[a-z]+$'`, "PATIENCE=5", "AWS_REGION=nowhere", "CLEAN=", "LOGS='--log-driver json-file'",
      `newest() { cat '${tmp}/newest'; }`,
      `aws() { if [ "$1" = ssm ]; then cat '${tmp}/parameters'; else echo "$*" >> '${tmp}/aws'; fi; }`,
    ].join("\n"));
  }, 60_000);
  beforeEach(() => {
    clean();
    settings("5");
    for (const f of ["tried", "newest"]) fs.rmSync(path.join(tmp, f), { force: true });
  });
  afterAll(() => {
    clean();
    for (const v of ["one", "two", "crash", "hang", "tables"]) {
      try { docker("rmi", "-f", image(v)); } catch { /* it was not built */ }
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("starts the first version, changes to the next one, and goes back", async () => {
    expect((await run("version", image("one"))).code).toBe(0);
    expect(await answer()).toBe("one 5");
    const { code, out } = await run("version", image("two"));
    expect([code, out]).toEqual([0, expect.stringContaining(`Online: ${image("two")}`)]);
    expect(await answer()).toBe("two 5");
    expect(containers()).toEqual([`${NAME} running`, `${NAME}-previous exited`]);
    expect(docker("logs", `${NAME}-previous`), "it was asked to stop").toContain("goodbye");
    expect(docker("inspect", "-f", "{{.HostConfig.RestartPolicy.Name}}", NAME)).toBe("unless-stopped");

    expect((await run("back")).code).toBe(0);
    expect(await answer()).toBe("one 5");
    expect((await run("status")).out).toMatch(/Now: +\S+:one, and it answers\n.*Before: +\S+:two/);
  });

  it.each([
    ["stops at once", "crash", "stopped right after its start"],
    ["never answers", "hang", "did not answer for 5 seconds"],
  ])("a version that %s: the old one answers again by itself", async (_what, version, reason) => {
    await run("version", image("one"));
    const { code, out } = await run("version", image(version));
    expect(code).toBe(1);
    expect(out).toContain(reason);
    expect(out).toContain("The version before is online again.");
    expect(await answer()).toBe("one 5");
    expect(containers()).toEqual([`${NAME} running`]);
    expect(docker("inspect", "-f", "{{.HostConfig.RestartPolicy.Name}}", NAME), "also after a restart of the server").toBe("unless-stopped");
  });

  it("when the tables cannot be prepared, the old version is not even stopped", async () => {
    await run("version", image("one"));
    const started = docker("inspect", "-f", "{{.State.StartedAt}}", NAME);
    const { code, out } = await run("version", image("tables"));
    expect([code, out]).toEqual([1, expect.stringContaining("Nothing was changed.")]);
    expect(docker("inspect", "-f", "{{.State.StartedAt}}", NAME)).toBe(started);
  });

  it("a restart reads the settings again, and settings that stop the start are taken back", async () => {
    await run("version", image("one"));
    await run("version", image("two"));
    settings("7");
    expect((await run("restart")).code).toBe(0);
    expect(await answer()).toBe("two 7");
    expect(containers(), "going back is still possible").toEqual([`${NAME} running`, `${NAME}-previous exited`]);
    settings("wrong");
    expect((await run("restart")).code).toBe(1);
    expect(await answer()).toBe("two 7");
  });

  it("a change that is cut off is taken back by the next check", async () => {
    await run("version", image("one"));
    const child = spawn("bash", [path.join(ROOT, "deploy/server.sh"), "version", image("hang")], { env: { ...process.env, REHEARSE_TRY: path.join(tmp, "try.sh") }, stdio: "ignore" });
    const over = new Promise((r) => child.once("exit", r));
    await expect.poll(() => containers().join(), { timeout: 20_000 }).toContain(`${NAME} running`);
    await expect.poll(() => containers().join(), { timeout: 20_000 }).toMatch(/-old exited/);
    child.kill("SIGKILL");
    await over;
    await run("check");
    expect(await answer()).toBe("one 5");
    expect(containers()).toEqual([`${NAME} running`]);
  });

  describe("following the newest version", () => {
    const publish = (text: string) => fs.writeFileSync(path.join(tmp, "newest"), text);
    const started = () => docker("inspect", "-f", "{{.State.StartedAt}}", NAME);

    it("changes to it once, and does nothing while there is no other one", async () => {
      expect(await run("follow"), "GitHub does not answer").toMatchObject({ code: 0 });
      publish(image("one"));
      expect((await run("follow")).out).toContain(`Online: ${image("one")}`);
      const at = started();
      publish(`${NAME}@`); // an answer without a version in it
      await run("follow");
      publish(image("one"));
      expect(await run("follow")).toEqual({ code: 0, out: "" });
      expect(started()).toBe(at);
      publish(image("two"));
      await run("follow");
      expect(await answer()).toBe("two 5");
    });

    it("tries a broken one a single time, says so, and takes the next one", async () => {
      await run("version", image("one"));
      publish(image("crash"));
      expect(await run("follow")).toMatchObject({ code: 1, out: expect.stringContaining("The version before is online again.") });
      const at = started();
      expect(await run("follow")).toEqual({ code: 0, out: "" });
      expect([started(), await answer()]).toEqual([at, "one 5"]);
      expect((await run("status")).out).toMatch(/Newest: \S+:crash, which did not start/);
      publish(image("two"));
      await run("follow");
      expect(await answer()).toBe("two 5");
    });

    it("leaves alone what was taken back by hand", async () => {
      await run("version", image("one"));
      publish(image("two"));
      await run("follow");
      await run("back");
      await run("follow");
      expect(await answer()).toBe("one 5");
    });
  });

  it("refuses anything that is not a version of this project, and never shows a setting", async () => {
    const { code, out } = await run("version", "somebody/else:latest; id");
    expect([code, out]).toEqual([1, expect.stringContaining("Not a version of this project")]);
    const all = (await run("version", image("one"))).out;
    expect(all).not.toContain("a=b");
    expect(docker("exec", NAME, "printenv", "SECRET"), "special characters arrive as they are").toBe(`a=b $c "d"`);
    expect(fs.statSync(path.join(tmp, "settings")).mode & 0o777).toBe(0o600);
  });
});
