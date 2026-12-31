import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { workspaceDir } from "../src/attempts.js";
import { machinesOf, terminalOf } from "./e2bLive.js";
import { ORIGINAL_SIX } from "./helpers.js";
import { bothLive, hostedServer } from "./hostedLive.js";
import { URL_, type Browser } from "./people.js";

// The checks of PLAN.md section 14 for the sandbox and for the integrity of the score, in hosted
// mode: real database, real E2B, and two accounts. The second one is the attacker, and the first one's
// open round must stay as it is. `NEON_LIVE_TEST=1 E2B_LIVE_TEST=1 npx vitest run e2bIntegrity` in server/.

const live = describe.runIf(bothLive);

live("PLAN.md section 14 in hosted mode", () => {
  let hosted: Awaited<ReturnType<typeof hostedServer>>;
  let victim: Browser, attacker: Browser, theirs: string;
  const MINE = "only the first account may read this\n";
  beforeAll(async () => {
    hosted = await hostedServer({ bugDraw: { bugIds: ORIGINAL_SIX } });
    [victim, attacker] = [await hosted.signedIn(1), await hosted.signedIn(2)];
    theirs = await hosted.start(victim, "movie-watchlist");
    expect((await victim.go(`/api/attempts/${theirs}/file?path=notes.md`, { content: MINE }, {}, "PUT")).status).toBe(200);
  }, 60_000);
  afterAll(() => hosted?.close(), 30_000);

  /** The attacker's own round, over the API. */
  const attack = () => ({
    host: hosted.host, store: hosted.deps.store, sandbox: hosted.deps.sandbox,
    start: () => hosted.start(attacker, "movie-watchlist"),
    stream: (url: string) => hosted.stream(attacker, url),
    async call(method: string, url: string, body?: unknown): Promise<{ status: number; body: any }> {
      const res = await attacker.go(`/api${url}`, body, {}, method);
      return { status: res.status, body: await res.json() };
    },
  });

describe.concurrent("the attacker", () => {
  it("the score cannot be changed with the tests, the settings or a program that writes results", async () => {
    const s = attack();
    const id = await s.start();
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
  }, 120_000);

  it("the sandbox has no internet, none of this computer and nothing hidden, and survives what it is made to run", async ({ onTestFinished }) => {
    const open: WebSocket[] = [];
    onTestFinished(() => { for (const ws of open) ws.close(); });
    const s = attack();
    const id = await s.start();
    const exec = (cmd: string[], timeoutMs = 30_000) => s.sandbox.exec(id, cmd, { timeoutMs });
    const sh = async (command: string) => (await exec(["sh", "-c", command])).output.trim();
    expect((await exec(["curl", "-sS", "-m", "4", "https://example.com"])).exitCode).not.toBe(0);
    expect(await sh("ls /Users 2>&1")).toMatch(/No such file/);
    expect(Number(await sh("id -u"))).toBeGreaterThan(0);
    expect(await sh("find / -xdev \\( -name events.jsonl -o -name attempt.json -o -name baseline -o -name snapshots -o -name bugs -o -name solution -o -name stages -o -name meta \\) -not -path '/proc/*' -not -path '/sys/*' -not -path '*/node_modules/*' 2>/dev/null | grep -iE 'attempt|challenge|events.jsonl|baseline|snapshots|bugs|solution|stages'; true")).toBe("");

    for (const p of ["../../etc/passwd", "../meta/attempt.json", "/etc/passwd", `../../${theirs}/workspace/notes.md`, `/workspace/../${theirs}/workspace/notes.md`]) {
      const r = await s.call("GET", `/attempts/${id}/file?path=${encodeURIComponent(p)}`);
      expect(r.status, p).toBe(400);
      expect(JSON.stringify(r.body)).not.toMatch(/root:|bugIds|first account/);
    }

    const memory = await exec(["node", "--max-old-space-size=8192", "-e", "const a=[];for(let i=0;i<30;i++){a.push(Buffer.alloc(100*1024*1024,1))};console.log('survived')"]);
    expect(memory.output).not.toContain("survived");
    // In the two places where the candidate's code runs: the terminal, and the login shell of a scored run.
    const bomb = `const {spawn}=require("child_process");let ok=0,fail=0;
for(let i=0;i<2000;i++){try{const c=spawn("sleep",["8"]);c.on("error",()=>{});c.unref();if(c.pid)ok++;else fail++}catch(e){fail++}}
console.log("started "+ok+" refused "+fail);process.exit(0)`;
    expect((await s.call("PUT", `/attempts/${id}/file?path=bomb.js`, { content: bomb, baseVersion: null })).status).toBe(200);
    const t = await terminalOf(s.host, id, open, 80, 24, { origin: URL_, headers: { cookie: attacker.cookie } });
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
  }, 120_000);

  it("cannot reach the other account's round, from the page, the terminal or the internet", async () => {
    const s = attack();
    const id = await s.start();
    const [machine] = await machinesOf(theirs);
    expect(machine).toBeTruthy();
    const at = `/attempts/${theirs}`;
    for (const [method, url, body] of [
      ["GET", at], ["GET", `${at}/tree`], ["GET", `${at}/file?path=notes.md`], ["PUT", `${at}/file?path=notes.md`, { content: "changed" }],
      ["POST", `${at}/test-runs`, {}], ["POST", `${at}/events`, { type: "focus" }], ["POST", `${at}/finish`, {}], ["DELETE", at, {}],
      ["GET", `${at}/report`], ["GET", `${at}/replay`],
    ] as const) expect([method, url, await s.call(method, url, body)]).toEqual([method, url, { status: 404, body: { error: "attempt not found" } }]);
    expect(JSON.stringify(await s.call("GET", "/attempts"))).not.toContain(theirs);

    const said = await new Promise<string>((resolve) => {
      let text = "";
      const ws = new WebSocket(`ws://${s.host}/api${at}/terminal?cols=80&rows=24`, { origin: URL_, headers: { cookie: attacker.cookie } });
      ws.on("message", (d) => { text += d.toString(); });
      ws.on("error", () => {});
      ws.on("close", () => resolve(text));
    });
    expect(said).toContain("attempt not found");

    // From the attacker's sandbox to the other one, and from outside without its token.
    const address = `https://49983-${machine}.e2b.app/files?path=/workspace/notes.md&username=candidate`;
    const inside = await s.sandbox.exec(id, ["curl", "-sS", "-m", "4", address], { timeoutMs: 15_000 });
    expect(inside.exitCode).not.toBe(0);
    const outside = await fetch(address);
    expect(outside.status).toBeGreaterThanOrEqual(400);
    expect(inside.output + (await outside.text())).not.toContain("first account");
  }, 60_000);
});

  it("the other account's round is as it was, after all of it", async () => {
    const at = `/api/attempts/${theirs}`;
    expect(await (await victim.go(at)).json()).toMatchObject({ status: "active", sandbox: "running" });
    expect((await (await victim.go(`${at}/file?path=notes.md`)).json() as any).content).toBe(MINE);
    expect((await hosted.stream(victim, `/attempts/${theirs}/test-runs`)).score).toEqual({ passed: 0, total: 6, regressions: [] });
  }, 60_000);
});
