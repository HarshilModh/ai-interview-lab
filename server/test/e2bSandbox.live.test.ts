import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Sandbox as Machine } from "e2b";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workspaceDir } from "../src/attempts.js";
import { loadChallenge } from "../src/challenges.js";
import { inCloud, liveKey, machinesOf, serve } from "./e2bLive.js";

// Uses E2B and its credit. Skipped unless E2B_LIVE_TEST=1: see e2bLive.ts.

const live = describe.runIf(liveKey !== undefined);

live("one sandbox", () => {
  let s: Awaited<ReturnType<typeof serve>>;
  let id: string;
  const name = `test-${randomUUID()}`;
  const installation = () => name;
  beforeAll(async () => {
    s = await serve((store) => inCloud(store, { installation }), []);
    id = await s.start("movie-watchlist");
  }, 60_000);
  afterAll(async () => {
    await s?.close();
    expect(await machinesOf(id)).toEqual([]);
  }, 60_000);
  const sh = async (command: string, timeoutMs?: number) => s.sandbox.exec(id, ["sh", "-c", command], { timeoutMs });

  it("runs as the candidate, in the workspace, with the environment of the container", async () => {
    const r = await sh('id -un; pwd; echo "$HOME $CI $JAVA_HOME"; ls -A ~ | wc -l; exit 3');
    expect(r).toEqual({ exitCode: 3, timedOut: false, output: "sandbox\n/workspace\n/home/sandbox true /opt/java\n0\n" });
  });

  it("ends a command at its time limit", async () => {
    const started = Date.now();
    expect(await sh("echo begun; sleep 60", 2000)).toEqual({ exitCode: null, timedOut: true, output: "begun\n" });
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("reaches no internet, answers nobody without the token, and holds no key", async () => {
    const r = await sh([
      "curl -sS -m 4 https://example.com 2>&1 | head -c 200", "curl -sS -m 4 http://1.1.1.1 2>&1 | head -c 200",
    ].join("; "));
    expect(r.output).not.toMatch(/<html|<!doctype|<head/i);
    await sh("cd /tmp && (setsid python3 -m http.server 8123 >/dev/null 2>&1 &) ; sleep 1");
    expect((await sh("curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8123/")).output).toBe("200");
    const [machine] = await machinesOf(id);
    expect((await fetch(`https://8123-${machine}.e2b.app/`)).status).toBe(403);
    // With a pattern that does not find itself in the list of processes.
    expect((await sh("env | grep -i 'e2b_api\\|access.token'; cat /proc/*/environ 2>/dev/null | tr '\\0' '\\n' | grep -ic 'e2b_api_ke[y]'")).output.trim()).toBe("0");
    expect((await sh(`grep -rl '${liveKey!.slice(0, 12)}' /workspace/src /etc /home /tmp /var/lib/lab /run 2>/dev/null | wc -l`)).output.trim()).toBe("0");
  }, 40_000);

  it("holds no solution and none of the challenge's hidden files", async () => {
    const c = loadChallenge("movie-watchlist")!;
    const r = await sh("find / -xdev \\( -name patch.diff -o -name manifest.json -path '*meta*' -o -name solution -type d \\) -not -path '/proc/*' -not -path '*/node_modules/*' 2>/dev/null");
    expect(r.output).toBe("");
    expect(fs.existsSync(path.join(c.dir, "solution"))).toBe(true);
  });

  it("keeps the candidate from changing the packages or the files of the lab", async () => {
    const r = await sh("touch node_modules/express/x; echo x >> /etc/lab/bashrc; ln -s /etc/passwd /var/lib/lab/x");
    expect(r.output.match(/denied/gi)).toHaveLength(3);
    expect((await sh("ls /var/lib/lab")).output, "uploads are removed").toBe("");
  });

  it("is found again by a new server, which brings its files here", async () => {
    await sh("echo later > after-restart.txt");
    const again = inCloud(s.store, { installation });
    expect(await again.status(id)).toBe("running");
    await again.pull(id);
    expect(fs.readFileSync(path.join(workspaceDir(s.store, id), "after-restart.txt"), "utf8")).toBe("later\n");
    expect(await machinesOf(id)).toHaveLength(1);
  }, 30_000);

  it("is replaced when it is lost, with the files of the copy", async () => {
    const [old] = await machinesOf(id);
    await Machine.kill(old, { apiKey: liveKey });
    expect((await s.call("GET", `/attempts/${id}`)).body.sandbox).toBe("running");
    const now = await machinesOf(id);
    expect(now).toHaveLength(1);
    expect(now).not.toEqual([old]);
    expect((await sh("cat after-restart.txt")).output).toBe("later\n");
  }, 30_000);
});
