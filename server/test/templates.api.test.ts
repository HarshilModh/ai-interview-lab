import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { AssistantService } from "../src/assistant/AIProvider.js";
import { requireActive, type Deps } from "../src/attempts.js";
import { clock } from "../src/clock.js";
import { config } from "../src/config.js";
import { armDeadline, finishForTimeUp, rearmDeadlines } from "../src/finish.js";
import { FsStore } from "../src/store/FsStore.js";
import { loadTemplates, type Template } from "../src/templates.js";
import { fakeAssistant, noAssistant, stubSandbox } from "./helpers.js";

/**
 * Round templates over HTTP (task groups 1 to 3): the list, starting with a template, the
 * locks, the hidden fallible settings, the deadline and finishing when time runs out.
 * A stand-in sandbox and the scripted fake model: no Docker, no network.
 */

const CHALLENGE = "movie-watchlist";
const servers: http.Server[] = [];
const realNow = clock.now;
afterAll(() => servers.forEach((s) => s.close()));
afterEach(() => {
  clock.now = realNow;
});

const shipped = loadTemplates(config.templatesDir);

/** The shipped templates plus extra ones for tests (a very short round, a rate of 1). */
function withExtra(...extra: Template[]): Template[] {
  return [...shipped, ...extra];
}
const short = (minutes: number, over: Partial<Template["assistant"]> = {}): Template => ({
  id: "short-round", name: "Short round", summary: "For tests.", mode: "bugfix", timeLimitMin: minutes,
  assistant: { enabled: true, locked: true, context: "full-repo", messageBudget: 20, modelTier: "strong", style: "guide", fallibleRate: 0, ...over },
});

async function serve(assistant: AssistantService, extra: Partial<Deps> = {}, root?: string) {
  const dir = root ?? fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-tpl-")));
  const store = new FsStore(dir);
  const deps: Deps = { sandbox: stubSandbox(), store, assistant, templates: shipped, ...extra };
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
  const start = (templateId?: string, assistantReq?: unknown, challengeId = CHALLENGE) =>
    api("POST", "/api/attempts", { challengeId, templateId, assistant: assistantReq });
  return { api, start, store, root: dir, deps };
}

const minutes = (n: number) => n * 60_000;
const waitFor = async (check: () => Promise<boolean>, ms = 5000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};

describe("GET /api/templates (1.4)", () => {
  it("lists the five templates with their rules, never the rate or the cap", async () => {
    const s = await serve(fakeAssistant());
    const r = await s.api("GET", "/api/templates");
    expect(r.status).toBe(200);
    expect(r.json.templates.map((t: any) => t.id)).toEqual([
      "bugfix-open-assistant", "bugfix-limited-assistant", "bugfix-untrusted-assistant", "staged-build", "free-practice",
    ]);
    expect(r.text).not.toMatch(/fallibleRate|maxPlanted|\b0\.3\b|seed/);
    const untrusted = r.json.templates.find((t: any) => t.id === "bugfix-untrusted-assistant");
    expect(untrusted).toMatchObject({ mayBeWrong: true, available: true, assistant: { style: "proposes", locked: true, tier: "strong", messageBudget: 20 } });
    expect(untrusted.mayBeWrongText).toMatch(/may sometimes give a plausible but wrong answer\. It will not say when/);
    const open = r.json.templates.find((t: any) => t.id === "bugfix-open-assistant");
    expect(open.mayBeWrongText).toMatch(/not made to give wrong answers.*any AI can be wrong/);
  });

  it("offers the staged template when a staged challenge is installed, and says why when none is", async () => {
    const s = await serve(fakeAssistant());
    const get = async (id: string) => (await s.api("GET", "/api/templates")).json.templates.find((t: any) => t.id === id);
    expect(await get("staged-build")).toMatchObject({ available: true, unavailableReason: null });

    const saved = config.challengesDir;
    config.challengesDir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-none-"));
    try {
      expect(await get("staged-build")).toMatchObject({ available: false, unavailableReason: "This round needs a staged challenge, and none is installed." });
      expect(await get("bugfix-open-assistant")).toMatchObject({ available: false, unavailableReason: "This round needs a bug-fix challenge, and none is installed." });
      expect((await get("free-practice")).available).toBe(true);
    } finally {
      fs.rmSync(config.challengesDir, { recursive: true });
      config.challengesDir = saved;
    }
  });

  it("marks templates that need an assistant unavailable when no provider is usable; free practice stays", async () => {
    const s = await serve(noAssistant());
    const list = (await s.api("GET", "/api/templates")).json.templates;
    for (const id of ["bugfix-open-assistant", "bugfix-limited-assistant", "bugfix-untrusted-assistant", "staged-build"]) {
      const t = list.find((x: any) => x.id === id);
      expect(t.available).toBe(false);
      expect(t.unavailableReason).toMatch(/needs an assistant\. no assistant in tests/);
    }
    expect(list.find((x: any) => x.id === "free-practice").available).toBe(true);
  });
});

describe("starting an attempt with a template (2.1)", () => {
  it("applies a locked template: current file, 15 messages, weak tier, timed", async () => {
    const s = await serve(fakeAssistant());
    const t0 = Date.parse("2026-12-06T10:00:00Z");
    clock.now = () => t0;
    const r = await s.start("bugfix-limited-assistant");
    expect(r.status).toBe(201);
    expect(r.json.assistant).toMatchObject({
      enabled: true, context: "current-file", messageBudget: 15, tier: "weak", tierLocked: true, style: "guide", mayBeWrong: false,
    });
    expect(r.json).toMatchObject({ template: { id: "bugfix-limited-assistant", name: "Bug-fix, limited assistant" }, timeLimitMin: 60, secondsLeft: 3600 });
    const rec = await s.store.get(r.json.id);
    expect(rec?.template).toEqual({ id: "bugfix-limited-assistant", name: "Bug-fix, limited assistant", timeLimitMin: 60 });
    expect(rec?.deadline).toBe("2026-12-06T11:00:00.000Z");
    // The start event names the template.
    const startEv = (await s.store.readEvents(r.json.id))[0];
    expect(startEv.data.template).toEqual({ id: "bugfix-limited-assistant", name: "Bug-fix, limited assistant", timeLimitMin: 60 });
  });

  it("refuses a template for another mode, an unknown template and a changed locked setting, creating nothing", async () => {
    const s = await serve(fakeAssistant());
    expect((await s.start("staged-build")).status).toBe(400);
    expect((await s.start("no-such-template")).status).toBe(404);
    const changed = await s.start("bugfix-limited-assistant", { enabled: true, context: "full-repo" });
    expect(changed.status).toBe(400);
    expect(changed.json.error).toMatch(/fixes assistant\.context/);
    expect((await s.start("bugfix-limited-assistant", { enabled: true, tier: "strong" })).status).toBe(400);
    expect((await s.start("bugfix-open-assistant", { enabled: false })).status).toBe(400);
    expect(fs.readdirSync(s.root)).toEqual([]);
  });

  it("accepts a locked template's own values and a provider choice", async () => {
    const s = await serve(fakeAssistant());
    const r = await s.start("bugfix-limited-assistant", { enabled: true, context: "current-file", tier: "weak", messageBudget: 15, provider: "fake" });
    expect(r.status).toBe(201);
    expect(r.json.assistant.provider).toBe("fake");
  });

  it("refuses a locked template with an assistant when no provider is usable", async () => {
    const s = await serve(noAssistant());
    const r = await s.start("bugfix-open-assistant");
    expect(r.status).toBe(409);
    expect(r.json.error).toMatch(/needs an assistant.*no assistant in tests/);
    expect(fs.readdirSync(s.root)).toEqual([]);
  });

  it("free practice: no timer, the assistant as the candidate chooses", async () => {
    const s = await serve(fakeAssistant({ config: { messageBudget: 20 } }));
    const off = await s.start("free-practice");
    expect(off.status).toBe(201);
    expect(off.json).toMatchObject({ assistant: { enabled: false }, timeLimitMin: null, secondsLeft: null, template: { id: "free-practice" } });
    expect((await s.store.get(off.json.id))?.deadline).toBeUndefined();
    const on = await s.start("free-practice", { enabled: true, context: "current-file", tier: "weak", messageBudget: 10 });
    expect(on.json.assistant).toMatchObject({ enabled: true, context: "current-file", tier: "weak", messageBudget: 10, tierLocked: false, mayBeWrong: false });
  });

  it("without a template starts as before: no template, no deadline, the challenge's limit", async () => {
    const s = await serve(fakeAssistant({ config: { messageBudget: 15 } }));
    const r = await s.start(undefined, { enabled: true, context: "full-repo" });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ template: null, timeLimitMin: 60, secondsLeft: null });
    const rec = await s.store.get(r.json.id);
    expect(rec?.template).toBeUndefined();
    expect(rec?.deadline).toBeUndefined();
    expect(rec?.assistant).not.toHaveProperty("style");
    expect(rec?.assistant).not.toHaveProperty("tierLocked");
    expect((await s.store.readEvents(r.json.id))[0].data.template).toBeNull();
  });
});

describe("hidden fallible settings and the tier lock (2.2, 2.3)", () => {
  it("records the rate and cap, and no response or start event contains them", async () => {
    const s = await serve(fakeAssistant());
    const r = await s.start("bugfix-untrusted-assistant");
    expect(r.status).toBe(201);
    expect(r.json.assistant).toMatchObject({ mayBeWrong: true, style: "proposes", tierLocked: true });
    const rec = await s.store.get(r.json.id);
    expect(rec?.assistant).toMatchObject({ fallible: { rate: 0.3, maxPlanted: 3 }, style: "proposes" });
    const bodies = [
      r.text,
      (await s.api("GET", `/api/attempts/${r.json.id}`)).text,
      (await s.api("GET", `/api/attempts/${r.json.id}/assistant/conversation`)).text,
      JSON.stringify((await s.store.readEvents(r.json.id))[0]),
    ];
    for (const b of bodies) expect(b).not.toMatch(/fallible|maxPlanted|"rate"|\b0\.3\b|seed/);
  });

  it("refuses a prompt naming another tier when the tier is locked, using no message", async () => {
    const a = fakeAssistant({ script: [{ text: "hello" }] });
    const s = await serve(a);
    const r = await s.start("bugfix-limited-assistant");
    const refused = await s.api("POST", `/api/attempts/${r.json.id}/assistant/turns`, { text: "help", tier: "strong", file: { path: "src/app.ts", content: "x" } });
    expect(refused.status).toBe(400);
    expect(refused.json.error).toMatch(/fixes the weak model tier/);
    expect((await s.store.readEvents(r.json.id)).filter((e) => e.type === "prompt")).toHaveLength(0);
    expect((await s.api("GET", `/api/attempts/${r.json.id}`)).json.assistant.messagesLeft).toBe(15);
    // The locked tier itself is fine.
    const ok = await s.api("POST", `/api/attempts/${r.json.id}/assistant/turns`, { text: "help", tier: "weak", file: { path: "src/app.ts", content: "x" } });
    expect(ok.status).toBe(200);
  });

  it("an attempt record shaped like today's (no template fields) still works", async () => {
    const s = await serve(fakeAssistant({ script: [{ text: "ok" }] }));
    const r = await s.start(undefined, { enabled: true, context: "full-repo" });
    const rec = (await s.store.get(r.json.id))!;
    // Strip anything a template would add, as an older record would be.
    const { template: _t, deadline: _d, ...old } = rec as any;
    fs.writeFileSync(path.join(s.store.attemptDir(rec.id), "meta", "attempt.json"), JSON.stringify(old));
    const view = await s.api("GET", `/api/attempts/${rec.id}`);
    expect(view.status).toBe(200);
    expect(view.json).toMatchObject({ template: null, secondsLeft: null, assistant: { style: "guide", tierLocked: false, mayBeWrong: false } });
    expect((await s.api("POST", `/api/attempts/${rec.id}/assistant/turns`, { text: "hi" })).status).toBe(200);
  });

  it("a template change after the start changes nothing for the running attempt (2.4)", async () => {
    const templates = withExtra(short(30));
    const s = await serve(fakeAssistant(), { templates });
    const r = await s.start("short-round");
    // Edit the template the server holds (as a changed file would be after a restart).
    const t = templates.find((x) => x.id === "short-round")!;
    t.assistant.messageBudget = 3;
    t.timeLimitMin = 5;
    const view = await s.api("GET", `/api/attempts/${r.json.id}`);
    expect(view.json.assistant.messageBudget).toBe(20);
    expect(view.json.timeLimitMin).toBe(30);
  });
});

describe("time limit, countdown and automatic finish (3.1 to 3.3)", () => {
  it("reports the seconds left after a reload, from the server's clock", async () => {
    const s = await serve(fakeAssistant());
    const t0 = Date.parse("2026-12-06T10:00:00Z");
    clock.now = () => t0;
    const r = await s.start("bugfix-open-assistant");
    clock.now = () => t0 + minutes(20);
    expect((await s.api("GET", `/api/attempts/${r.json.id}`)).json.secondsLeft).toBe(40 * 60);
  });

  it("refuses saves, reports, test runs and prompts after the deadline", async () => {
    const s = await serve(fakeAssistant({ script: [{ text: "x" }] }));
    const t0 = Date.parse("2026-12-06T10:00:00Z");
    clock.now = () => t0;
    const r = await s.start("bugfix-open-assistant");
    const id = r.json.id;
    const before = fs.readFileSync(path.join(s.store.attemptDir(id), "workspace", "src", "app.ts"), "utf8");
    clock.now = () => t0 + minutes(61);
    const save = await s.api("PUT", `/api/attempts/${id}/file?path=src/app.ts`, { content: "changed", baseVersion: null, force: true });
    expect(save.status).toBe(409);
    expect(save.json.error).toMatch(/time is up|has been finished/);
    expect(fs.readFileSync(path.join(s.store.attemptDir(id), "workspace", "src", "app.ts"), "utf8")).toBe(before);
    expect((await s.api("POST", `/api/attempts/${id}/test-runs`)).status).toBe(409);
    expect((await s.api("POST", `/api/attempts/${id}/assistant/turns`, { text: "hi" })).status).toBe(409);
    expect((await s.api("POST", `/api/attempts/${id}/events`, { type: "file-open", data: { path: "src/app.ts" } })).status).toBe(409);
  });

  it("requireActive says time is up for a timed attempt past its deadline, and never for an untimed one", () => {
    const base = { id: "x", challengeId: CHALLENGE, bugIds: [], targetTests: [], status: "active" as const, createdAt: "", endedAt: null, lastScore: null };
    clock.now = () => Date.parse("2026-12-06T12:00:00Z");
    expect(() => requireActive({ ...base, deadline: "2026-12-06T11:00:00Z" })).toThrow(/time is up/);
    expect(() => requireActive({ ...base, deadline: "2026-12-06T13:00:00Z" })).not.toThrow();
    expect(() => requireActive(base)).not.toThrow();
  });

  it("finishes by itself at the deadline with no page open, recording the time-up trigger", async () => {
    const s = await serve(fakeAssistant(), { templates: withExtra(short(0.01)) }); // 0.6 seconds
    const r = await s.start("short-round");
    // The log entry comes last: the status is written first, then the sandbox is removed.
    const finish = async () => (await s.store.readEvents(r.json.id)).find((e) => e.type === "finish");
    expect(await waitFor(async () => !!(await finish()))).toBe(true);
    expect((await finish())?.data.trigger).toBe("time-up");
    // The stand-in sandbox cannot run tests, like Docker being down: the attempt stays frozen
    // with its final run pending, to be made later.
    expect((await s.api("GET", `/api/attempts/${r.json.id}`)).json).toMatchObject({ status: "finishing", finalRunPending: true, timeRanOut: true });
  });

  it("waits for what is left when the timer fires before the clock reaches the deadline", async () => {
    const t0 = Date.parse("2026-12-06T10:00:00Z");
    clock.now = () => t0;
    const s = await serve(fakeAssistant(), { templates: withExtra(short(1)) });
    const r = await s.start("short-round");
    const rec = (await s.store.get(r.json.id))!;
    const deadline = Date.parse(rec.deadline!);
    clock.now = () => deadline - 20;
    armDeadline(s.deps, rec); // due in 20 ms, but the clock stands still: the timer fires early
    await new Promise((res) => setTimeout(res, 100));
    expect((await s.store.get(rec.id))?.status).toBe("active");
    clock.now = () => deadline + 1;
    expect(await waitFor(async () => (await s.store.get(rec.id))?.status === "finishing", 2000)).toBe(true);
  });

  it("stops a streaming reply with the end reason time-up", async () => {
    const a = fakeAssistant({ script: [{ hang: true, text: "Looking at it" }] });
    const s = await serve(a, { templates: withExtra(short(0.02)) }); // 1.2 seconds
    const r = await s.start("short-round");
    const turn = await s.api("POST", `/api/attempts/${r.json.id}/assistant/turns`, { text: "help" });
    expect(turn.text).toMatch(/time ran out/);
    expect(await waitFor(async () => (await s.store.get(r.json.id))?.status === "finishing")).toBe(true);
    const reply = (await s.store.readEvents(r.json.id)).find((e) => e.type === "reply");
    expect(reply?.data).toMatchObject({ endReason: "time-up", charged: true });
  });

  it("finishes once after a restart past the deadline, and once when called twice", async () => {
    const t0 = Date.parse("2026-12-06T10:00:00Z");
    clock.now = () => t0;
    const first = await serve(fakeAssistant());
    const r = await first.start("bugfix-open-assistant");
    // A "new server" over the same folder, started after the deadline.
    clock.now = () => t0 + minutes(90);
    const second = await serve(fakeAssistant(), {}, first.root);
    await Promise.all([rearmDeadlines(second.deps), finishForTimeUp(second.deps, r.json.id), finishForTimeUp(second.deps, r.json.id)]);
    expect(await waitFor(async () => (await second.store.get(r.json.id))?.status === "finishing")).toBe(true);
    await new Promise((res) => setTimeout(res, 200));
    expect((await second.store.readEvents(r.json.id)).filter((e) => e.type === "finish")).toHaveLength(1);
  });

  it("a request after the deadline starts the finish (the backstop)", async () => {
    const t0 = Date.parse("2026-12-06T10:00:00Z");
    clock.now = () => t0;
    const s = await serve(fakeAssistant());
    const r = await s.start("bugfix-open-assistant");
    clock.now = () => t0 + minutes(61);
    await s.api("GET", `/api/attempts/${r.json.id}`);
    expect(await waitFor(async () => (await s.store.get(r.json.id))?.status === "finishing")).toBe(true);
  });

  it("never finishes free practice or an attempt without a template by itself", async () => {
    const t0 = Date.parse("2026-12-06T10:00:00Z");
    clock.now = () => t0;
    const s = await serve(fakeAssistant());
    const fp = await s.start("free-practice");
    const none = await s.start(undefined, { enabled: false });
    clock.now = () => t0 + minutes(24 * 60);
    for (const id of [fp.json.id, none.json.id]) {
      armDeadline(s.deps, (await s.store.get(id))!);
      await finishForTimeUp(s.deps, id);
      await s.api("GET", `/api/attempts/${id}`);
      expect((await s.store.get(id))?.status).toBe("active");
    }
  });
});
