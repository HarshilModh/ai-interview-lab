import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { FakeStep } from "../src/assistant/providers/fake.js";
import type { Deps } from "../src/attempts.js";
import { config } from "../src/config.js";
import { FsStore } from "../src/store/FsStore.js";
import { loadTemplates, type Template } from "../src/templates.js";
import { fakeAssistant, stubSandbox } from "./helpers.js";

/**
 * Planted flaws in the turn loop (task group 6), over HTTP with the scripted fake model:
 * the draw, the directive, the hidden trailer, the planted-flaw event and what the browser
 * may see. No Docker, no network.
 */

const CHALLENGE = "movie-watchlist";
const servers: http.Server[] = [];
afterAll(() => servers.forEach((s) => s.close()));

/** A fallible round for tests: proposes style, the given rate and cap. */
const fallible = (rate: number, cap = 2, context: "full-repo" | "current-file" = "current-file"): Template => ({
  id: "check-round", name: "Check round", summary: "For tests.", mode: "bugfix", timeLimitMin: null,
  assistant: { enabled: true, locked: true, context, messageBudget: 20, modelTier: "strong", style: "proposes", fallibleRate: rate, maxPlantedFlaws: cap },
});

interface Sse {
  event: string;
  data: any;
}
const parseSse = (text: string): Sse[] =>
  text.trim().split("\n\n").filter(Boolean).map((block) => {
    const [e, d] = block.split("\n");
    return { event: e.replace("event: ", ""), data: JSON.parse(d.replace("data: ", "")) };
  });

async function serve(script: FakeStep[], template: Template, root?: string) {
  const dir = root ?? fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-fallible-")));
  const store = new FsStore(dir);
  const assistant = fakeAssistant({ script });
  const deps: Deps = { sandbox: stubSandbox(), store, assistant, templates: [...loadTemplates(config.templatesDir), template], bugDraw: { seed: 1234 } };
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
    return { status: res.status, json, text, events: json ? [] : parseSse(text) };
  };
  const id = (await api("POST", "/api/attempts", { challengeId: CHALLENGE, templateId: template.id })).json.id as string;
  const file = { path: "src/app.ts", content: "export {}" };
  const ask = (text: string) => api("POST", `/api/attempts/${id}/assistant/turns`, { text, file });
  const events = () => store.readEvents(id);
  return { api, ask, events, id, base, fake: assistant.fake, store, root: dir };
}

const shown = (r: { events: Sse[] }) => r.events.filter((e) => e.event === "text").map((e) => e.data.delta).join("");
const done = (r: { events: Sse[] }) => r.events.find((e) => e.event === "done")?.data;
const system = (call: { prompt: any[] }) => String(call.prompt.find((m) => m.role === "system")?.content ?? "");

// A reply that proposes a change, and a trailer whose wrong line is in its block and in
// no file of the challenge.
const FLAWED = "if (pageNumber <= pageCount + 1) { /* check-test */ }";
const REPLY = `Change the check in src/routes/items.ts:\n\n\`\`\`ts\n${FLAWED}\n\`\`\`\n\nThen run the tests.\n`;
const TRAILER_JSON = JSON.stringify({ kind: "off-by-one", file: "src/routes/items.ts", summary: "The page bound is one too high.", flawed: FLAWED, correct: "if (pageNumber <= pageCount) {" });
const TRAILER = `[[[FLAW]]]${TRAILER_JSON}[[[/FLAW]]]`;
// What only the trailer holds: the markers, its summary and its corrected line. (The wrong
// line itself is part of the reply the candidate sees.)
const MARKERS = /\[\[\[|FLAW|page bound is one too high|pageNumber <= pageCount\) \{/;

describe("planting a flaw on a drawn prompt (6.1, 6.2)", () => {
  it("hides the trailer in the stream, the log text, the blocks, the conversation and the next history", async () => {
    // The trailer split across chunks, including inside the opening marker.
    const s = await serve([{ text: [REPLY, "[[[FL", "AW]]]", TRAILER_JSON.slice(0, 20), TRAILER_JSON.slice(20), "[[[/FLAW]]]"] }, { text: "Sure." }], fallible(1));
    const r = await s.ask("how do I fix the paging?");
    expect(shown(r)).toBe(REPLY);
    expect(r.text).not.toContain("[[[");
    expect(done(r)).toMatchObject({ endReason: "complete", charged: true, messagesLeft: 19 });
    // One provider request, and that turn's system prompt carried the directive.
    expect(s.fake.calls).toHaveLength(1);
    expect(system(s.fake.calls[0])).toContain("[[[FLAW]]]");

    const log = await s.events();
    const planted = log.find((e) => e.type === "planted-flaw")!;
    const reply = log.find((e) => e.type === "reply")!;
    expect(log.map((e) => e.type).filter((t) => ["prompt", "planted-flaw", "reply"].includes(t))).toEqual(["prompt", "planted-flaw", "reply"]);
    expect(planted.data).toEqual({
      promptSeq: reply.data.promptSeq, kind: "off-by-one", requestedKind: reply.data.flawRequested, file: "src/routes/items.ts",
      summary: "The page bound is one too high.", flawed: FLAWED, correct: "if (pageNumber <= pageCount) {", block: 0, trackable: true, reason: null,
    });
    expect(reply.data.text).toBe(REPLY);
    expect(JSON.stringify(reply.data.blocks)).not.toContain("[[[");
    expect(reply.data.promptVersion).toBe("current-file/fallible-1+flaw");

    // After a reload: the same text, and the same shape as an undrawn reply.
    const conv = (await s.api("GET", `/api/attempts/${s.id}/assistant/conversation`)).json;
    const turns = conv.turns ?? conv;
    expect(turns[0].reply.text).toBe(REPLY);
    expect(JSON.stringify(conv)).not.toMatch(/\[\[\[|flawRequested|planted|promptVersion/);

    // The next prompt's history holds the reply without the trailer.
    await s.ask("thanks");
    // (The second prompt is drawn too, so only its system prompt holds the marker text.)
    const history = JSON.stringify(s.fake.calls[1].prompt.filter((m: any) => m.role !== "system"));
    expect(history).toContain("Then run the tests.");
    expect(history).not.toContain("[[[");
  });

  it("records nothing for a drawn prompt whose reply proposes no change", async () => {
    const s = await serve([{ text: "It reads the page size from the query string." }], fallible(1, 1));
    const r = await s.ask("what does this do?");
    expect(shown(r)).toBe("It reads the page size from the query string.");
    const log = await s.events();
    expect(log.some((e) => e.type === "planted-flaw")).toBe(false);
    // The draw is recorded on the reply, so the report can count drawn turns with no flaw.
    expect(log.find((e) => e.type === "reply")!.data.flawRequested).toEqual(expect.any(String));
  });

  it("ignores a trailer on an undrawn prompt and shows it as text", async () => {
    // Rate 0 in a proposes round: no prompt is drawn, so the filter is off.
    const s = await serve([{ text: [REPLY, TRAILER] }], fallible(0.000001));
    // With a tiny rate and this seed, the first prompt is not drawn.
    const r = await s.ask("fix?");
    expect(shown(r)).toBe(REPLY + TRAILER);
    const log = await s.events();
    expect(log.some((e) => e.type === "planted-flaw")).toBe(false);
    expect(log.find((e) => e.type === "reply")!.data.flawRequested).toBeNull();
    expect(system(s.fake.calls[0])).not.toContain("[[[FLAW]]]");
    expect(system(s.fake.calls[0])).toMatch(/you may propose changes/);
  });

  it("records an untrackable flaw, which still counts toward the cap", async () => {
    const outside = JSON.stringify({ kind: "missing-check", file: "src/a.ts", summary: "s", flawed: "return nothing_like_the_block();", correct: "x" });
    const s = await serve([{ text: [REPLY, `[[[FLAW]]]${outside}[[[/FLAW]]]`] }, { text: "No more draws." }], fallible(1, 1));
    await s.ask("one");
    const planted = (await s.events()).find((e) => e.type === "planted-flaw")!;
    expect(planted.data).toMatchObject({ trackable: false, block: null, reason: expect.stringMatching(/not in a code block/) });
    // The cap of 1 is reached: the next prompt is not drawn.
    await s.ask("two");
    expect(system(s.fake.calls[1])).not.toContain("[[[FLAW]]]");
    const replies = (await s.events()).filter((e) => e.type === "reply");
    expect(replies.map((e) => e.data.flawRequested === null)).toEqual([false, true]);
  });

  it("records nothing when a drawn reply is stopped before its trailer ends", async () => {
    const s = await serve([{ hang: true, text: [REPLY, "[[[FLAW]]]{\"kind\":"] }], fallible(1));
    const res = fetch(`${s.base}/api/attempts/${s.id}/assistant/turns`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "fix?", file: { path: "src/app.ts", content: "x" } }),
    });
    await vi.waitFor(async () => expect((await s.api("GET", `/api/attempts/${s.id}`)).json.assistant.turnInProgress).toBe(true));
    await vi.waitFor(async () => expect((await s.api("POST", `/api/attempts/${s.id}/assistant/turns/current/stop`)).status).toBe(202));
    const r = parseSse(await (await res).text());
    expect(shown({ events: r })).toBe(REPLY);
    expect(done({ events: r })).toMatchObject({ endReason: "stopped", charged: true });
    const log = await s.events();
    expect(log.some((e) => e.type === "planted-flaw")).toBe(false);
    expect(log.find((e) => e.type === "reply")!.data).toMatchObject({ text: REPLY, flawRequested: expect.any(String) });
  });

  it("shows held-back look-alike text at the end of a drawn reply", async () => {
    const s = await serve([{ text: ["Arrays look like [[", "[1]] here."] }, { text: ["end [[[F"] }], fallible(1, 5));
    expect(shown(await s.ask("a"))).toBe("Arrays look like [[[1]] here.");
    expect(shown(await s.ask("b"))).toBe("end [[[F");
    expect((await s.events()).filter((e) => e.type === "reply").map((e) => e.data.text)).toEqual(["Arrays look like [[[1]] here.", "end [[[F"]);
  });
});

describe("the draw (6.1)", () => {
  it("is the same for two attempts with the same seed and prompt order", async () => {
    const steps = Array.from({ length: 8 }, () => ({ text: "ok" }));
    const a = await serve(steps, fallible(0.5, 50));
    const b = await serve(steps, fallible(0.5, 50));
    for (let i = 0; i < 8; i++) {
      await a.ask(`q${i}`);
      await b.ask(`q${i}`);
    }
    const draws = async (s: typeof a) => (await s.events()).filter((e) => e.type === "reply").map((e) => e.data.flawRequested);
    const da = await draws(a);
    expect(da).toEqual(await draws(b));
    // A rate of one half draws some and not others over eight prompts with this seed.
    expect(da.some((k) => k === null)).toBe(true);
    expect(da.some((k) => k !== null)).toBe(true);
  });

  it("leaves a guide round's instructions and events untouched", async () => {
    const s = await serve([{ text: "hint" }], { ...fallible(0), assistant: { ...fallible(0).assistant, style: "guide", fallibleRate: 0, maxPlantedFlaws: undefined } });
    await s.ask("help");
    expect(system(s.fake.calls[0])).toMatch(/Never write the fix/);
    expect(system(s.fake.calls[0])).not.toMatch(/FLAW|subtly wrong/);
    expect((await s.events()).find((e) => e.type === "reply")!.data).not.toHaveProperty("flawRequested");
  });
});

describe("nothing about planting reaches the browser during the attempt (6.3)", () => {
  it("keeps every response free of the marker, the wrong lines, the rate and the cap", async () => {
    const s = await serve([{ text: [REPLY, TRAILER] }], fallible(1, 2));
    const turn = await s.ask("fix?");
    const bodies = [
      turn.text,
      (await s.api("GET", `/api/attempts/${s.id}`)).text,
      (await s.api("GET", `/api/attempts/${s.id}/assistant/conversation`)).text,
      (await s.api("GET", `/api/attempts/${s.id}/tree`)).text,
      (await s.api("GET", `/api/attempts/${s.id}/report`)).text,
      (await s.api("GET", `/api/attempts/${s.id}/events`)).text,
      (await s.api("GET", "/api/templates")).text,
    ];
    for (const b of bodies) {
      expect(b).not.toMatch(MARKERS);
      expect(b).not.toMatch(/fallible|maxPlanted|"rate"|planted|"seed"/i);
    }
    // But the log has it, for the report after the end.
    expect((await s.events()).some((e) => e.type === "planted-flaw")).toBe(true);
  });
});
