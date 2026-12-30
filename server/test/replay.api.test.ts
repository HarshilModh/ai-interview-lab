import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Deps } from "../src/attempts.js";
import { config } from "../src/config.js";
import { FsStore } from "../src/store/FsStore.js";
import { loadTemplates } from "../src/templates.js";
import { noAssistant, stubSandbox } from "./helpers.js";

/** Task 1.3: `GET /api/attempts/:id/replay` over HTTP. No Docker, no network. */

const servers: http.Server[] = [];
afterAll(() => servers.forEach((s) => s.close()));

async function serve() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-replay-")));
  const store = new FsStore(dir);
  const deps: Deps = { sandbox: stubSandbox(), store, assistant: noAssistant(), templates: loadTemplates(config.templatesDir), bugDraw: { seed: 1234 } };
  const server = createApp(deps).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = async (url: string) => {
    const res = await fetch(base + url);
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) };
  };
  const id = (await (await fetch(`${base}/api/attempts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ challengeId: "movie-watchlist" }),
  })).json()).id as string;
  return { store, get, id };
}

describe("GET /api/attempts/:id/replay", () => {
  it("is 404 for an attempt that does not exist", async () => {
    const { get } = await serve();
    expect((await get("/api/attempts/nope-not-here/replay")).status).toBe(404);
  });

  it("is refused while the attempt is active or finishing, with no events returned", async () => {
    const { store, get, id } = await serve();
    await store.appendEvent(id, "file-save", { path: "src/app.ts", bytes: 5, snapshot: "h1" });

    const active = await get(`/api/attempts/${id}/replay`);
    expect(active.status).toBe(409);
    expect(active.json).not.toHaveProperty("steps");
    expect(active.text).not.toContain("src/app.ts");

    await store.update(id, { status: "finishing" });
    const finishing = await get(`/api/attempts/${id}/replay`);
    expect(finishing.status).toBe(409);
    expect(finishing.text).not.toContain("src/app.ts");
  });

  it("returns the timeline of an ended attempt, the same each time it is read", async () => {
    const { store, get, id } = await serve();
    await store.appendEvent(id, "file-save", { path: "src/app.ts", bytes: 5, snapshot: "h1" });
    await store.appendEvent(id, "test-run", {
      run: 1, status: "scored", score: { passed: 2, total: 6, regressions: [] }, tests: [], changedFiles: [],
    });
    await store.update(id, { status: "ended", endedAt: new Date().toISOString(), outcome: "abandoned" });
    const events = await store.readEvents(id);

    const first = await get(`/api/attempts/${id}/replay`);
    expect(first.status).toBe(200);
    expect(first.json.migrated).toBe(false);
    expect(first.json.steps.map((s: { seq: number }) => s.seq)).toEqual(events.map((e) => e.seq));
    expect(first.json.steps.map((s: { kind: string }) => s.kind)).toEqual(["start", "save", "run"]);
    expect(first.json.steps[2].label).toBe("Test run: 2 of 6 passing");
    expect(first.text).not.toContain("h1"); // no snapshot hash in the timeline

    const second = await get(`/api/attempts/${id}/replay`);
    expect(second.text).toBe(first.text);
  });
});

/**
 * Task 2.2: the file reads over HTTP, on a real flow: saves through the file API, an edit
 * and a deletion made outside the editor (as the terminal would), and a test run whose
 * manifest the runner records. The sandbox "runs" the tests without writing a report, so
 * the run is logged as errored with its manifest, as a broken test command would be.
 */
async function serveFlow() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-replay-files-")));
  const store = new FsStore(dir);
  const sandbox = { ...stubSandbox(), runOnce: async () => ({ exitCode: 1, timedOut: false, output: "" }) };
  const deps: Deps = { sandbox, store, assistant: noAssistant(), templates: loadTemplates(config.templatesDir), bugDraw: { seed: 1234 } };
  const server = createApp(deps).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* a stream */ }
    return { status: res.status, text, json };
  };
  const id = (await call("POST", "/api/attempts", { challengeId: "movie-watchlist" })).json.id as string;
  const attempt = store.attemptDir(id);
  const baseline = (p: string) => fs.readFileSync(path.join(attempt, "baseline", p), "utf8");
  const work = (p: string) => path.join(attempt, "workspace", p);
  return { store, call, id, baseline, work };
}

describe("GET /api/attempts/:id/replay/files and /replay/file", () => {
  it("rebuilds the files at each step of a real flow", async () => {
    const { store, call, id, baseline, work } = await serveFlow();
    const errors0 = baseline("src/errors.ts");
    const server0 = baseline("src/server.ts");

    expect((await call("PUT", `/api/attempts/${id}/file?path=src/errors.ts`, { content: "// saved once\n" })).status).toBe(200);
    fs.writeFileSync(work("src/server.ts"), "// changed in the terminal\n");
    fs.rmSync(work("README.md"));
    const run = await call("POST", `/api/attempts/${id}/test-runs`);
    expect(run.status).toBe(200);
    expect((await call("PUT", `/api/attempts/${id}/file?path=src/errors.ts`, { content: "// saved twice\n" })).status).toBe(200);

    const seqs = Object.fromEntries((await store.readEvents(id)).map((e) => [e.type === "file-save" ? `save${e.seq}` : e.type, e.seq]));
    const [save1, save2] = Object.keys(seqs).filter((k) => k.startsWith("save")).map((k) => seqs[k]);
    const runSeq = seqs["test-run"];
    expect([seqs["attempt-start"], save1, runSeq, save2]).toEqual([1, 2, 3, 4]);

    // Still running: refused, nothing returned.
    const early = await call("GET", `/api/attempts/${id}/replay/file?at=2&path=src/errors.ts`);
    expect(early.status).toBe(409);
    expect(early.text).not.toContain("saved once");
    expect((await call("GET", `/api/attempts/${id}/replay/files?at=2`)).status).toBe(409);

    await store.update(id, { status: "ended", endedAt: new Date().toISOString(), outcome: "abandoned" });
    const file = (at: number | string, p: string) => call("GET", `/api/attempts/${id}/replay/file?at=${at}&path=${encodeURIComponent(p)}`);
    const files = async (at: number | string) => (await call("GET", `/api/attempts/${id}/replay/files?at=${at}`)).json;

    // Step 1: the start. Nothing changed; files have their starting content.
    expect(await files(1)).toEqual({ at: 1, files: [] });
    expect((await file(1, "src/errors.ts")).json).toEqual({ at: 1, path: "src/errors.ts", change: "unchanged", kept: true, content: errors0, since: null });

    // Step 2: the first save; the terminal edit is not seen yet.
    expect((await file(2, "src/errors.ts")).json).toMatchObject({ change: "modified", content: "// saved once\n", since: save1 });
    expect((await file(2, "src/server.ts")).json).toMatchObject({ change: "unchanged", content: server0 });

    // Step 3: the run read the workspace, so the terminal edit and the deletion appear.
    expect((await files(3)).files).toEqual([
      { path: "README.md", change: "deleted", kept: true, since: runSeq },
      { path: "src/errors.ts", change: "modified", kept: true, since: runSeq },
      { path: "src/server.ts", change: "modified", kept: true, since: runSeq },
    ]);
    expect((await file(3, "src/server.ts")).json).toMatchObject({ change: "modified", content: "// changed in the terminal\n" });
    expect((await file(3, "README.md")).json).toMatchObject({ change: "deleted", content: null });

    // Step 4, and a step past the last one, which is clamped to it.
    expect((await file(4, "src/errors.ts")).json).toMatchObject({ at: 4, content: "// saved twice\n", since: save2 });
    expect((await file(999, "src/errors.ts")).json).toMatchObject({ at: 4, content: "// saved twice\n" });
    expect((await files(999)).at).toBe(4);
  });

  it("rejects paths outside the workspace or into hidden data, and bad steps", async () => {
    const { store, call, id } = await serveFlow();
    await store.update(id, { status: "ended", endedAt: new Date().toISOString(), outcome: "abandoned" });
    const file = (q: string) => call("GET", `/api/attempts/${id}/replay/file?${q}`);

    for (const p of ["../../etc/passwd", "/etc/passwd", "../meta/events.jsonl", "../meta/attempt.json", "../workspace/src/app.ts"]) {
      const r = await file(`at=1&path=${encodeURIComponent(p)}`);
      expect(r.status, p).toBe(400);
      expect(r.text).not.toContain("attempt-start");
    }
    // meta/ is not inside the baseline, so this names a file that does not exist there.
    expect((await file("at=1&path=meta/events.jsonl")).status).toBe(404);
    // Hidden folders are refused, by the path check (a link out) or as not found.
    expect([400, 404]).toContain((await file("at=1&path=node_modules/x/index.js")).status);
    expect((await file("at=1&path=src/no-such-file.ts")).status).toBe(404);
    expect((await file("at=1")).status).toBe(400);

    for (const at of ["", "-1", "1.5", "abc", "1e3"]) {
      expect((await file(`at=${at}&path=src/errors.ts`)).status, at).toBe(400);
      expect((await call("GET", `/api/attempts/${id}/replay/files?at=${at}`)).status, at).toBe(400);
    }
    expect((await call("GET", `/api/attempts/${id}/replay/files`)).status).toBe(400);
  });

  it("is refused for an attempt in the explain step", async () => {
    const { store, call, id } = await serveFlow();
    await store.update(id, { status: "finishing" });
    const r = await call("GET", `/api/attempts/${id}/replay/file?at=1&path=src/errors.ts`);
    expect(r.status).toBe(409);
    expect(r.json).not.toHaveProperty("content");
  });
});

/** Task 3.2: the report is served with feedback links that are never saved in it. */
async function abandoned() {
  const s = await serveFlow();
  const passing = (await s.store.get(s.id))!.bugTests!;
  const fixedFirst = passing[(await s.store.get(s.id))!.bugIds[0]];
  const runSeq = (await s.store.appendEvent(s.id, "test-run", {
    run: 1, status: "scored", score: { passed: 1, total: 6, regressions: [] },
    tests: fixedFirst.map((name) => ({ name, status: "passed" })), changedFiles: [],
  })).seq;
  expect((await s.call("DELETE", `/api/attempts/${s.id}`)).status).toBeLessThan(300);
  const file = (name: string) => path.join(s.store.attemptDir(s.id), "meta", name);
  const report = async () => s.call("GET", `/api/attempts/${s.id}/report`);
  return { ...s, runSeq, file, report };
}

describe("GET /api/attempts/:id/report with feedback links", () => {
  it("adds links to the response and leaves the saved files without them", async () => {
    const { file, report, runSeq } = await abandoned();
    const saved = [fs.readFileSync(file("report.json"), "utf8"), fs.readFileSync(file("report.md"), "utf8")];

    const first = await report();
    expect(first.status).toBe(200);
    expect(first.json.links.areas.reproduce).toEqual([runSeq]);
    expect(first.json.links.tickets).toMatchObject({ T1: runSeq, T2: null });
    expect(first.json.links.suggestions).toHaveLength(first.json.suggestions.length);
    expect((await report()).text).toBe(first.text);

    expect(JSON.parse(saved[0])).not.toHaveProperty("links");
    expect(saved[0]).not.toContain('"links"');
    expect([fs.readFileSync(file("report.json"), "utf8"), fs.readFileSync(file("report.md"), "utf8")]).toEqual(saved);
    const { links: _links, ...served } = first.json;
    expect(served).toEqual(JSON.parse(saved[0]));
  });

  it("returns a report saved under rules version 2 with its saved scores and with links", async () => {
    const { file, report, runSeq } = await abandoned();
    // What version 2 saved: no planted-flaw signals, and scores that are kept, not recomputed.
    const v3 = JSON.parse(fs.readFileSync(file("report.json"), "utf8"));
    const { flaws: _flaws, ...signals } = v3.signals;
    const v2 = {
      ...v3, rulesVersion: 2, signals, band: "needs work", bandRule: "saved by version 2",
      areas: v3.areas.map((a: any) => (a.key === "reproduce" ? { ...a, score: 2, rule: "saved by version 2" } : a)),
    };
    fs.writeFileSync(file("report.json"), JSON.stringify(v2, null, 2));

    const r = await report();
    expect(r.status).toBe(200);
    const { links, ...served } = r.json;
    expect(served).toEqual(v2);
    expect(links.areas.reproduce).toEqual([runSeq]);
  });
});
