import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { expect } from "vitest";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { loadChallenge } from "../src/challenges.js";
import { FsStore } from "../src/store/FsStore.js";
import { noAssistant, testSandbox } from "./helpers.js";

/**
 * An attempt on one challenge, played over the API in its own sandbox: change files in the
 * workspace, run the tests for a score, put everything back. For tests that need Docker.
 */
export function scoredRuns(challengeId: string) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-runs-")));
  const sandbox = testSandbox();
  // No bugs: the starting repository is the solution, so every test passes to begin with.
  const deps: Deps = { sandbox, store: new FsStore(root), assistant: noAssistant(), bugDraw: { bugIds: [] } };
  let server: http.Server;
  let base = "";

  const h = {
    root,
    sandbox,
    deps,
    /** The attempt in use. */
    id: "",

    async open(): Promise<void> {
      server = createApp(deps).listen(0, "127.0.0.1");
      await new Promise((r) => server.once("listening", r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      h.id = await h.start();
    },
    async close(): Promise<void> {
      server?.close();
      await sandbox.cleanupOrphans();
      fs.rmSync(root, { recursive: true, force: true });
    },
    async start(): Promise<string> {
      const res = await fetch(`${base}/api/attempts`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challengeId }),
      });
      const body: any = await res.json();
      expect(res.status, JSON.stringify(body)).toBe(201);
      return body.id;
    },
    async run(): Promise<any> {
      const text = await (await fetch(`${base}/api/attempts/${h.id}/test-runs`, { method: "POST" })).text();
      const events = text.trim().split("\n\n").map((b) => {
        const [e, d] = b.split("\n");
        return { event: e.replace("event: ", ""), data: JSON.parse(d.replace("data: ", "")) };
      });
      const output = events.filter((e) => e.event === "output").map((e) => e.data.chunk ?? e.data).join("");
      return { ...events.find((e) => e.event === "result")!.data, output };
    },
    names: (r: any): string[] => r.tests.map((t: any) => t.name).sort(),
    failed: (r: any): string[] => r.tests.filter((t: any) => t.status === "failed").map((t: any) => t.name),
    write(p: string, text: string): void {
      const file = path.join(root, h.id, "workspace", p);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    },
    edit(p: string, from: string, to: string): void {
      const before = fs.readFileSync(path.join(root, h.id, "baseline", p), "utf8");
      expect(before).toContain(from);
      h.write(p, before.replace(from, to));
    },
    /** Undo one of the bugs drawn for the attempt. Returns its id. */
    async fixOneBug(): Promise<string> {
      const { bugIds } = (await deps.store.get(h.id))!;
      const patch = path.join(loadChallenge(challengeId)!.dir, "bugs", bugIds[0], "patch.diff");
      execFileSync("git", ["apply", "-R", "--whitespace=nowarn", patch], {
        cwd: path.join(root, h.id, "workspace"), env: { ...process.env, GIT_CEILING_DIRECTORIES: path.join(root, h.id) },
      });
      return bugIds[0];
    },
    /** Put the workspace back as it started. The folder itself stays: the attempt's sandbox has it mounted. */
    reset(): void {
      const ws = path.join(root, h.id, "workspace");
      for (const entry of fs.readdirSync(ws)) fs.rmSync(path.join(ws, entry), { recursive: true, force: true });
      fs.cpSync(path.join(root, h.id, "baseline"), ws, { recursive: true });
      execFileSync("chmod", ["-R", "u+w", ws]);
    },
  };
  return h;
}
