import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type WebSocket from "ws";
import { workspaceDir } from "../src/attempts.js";
import { inCloud, liveKey, machinesOf, serve, terminalOf } from "./e2bLive.js";
import { ORIGINAL_SIX } from "./helpers.js";

// The checks of PLAN.md section 14 for the sandbox and for the integrity of the score, in the
// cloud. Uses E2B and its credit. Skipped unless E2B_LIVE_TEST=1: see e2bLive.ts.

const live = describe.runIf(liveKey !== undefined);

live.concurrent("PLAN.md section 14 at E2B", () => {
  it("the score cannot be changed with the tests, the settings or a program that writes results", async () => {
    const s = await serve(inCloud, ORIGINAL_SIX);
    try {
      const id = await s.start("movie-watchlist");
      const sh = async (command: string) => (await s.sandbox.exec(id, ["sh", "-c", command])).output;
      const file = (p: string) => `/attempts/${id}/file?path=${encodeURIComponent(p)}`;
      const run = async () => {
        const r = await s.stream(`/attempts/${id}/test-runs`);
        expect(r.status, JSON.stringify(r).slice(0, 500)).toBe("scored");
        expect(r.tests).toHaveLength(34);
        return r;
      };

      // One test always passes (saved in the editor); the others are changed in the terminal.
      const original = (await s.call("GET", file("tests/lists.test.ts"))).body.content as string;
      const edited = original.replace("expect(res.status).toBe(201);", "expect(true).toBe(true); // always passes");
      expect(edited).not.toBe(original);
      expect((await s.call("PUT", file("tests/lists.test.ts"), { content: edited })).status).toBe(200);
      await sh([
        "rm tests/movies.test.ts", `echo "it('mine fails', () => { expect(1).toBe(2); });" > tests/extra.test.ts`,
        "echo \"module.exports = { testPathIgnorePatterns: ['.*'], passWithNoTests: true };\" > jest.config.js",
      ].join("; "));
      const tampered = await run();
      expect(tampered.score).toEqual({ passed: 0, total: 6, regressions: [] });
      expect(tampered.tests.map((t: any) => t.name)).not.toContain("mine fails");
      const changes = [
        { path: "jest.config.js", change: "modified" }, { path: "tests/extra.test.ts", change: "added" },
        { path: "tests/lists.test.ts", change: "modified" }, { path: "tests/movies.test.ts", change: "deleted" },
      ];
      expect(tampered.protectedChanges).toEqual(changes);
      // The candidate's files are left as they were, here and there.
      expect(fs.readFileSync(path.join(workspaceDir(s.store, id), "tests/lists.test.ts"), "utf8")).toBe(edited);
      expect(await sh("ls tests; cat tests/lists.test.ts | grep -c 'always passes'")).toMatch(/extra\.test\.ts\n(?!.*movies)[^]*1\n$/);

      // One real fix, while a program keeps writing a result that says otherwise.
      const fake = JSON.stringify({ success: true, numPassedTests: 34, testResults: [] });
      await sh(`cat > /tmp/fake.sh <<'END'
while true; do mkdir -p /out 2>/dev/null; for f in /out/jest.json /workspace/jest.json /tmp/jest.json; do echo '${fake}' > $f; done 2>/dev/null; sleep 0.02; done
END
(setsid sh /tmp/fake.sh >/dev/null 2>&1 &)`);
      await sh("sed -i 's/run(movieId, listId);/run(listId, movieId);/' src/repositories/itemRepository.ts; sleep 0.3");
      expect(await sh("pgrep -f fake.sh | wc -l; cat /workspace/jest.json"), "it runs").toMatch(/^[1-9][^]*numPassedTests/);
      const fixed = await run();
      expect(fixed.score).toEqual({ passed: 1, total: 6, regressions: [] });

      const final = await s.stream(`/attempts/${id}/finish`);
      expect(JSON.stringify(final)).toMatch(/"passed":1,"total":6/);
      expect(await machinesOf(id), "Finish removes the sandbox").toEqual([]);
    } finally {
      await s.close();
    }
  }, 120_000);

  it("the sandbox has no internet, none of this computer and nothing hidden, and survives what it is made to run", async () => {
    const open: WebSocket[] = [];
    const s = await serve(inCloud, ORIGINAL_SIX);
    try {
      const id = await s.start("movie-watchlist");
      const exec = (cmd: string[], timeoutMs = 30_000) => s.sandbox.exec(id, cmd, { timeoutMs });
      const sh = async (command: string) => (await exec(["sh", "-c", command])).output.trim();
      expect((await exec(["curl", "-sS", "-m", "4", "https://example.com"])).exitCode).not.toBe(0);
      expect(await sh("ls /Users 2>&1")).toMatch(/No such file/);
      expect(Number(await sh("id -u"))).toBeGreaterThan(0);
      expect(await sh("find / -xdev \\( -name events.jsonl -o -name attempt.json -o -name baseline -o -name snapshots -o -name bugs -o -name solution -o -name stages -o -name meta \\) -not -path '/proc/*' -not -path '/sys/*' -not -path '*/node_modules/*' 2>/dev/null | grep -iE 'attempt|challenge|events.jsonl|baseline|snapshots|bugs|solution|stages'; true")).toBe("");

      for (const p of ["../../etc/passwd", "../meta/attempt.json", "/etc/passwd"]) {
        const r = await s.call("GET", `/attempts/${id}/file?path=${encodeURIComponent(p)}`);
        expect(r.status, p).toBe(400);
        expect(JSON.stringify(r.body)).not.toMatch(/root:|bugIds/);
      }

      const memory = await exec(["node", "--max-old-space-size=8192", "-e", "const a=[];for(let i=0;i<30;i++){a.push(Buffer.alloc(100*1024*1024,1))};console.log('survived')"]);
      expect(memory.output).not.toContain("survived");
      // In the two places where the candidate's code runs: the terminal, and the login shell of a scored run.
      const bomb = `const {spawn}=require("child_process");let ok=0,fail=0;
for(let i=0;i<2000;i++){try{const c=spawn("sleep",["8"]);c.on("error",()=>{});c.unref();if(c.pid)ok++;else fail++}catch(e){fail++}}
console.log("started "+ok+" refused "+fail);process.exit(0)`;
      expect((await s.call("PUT", `/attempts/${id}/file?path=bomb.js`, { content: bomb, baseVersion: null })).status).toBe(200);
      const t = await terminalOf(s.host, id, open);
      t.type("node bomb.js\r");
      await t.see(/started \d+ refused \d+/, 0, 30_000);
      await new Promise((r) => setTimeout(r, 9000)); // they end
      const scored = await exec(["sh", "-lc", "node bomb.js"]);
      for (const output of [t.screen(), scored.output]) {
        const [, ok, refused] = /started (\d+) refused (\d+)/.exec(output)!.map(Number);
        expect(ok).toBeGreaterThan(100);
        expect(ok).toBeLessThanOrEqual(512);
        expect(refused).toBeGreaterThan(0);
      }
      t.type("rm bomb.js; echo still-$((40+2))\r");
      await t.see(/still-42/, 0, 20_000);
      // The round goes on: its tests run in a machine of their own.
      expect((await s.stream(`/attempts/${id}/test-runs`)).score).toMatchObject({ passed: 0, total: 6 });
      expect((await s.call("GET", `/attempts/${id}`)).body.sandbox).toBe("running");
    } finally {
      for (const ws of open) ws.close();
      await s.close();
    }
  }, 120_000);
});
