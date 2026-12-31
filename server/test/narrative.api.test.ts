import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createApp, SIGN_OF_LIFE_MS } from "../src/app.js";
import type { FakeOptions, FakeStep } from "../src/assistant/providers/fake.js";
import type { Deps } from "../src/attempts.js";
import { loadChallenge } from "../src/challenges.js";
import { config } from "../src/config.js";
import { regenerateReport } from "../src/finish.js";
import type { Sandbox } from "../src/sandbox/Sandbox.js";
import { FsStore } from "../src/store/FsStore.js";
import { loadTemplates } from "../src/templates.js";
import { dockerReady, fakeAssistant, stubSandbox, testSandbox } from "./helpers.js";

/** Task 5.4: the narrative over HTTP, one case per report-narrative scenario. */

const servers: http.Server[] = [];
afterAll(() => servers.forEach((s) => s.close()));

async function serve(script: FakeStep[] = [], opts: FakeOptions = {}, sandbox: Sandbox = stubSandbox()) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-narrative-")));
  const store = new FsStore(dir);
  const assistant = fakeAssistant({ script, ...opts });
  const deps: Deps = { sandbox, store, assistant, templates: loadTemplates(config.templatesDir), bugDraw: { seed: 1234 } };
  const server = createApp(deps).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const api = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* a stream */
    }
    return { status: res.status, json, text };
  };
  const id = (await api("POST", "/api/attempts", { challengeId: "movie-watchlist" })).json.id as string;
  const url = `/api/attempts/${id}/narrative`;
  return {
    api, id, deps, store, dir, fake: assistant.fake,
    get: () => api("GET", url),
    post: () => api("POST", url),
    /** Abandon the attempt: it ends with its report, and no sandbox is needed. */
    end: async () => expect((await api("DELETE", `/api/attempts/${id}`)).status).toBe(200),
    report: async () => (await api("GET", `/api/attempts/${id}/report`)).json,
    file: (name: string) => path.join(dir, id, "meta", name),
  };
}

/** A reply that writes a paragraph for every area key; unscored ones are dropped. */
const KEYS = ["reproduce", "breakdown", "discipline", "quality", "time", "prompts", "checking", "explanation"];
const good = (word: string): FakeStep => ({
  text: JSON.stringify({ overview: `${word} overview [#1].`, areas: KEYS.map((key) => ({ key, text: `${word} ${key}: you scored 4 of 4 [#1].` })) }),
});

describe("a narrative that takes long", () => {
  it.each([
    ["is sent when it is written, after signs of life", good("slow"), (j: any) => expect(JSON.stringify(j.narrative)).toContain("slow reproduce")],
    ["that fails then says why inside the answer", { error: new Error("boom") } as FakeStep, (j: any) => expect(j).toMatchObject({ failed: expect.any(Number), error: expect.any(String) })],
  ])("%s", async (_, step, check) => {
    const s = await serve([step]);
    await s.end();
    // The keys of the assistant are asked for first, so this holds the whole work back.
    const { store } = s;
    const read = store.readEvents.bind(store);
    let go!: () => void, held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    const gate = new Promise<void>((r) => (go = r));
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      vi.spyOn(store, "readEvents").mockImplementation(async (id) => { held(); await gate; return read(id); });
      const answer = s.post();
      await holding;
      await vi.advanceTimersByTimeAsync(2 * SIGN_OF_LIFE_MS);
      go();
      const { status, text, json } = await answer;
      expect([status, text.slice(0, 3)]).toEqual([200, "  {"]);
      check(json);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});

describe("narrative routes", () => {
  it("refuses a running or finishing attempt and calls no provider", async () => {
    const s = await serve([good("never")]);
    for (const status of ["active", "finishing"] as const) {
      await s.store.update(s.id, { status });
      expect((await s.get()).status).toBe(409);
      expect((await s.post()).status).toBe(409);
    }
    expect(s.fake.calls).toHaveLength(0);
  });

  it("makes no call when an attempt ends or its report is read, and offers to write", async () => {
    const s = await serve([good("never")]);
    await s.end();
    await s.report();
    const state = await s.get();
    expect(state.json).toEqual({ narrative: null, writer: { available: true, provider: "fake", modelId: "fake-strong" } });
    expect(s.fake.calls).toHaveLength(0);
    expect(fs.existsSync(s.file("narrative.json"))).toBe(false);
  });

  it("writes on request, saves both forms, and changes neither the report nor the log", async () => {
    const s = await serve([good("first")]);
    await s.end();
    const before = await s.report();
    const log = fs.readFileSync(s.file("events.jsonl"), "utf8");
    const saved = [fs.readFileSync(s.file("report.json"), "utf8"), fs.readFileSync(s.file("report.md"), "utf8")];
    const record = fs.readFileSync(s.file("attempt.json"), "utf8");

    const written = await s.post();
    expect(written.status).toBe(200);
    // One paragraph per scored area and none for the others.
    const scored = before.areas.filter((a: any) => a.score !== null).map((a: any) => a.key);
    expect(written.json.narrative.areas.map((a: any) => a.key)).toEqual(scored);
    expect(fs.readFileSync(s.file("narrative.md"), "utf8")).toContain("not part of the scoring");

    expect(fs.readFileSync(s.file("events.jsonl"), "utf8")).toBe(log);
    expect([fs.readFileSync(s.file("report.json"), "utf8"), fs.readFileSync(s.file("report.md"), "utf8")]).toEqual(saved);
    expect(fs.readFileSync(s.file("attempt.json"), "utf8")).toBe(record);

    // The model claims other scores; the report keeps its own, also when built again.
    const again = await regenerateReport(s.deps, (await s.store.get(s.id))!, loadChallenge("movie-watchlist")!);
    expect({ ...again, generatedAt: "" }).toEqual({ ...before, generatedAt: "" });

    // Reading it again gives the same narrative without a new call.
    expect((await s.get()).json.narrative).toEqual(written.json.narrative);
    expect(s.fake.calls).toHaveLength(1);
    // No workspace file content was sent.
    const source = fs.readFileSync(path.join(s.dir, s.id, "workspace", "src", "app.ts"), "utf8");
    const sent = JSON.stringify(s.fake.calls[0].prompt);
    for (const line of source.split("\n").filter((l) => l.trim().length > 20)) expect(sent).not.toContain(line.trim());
  });

  it("replaces the narrative on a rewrite, and keeps it when the rewrite fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await serve([good("first"), good("second"), { error: new Error("boom") }, { text: "not a narrative" }]);
    await s.end();
    await s.post();
    const second = await s.post();
    expect(second.json.narrative.overview.text).toBe("second overview [#1].");

    for (const message of [/provider returned an error/, /not in the expected form/]) {
      const failed = await s.post();
      expect(failed.status).toBe(502);
      expect(failed.json.error).toMatch(message);
      expect((await s.get()).json.narrative).toEqual(second.json.narrative);
    }
    vi.restoreAllMocks();
  });

  it("saves nothing when the first reply is not a narrative", async () => {
    const s = await serve([{ text: "sorry" }]);
    await s.end();
    expect((await s.post()).status).toBe(502);
    expect((await s.get()).json.narrative).toBeNull();
    expect(fs.existsSync(s.file("narrative.json"))).toBe(false);
    expect(fs.existsSync(s.file("narrative.md"))).toBe(false);
  });

  it("refuses a second request while one is running", async () => {
    const s = await serve([{ ...(good("slow") as { text: string }), delayMs: 60 }, good("later")]);
    await s.end();
    const first = s.post();
    await vi.waitFor(() => expect(s.fake.calls).toHaveLength(1));
    const second = await s.post();
    expect(second.status).toBe(409);
    expect(second.json.error).toContain("already being written");
    expect((await first).status).toBe(200);
    expect(s.fake.calls).toHaveLength(1);
    expect((await s.post()).status).toBe(200); // free again afterwards
  });

  it("with no usable provider says why, refuses, and still shows the report", async () => {
    const s = await serve([], { status: { usable: false, reason: "No API key is saved." } });
    await s.end();
    expect((await s.get()).json).toEqual({ narrative: null, writer: { available: false, reason: "No API key is saved." } });
    const refused = await s.post();
    expect(refused.status).toBe(409);
    expect(refused.json.error).toBe("No API key is saved.");
    expect((await s.report()).areas.length).toBeGreaterThan(0);
  });

  it("keeps the narrative out of the file API", async () => {
    const s = await serve([good("first")]);
    await s.end();
    await s.post();
    for (const p of ["../meta/narrative.json", "meta/narrative.json", s.file("narrative.json")]) {
      const res = await s.api("GET", `/api/attempts/${s.id}/file?path=${encodeURIComponent(p)}`);
      expect([400, 404], p).toContain(res.status);
      expect(res.text).not.toContain("first overview");
    }
    expect((await s.api("GET", `/api/attempts/${s.id}/tree`)).text).not.toContain("narrative");
  });
});

describe.skipIf(!dockerReady)("narrative after a real Finish (needs Docker)", () => {
  it("finishing calls no provider; writing afterwards leaves the report as it was", async () => {
    const sandbox = testSandbox();
    const s = await serve([good("first")], {}, sandbox);
    try {
      expect((await s.api("POST", `/api/attempts/${s.id}/finish`)).status).toBe(200);
      const view = (await s.api("GET", `/api/attempts/${s.id}`)).json;
      if (view.status === "finishing") await s.api("POST", `/api/attempts/${s.id}/explanations`, { skip: true });
      const before = await s.report();
      expect(s.fake.calls).toHaveLength(0);

      expect((await s.post()).status).toBe(200);
      expect(await s.report()).toEqual(before);
    } finally {
      await sandbox.stop(s.id).catch(() => {});
    }
  }, 60_000);
});
