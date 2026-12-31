import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock } from "../src/clock.js";
import { readLimits } from "../src/config.js";
import { SandboxError } from "../src/sandbox/Sandbox.js";
import { countSandboxUse } from "../src/sandboxTime.js";
import { workspaceDir } from "../src/attempts.js";
import { stubSandbox } from "./helpers.js";
import { hostedApp } from "./hostedApp.js";
import type { Browser } from "./people.js";

// Hosted mode's limits, through the server as it is put together, with Postgres in the test process.

const HOUR = 3600_000;
const NOON = Date.parse("2027-01-10T12:00:00Z");
/** A report in which the first stage's tests pass. */
const STAGE_1 = `<testsuites><testsuite name="pytest" tests="3"><testcase classname="tests.test_base" name="test_one_word" time="0"/><testcase classname="tests.test_stage_1" name="test_several_spaces_between_words" time="0"/><testcase classname="tests.test_stage_1" name="test_spaces_around_the_text" time="0"/></testsuite></testsuites>`;
/** The limits as they are without a setting. */
const NORMAL = { LIMIT_ROUNDS_PER_DAY: "", LIMIT_OPEN_ROUNDS: "" };

let now = NOON;
let app: Awaited<ReturnType<typeof hostedApp>>;
const box = {
  ...stubSandbox(),
  runOnce: vi.fn(async (spec: { outDir: string }) => {
    fs.writeFileSync(path.join(spec.outDir, "junit.xml"), STAGE_1);
    return { exitCode: 0, timedOut: false, output: "it ran" };
  }),
  start: vi.fn(async () => {}),
  stop: vi.fn(async () => {}),
};
beforeEach(() => {
  now = NOON;
  clock.now = () => now;
  for (const f of [box.runOnce, box.start, box.stop]) f.mockClear();
});
afterEach(async () => {
  await app?.close();
  clock.now = () => Date.now();
  vi.restoreAllMocks();
});

const start = async (b: Browser) => {
  const res = await b.go("/api/attempts", { challengeId: "word-tools", assistant: { enabled: false } });
  return { status: res.status, body: (await res.json()) as any };
};
const limits = async (b: Browser) => (await (await b.go("/api/limits")).json()) as any;
const view = async (b: Browser, id: string) => (await (await b.go(`/api/attempts/${id}`)).json()) as any;
const save = async (b: Browser, id: string, file: string, content: string) => {
  const res = await b.go(`/api/attempts/${id}/file?path=${file}`, { content, baseVersion: null, force: true }, {}, "PUT");
  return { status: res.status, body: (await res.json()) as any };
};
const last = async (res: Response) => JSON.parse((await res.text()).trim().split("\n\n").at(-1)!.replace(/^[^]*?data: /, ""));
const abandon = (b: Browser, id: string) => b.go(`/api/attempts/${id}`, undefined, {}, "DELETE");
/** A round's sandbox ran, as the cloud service's part of the server tells it. */
const ran = (id: string, from: number, to: number) => countSandboxUse(app.deps, { attemptId: id, kind: "round", from, to, vcpu: 2, gib: 2 });
const finish = async (b: Browser, id: string) => {
  expect(await last(await b.go(`/api/attempts/${id}/finish`, {}))).toMatchObject({ status: "scored", score: { passed: 1 } });
  await b.go(`/api/attempts/${id}/explanations`, { skip: true });
  return (await (await b.go(`/api/attempts/${id}/report`)).json()) as { finalScore: unknown; notes: string[] };
};

describe("the settings", () => {
  it("have the defaults of the plan, also when they are empty", () => {
    const normal = { roundsPerDay: 2, openRounds: 1, roundHours: 3, serviceHoursPerDay: 20, roundStorageBytes: 20 * 1024 * 1024, databaseBytes: 1000 * 1024 * 1024, roundsEndAt: null, notFor: [], promo: null };
    expect(readLimits({})).toEqual(normal);
    expect(readLimits({ LIMIT_ROUND_HOURS: " " })).toEqual(normal);
    expect(readLimits({ LIMIT_ROUND_HOURS: "0.5", LIMIT_ROUNDS_PER_DAY: "5" })).toMatchObject({ roundHours: 0.5, roundsPerDay: 5 });
  });
  it.each([
    ["LIMIT_ROUNDS_PER_DAY", "0"], ["LIMIT_ROUNDS_PER_DAY", "1.5"], ["LIMIT_OPEN_ROUNDS", "none"], ["LIMIT_ROUND_HOURS", "-1"],
    ["LIMIT_SERVICE_HOURS_PER_DAY", "Infinity"], ["LIMIT_ROUND_STORAGE_MB", "20MB"],
    ["LIMIT_NOT_FOR", "someone"], ["LIMIT_NOT_FOR", "12 34"], ["LIMIT_NOT_FOR", "12,,34"], ["LIMIT_NOT_FOR", "0"],
    ["PROMO_CODE", "short"], ["PROMO_CODE", "with a space"], ["PROMO_ROUNDS_PER_DAY", "0"],
    ["ROUNDS_UNTIL", "soon"], ["ROUNDS_UNTIL", "2027-02-30"], ["ROUNDS_UNTIL", "31.01.2027"], ["ROUNDS_UNTIL", "2027-1-31"],
  ])("%s=%s stops the start", async (name, value) => {
    await expect(hostedApp({}, { [name]: value })).rejects.toThrow(name);
  });
});

describe("rounds of one person", () => {
  beforeEach(async () => { app = await hostedApp({ sandbox: box }, NORMAL); });

  it("ten starts at the same moment give one round, and leave nothing of the others", async () => {
    const b = await app.signedIn();
    const all = await Promise.all(Array.from({ length: 10 }, () => start(b)));
    expect(all.map((r) => r.status).sort()).toEqual([201, ...Array(9).fill(409)]);
    expect(all.find((r) => r.status === 409)!.body).toEqual({ error: "You have a round in progress. Finish or end it, then start another one.", limit: "open", again: null });
    expect(box.start).toHaveBeenCalledTimes(1);
    expect(box.stop).not.toHaveBeenCalled();
    expect(fs.readdirSync(path.dirname(app.deps.store.attemptDir("abcdef")))).toHaveLength(1);
    expect(await app.db.query("select rounds from daily_use")).toEqual([{ rounds: 1 }]);
  });

  it("the third of a day is refused until midnight in UTC, also after a restart, and somebody else's is not", async () => {
    const b = await app.signedIn();
    expect(await limits(b)).toEqual({ roundsPerDay: 2, roundsLeft: 2, refusal: null, until: null, promo: false, contact: null });
    for (const left of [1, 0]) {
      const { body } = await start(b);
      expect(await limits(b)).toMatchObject({ roundsLeft: left, refusal: { limit: "open", again: null } });
      expect((await abandon(b, body.id)).status).toBe(200);
    }
    const refusal = { limit: "rounds", again: "2027-01-11T00:00:00.000Z" };
    const error = "You have started 2 rounds today, which is the most for one day.";
    expect(await start(b)).toEqual({ status: 429, body: { ...refusal, error } });
    expect(await limits(b)).toEqual({ roundsPerDay: 2, roundsLeft: 0, refusal: { ...refusal, message: error }, until: null, promo: false, contact: null });
    // Nothing about it is only in memory: what is counted is in the table.
    expect(await app.db.query("select day::text, rounds from daily_use")).toEqual([{ day: "2027-01-10", rounds: 2 }]);
    now = Date.parse("2027-01-10T23:59:59Z");
    expect((await start(b)).status).toBe(429);
    now = Date.parse("2027-01-11T00:00:00Z");
    expect((await start(b)).status).toBe(201);
    expect((await start(await app.signedIn(2))).status).toBe(201);
  });

  it("the person in the table is a code, which an account made again with the same GitHub account gets too", async () => {
    const b = await app.signedIn();
    await abandon(b, (await start(b)).body.id);
    const [before] = await app.db.query<{ person: string }>("select person from daily_use");
    expect(before.person).toMatch(/^[\w-]{43}$/);
    await app.db.query(`delete from "user"`);
    const again = await app.signedIn();
    expect((await start(again)).status).toBe(201);
    expect(await app.db.query("select person, rounds from daily_use")).toEqual([{ ...before, rounds: 2 }]);
  });

  it("the page learns whom to write to, when that is set", async () => {
    await app.close();
    app = await hostedApp({ sandbox: box }, { ...NORMAL, CONTACT_EMAIL: "me@example.com" });
    expect(await limits(await app.signedIn())).toMatchObject({ contact: "me@example.com" });
  });

  it("a start that failed does not count", async () => {
    const b = await app.signedIn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (let i = 0; i < 3; i++) {
      box.start.mockRejectedValueOnce(new SandboxError("The cloud sandbox could not be reached. Try again in a moment."));
      expect((await start(b)).status).toBe(503);
    }
    expect(await limits(b)).toEqual({ roundsPerDay: 2, roundsLeft: 2, refusal: null, until: null, promo: false, contact: null });
    await abandon(b, (await start(b)).body.id);
    expect((await start(b)).status).toBe(201);
  });

  it("one whose time is up, or whose challenge is gone, is not in the way", async () => {
    const b = await app.signedIn();
    const { body } = await start(b);
    await app.deps.store.update(body.id, { deadline: new Date(now + 1000).toISOString() });
    expect((await limits(b)).refusal).toMatchObject({ limit: "open" });
    await app.deps.store.update(body.id, { deadline: new Date(now - 1000).toISOString() });
    expect((await limits(b)).refusal).toBeNull();
    await app.deps.store.update(body.id, { deadline: undefined, challengeId: "no-longer-there" });
    expect((await limits(b)).refusal).toBeNull();
  });

  it("removes the counts after two days, and only those", async () => {
    await app.db.query("insert into daily_use (day, person) values ('2027-01-08', 'a'), ('2027-01-09', 'b'), ('2027-01-10', 'c')");
    await app.deps.limits!.tidy();
    expect(await app.db.query("select person from daily_use order by 1")).toEqual([{ person: "b" }, { person: "c" }]);
  });
});

describe("a promo code", () => {
  const CODE = "Friends_of-2027";
  const enter = async (b: Browser, code: unknown) => {
    const res = await b.go("/api/promo", { code });
    return { status: res.status, body: (await res.json()) as any };
  };
  const again = async (env: Record<string, string>) => {
    // The same database with other settings, as after a restart.
    const { Limits } = await import("../src/limits.js");
    const { secretFor } = await import("../src/config.js");
    const [{ owner }] = await app.db.query<{ owner: string }>("select owner from promo_uses");
    return new Limits(readLimits(env), secretFor("daily use", "s".repeat(43))).standing(app.db, owner);
  };
  beforeEach(async () => { app = await hostedApp({ sandbox: box }, { ...NORMAL, PROMO_CODE: CODE }); });

  it("gives whoever enters it ten rounds a day, and nobody else", async () => {
    const [b, other] = [await app.signedIn(1), await app.signedIn(2)];
    expect(await limits(b)).toMatchObject({ roundsPerDay: 2, promo: true });
    for (let i = 0; i < 2; i++) await abandon(b, (await start(b)).body.id);
    expect((await start(b)).status).toBe(429);
    expect(await enter(b, " friends_OF-2027 ")).toEqual({ status: 200, body: { roundsPerDay: 10, roundsLeft: 8, refusal: null, until: null, promo: false, contact: null } });
    for (let i = 0; i < 8; i++) await abandon(b, (await start(b)).body.id);
    expect(await start(b)).toMatchObject({ status: 429, body: { limit: "rounds", error: "You have started 10 rounds today, which is the most for one day." } });
    now += 24 * HOUR;
    expect(await limits(b)).toMatchObject({ roundsPerDay: 10, roundsLeft: 10 });
    expect(await limits(other)).toMatchObject({ roundsPerDay: 2, roundsLeft: 2, promo: true });
  });

  it("changes no other limit", async () => {
    const b = await app.signedIn();
    await enter(b, CODE);
    const { body: { id } } = await start(b);
    expect(await start(b)).toMatchObject({ status: 409, body: { limit: "open" } });
    await abandon(b, id);
    await app.deps.store.addCloudUse(id, "runs", { from: now - 12 * HOUR, to: now + 9 * HOUR, vcpu: 2, gib: 2 });
    expect(await start(b)).toMatchObject({ status: 429, body: { limit: "hours" } });
  });

  it("a wrong one is refused and nothing is kept", async () => {
    const b = await app.signedIn();
    for (const code of ["friends_of-2026", "", undefined, 7, [CODE], { code: CODE }]) {
      expect(await enter(b, code)).toEqual({ status: 400, body: { error: "This promo code is not valid." } });
    }
    expect(await app.db.query("select 1 from promo_uses")).toEqual([]);
    expect((await limits(b)).roundsPerDay).toBe(2);
  });

  it("only somebody who is signed in can enter it, from the page itself", async () => {
    const send = (headers: Record<string, string>) => fetch(`http://${app.host}/api/promo`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ code: CODE }) });
    const b = await app.signedIn();
    expect((await send({ cookie: b.cookie, origin: "https://elsewhere.example.com" })).status).toBe(403);
    expect((await send({ origin: "https://rehearse.example.com" })).status).toBeGreaterThanOrEqual(401);
    expect(await app.db.query("select 1 from promo_uses")).toEqual([]);
  });

  it("is not stored as it is, entering it twice changes nothing, and it goes with the account", async () => {
    const b = await app.signedIn();
    await enter(b, CODE);
    expect(await enter(b, CODE)).toMatchObject({ status: 200, body: { roundsPerDay: 10 } });
    const rows = await app.db.query("select code from promo_uses");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows).toLowerCase()).not.toContain("friends");
    expect((await b.go("/api/account", undefined, {}, "DELETE")).status).toBe(200);
    expect(await app.db.query("select 1 from promo_uses")).toEqual([]);
  });

  it("ends for everybody when it is changed or taken away", async () => {
    await enter(await app.signedIn(), CODE);
    expect(await again({ PROMO_CODE: CODE.toUpperCase() })).toMatchObject({ roundsPerDay: 10, promo: false });
    expect(await again({ PROMO_CODE: "another-code" })).toMatchObject({ roundsPerDay: 2, promo: true });
    expect(await again({})).toMatchObject({ roundsPerDay: 2, promo: false });
  });

  it("never gives fewer rounds than everybody has", async () => {
    await enter(await app.signedIn(), CODE);
    expect(await again({ PROMO_CODE: CODE, LIMIT_ROUNDS_PER_DAY: "12" })).toMatchObject({ roundsPerDay: 12, promo: false });
  });

  it("without one, the page does not speak of it and none is valid", async () => {
    await app.close();
    app = await hostedApp({ sandbox: box }, NORMAL);
    const b = await app.signedIn();
    expect((await limits(b)).promo).toBe(false);
    expect((await enter(b, "")).status).toBe(400);
  });
});

describe("an account without limits", () => {
  beforeEach(async () => { app = await hostedApp({ sandbox: box }, { ...NORMAL, LIMIT_NOT_FOR: "7, 12", ROUNDS_UNTIL: "2027-01-10" }); });

  it("starts rounds although each limit is reached, and nobody else does", async () => {
    const [owner, other] = [await app.signedIn(12), await app.signedIn(1)];
    for (let i = 0; i < 4; i++) expect((await start(owner)).status).toBe(201);
    expect(await limits(owner)).toEqual({ roundsPerDay: 2, roundsLeft: null, refusal: null, until: null, promo: false, contact: null });
    expect((await start(other)).status).toBe(201);
    expect(await start(other)).toMatchObject({ status: 409, body: { limit: "open" } });
    // The shared hours are used up, by the owner too.
    const { body: { id } } = await start(owner);
    await app.deps.store.addCloudUse(id, "runs", { from: now - 12 * HOUR, to: now + 9 * HOUR, vcpu: 2, gib: 2 });
    expect(await start(await app.signedIn(2))).toMatchObject({ status: 429, body: { limit: "hours" } });
    expect((await start(owner)).status).toBe(201);
    // After the last day.
    now = Date.parse("2027-01-11T00:00:00Z");
    expect(await start(other)).toMatchObject({ status: 403, body: { limit: "ended" } });
    expect((await start(owner)).status).toBe(201);
  });

  it("an account whose number only begins or ends like it has limits", async () => {
    for (const id of [1, 2, 712, 120]) expect((await limits(await app.signedIn(id))).roundsLeft).toBe(2);
  });

  it("its rounds have no limit of sandbox time, and those of others do", async () => {
    const [owner, other] = [await app.signedIn(12), await app.signedIn(1)];
    const mine = (await start(owner)).body.id;
    const theirs = (await start(other)).body.id;
    for (const id of [mine, theirs]) await ran(id, now, now + 3 * HOUR);
    expect(await view(owner, mine)).toMatchObject({ sandbox: "running", sandboxTimeUp: false });
    expect(await view(other, theirs)).toMatchObject({ sandboxTimeUp: true });
    expect(JSON.stringify(await view(owner, mine))).not.toContain("noLimits");
    expect((await finish(owner, mine)).finalScore).toMatchObject({ passed: 1 });
  });
});

describe("the last day for new rounds", () => {
  const LAST = { ROUNDS_UNTIL: "2027-01-31" };
  const END = "2027-02-01T00:00:00.000Z";

  it("is said two weeks before, and rounds start until it is over", async () => {
    app = await hostedApp({ sandbox: box }, LAST);
    const b = await app.signedIn();
    now = Date.parse("2027-01-17T23:59:59Z");
    expect(await limits(b)).toMatchObject({ refusal: null, until: null, promo: false, contact: null });
    now = Date.parse("2027-01-18T00:00:00Z");
    expect(await limits(b)).toMatchObject({ refusal: null, until: END });
    for (const at of ["2027-01-30T12:00:00Z", "2027-01-31T00:00:00Z", "2027-01-31T23:59:59Z"]) {
      now = Date.parse(at);
      expect(await limits(b), at).toMatchObject({ refusal: null, until: END });
      expect((await start(b)).status, at).toBe(201);
    }
  });

  it("after it nothing starts, an open round is played to its report, and older ones still open", async () => {
    app = await hostedApp({ sandbox: box }, LAST);
    const b = await app.signedIn();
    now = Date.parse("2027-01-31T23:00:00Z");
    const [done, open] = [(await start(b)).body.id, (await start(b)).body.id];
    await finish(b, done);
    now = Date.parse(END);
    const error = "No new rounds can start for now. Rounds in progress go on, and your reports and replays stay here.";
    // Also with a round in progress: ending it would not help.
    expect(await limits(b)).toMatchObject({ refusal: { limit: "ended", again: null, message: error }, until: null, promo: false, contact: null });
    expect(await start(b)).toEqual({ status: 403, body: { limit: "ended", again: null, error } });
    expect(box.start).toHaveBeenCalledTimes(2);
    expect(await last(await b.go(`/api/attempts/${open}/test-runs`, {}))).toMatchObject({ status: "scored" });
    expect((await finish(b, open)).finalScore).toMatchObject({ passed: 1 });
    for (const what of ["report", "replay"]) expect((await b.go(`/api/attempts/${done}/${what}`)).status, what).toBe(200);
  });

  it("a day's limit reached on it does not promise a round tomorrow", async () => {
    app = await hostedApp({ sandbox: box }, { ...LAST, ...NORMAL });
    const b = await app.signedIn();
    for (const day of ["2027-01-30", "2027-01-31"]) {
      now = Date.parse(`${day}T12:00:00Z`);
      for (let i = 0; i < 2; i++) await abandon(b, (await start(b)).body.id);
      expect((await limits(b)).refusal, day).toMatchObject({ limit: "rounds", again: day === "2027-01-30" ? "2027-01-31T00:00:00.000Z" : null });
    }
  });
});

describe("sandbox time", () => {
  beforeEach(async () => { app = await hostedApp({ sandbox: box }, NORMAL); });

  it("of everybody: new rounds are refused for the day, and an open one is played to its end", async () => {
    const [one, two] = [await app.signedIn(1), await app.signedIn(2)];
    const { body: { id } } = await start(one);
    // Somebody's sandboxes ran for 21 hours, of which 19.5 were today.
    const other = (await start(await app.signedIn(3))).body.id;
    now = NOON + 9.5 * HOUR;
    await app.deps.store.addCloudUse(other, "runs", { from: now - 23 * HOUR, to: now - 2 * HOUR, vcpu: 2, gib: 2 });
    expect(await app.db.query("select day::text, seconds from daily_use where person = 'everybody' order by 1")).toEqual([
      { day: "2027-01-09", seconds: 1.5 * 3600 }, { day: "2027-01-10", seconds: 19.5 * 3600 },
    ]);
    expect((await limits(two)).refusal).toBeNull();
    // Told again with a later end, only what is new counts.
    await app.deps.store.addCloudUse(other, "runs", { from: now - 23 * HOUR, to: now - 1.5 * HOUR, vcpu: 2, gib: 2 });
    expect(await start(two)).toEqual({
      status: 429, body: { limit: "hours", again: "2027-01-11T00:00:00.000Z", error: "The free sandbox time that everybody shares is used up for today. Rounds in progress go on." },
    });
    expect(await last(await one.go(`/api/attempts/${id}/test-runs`, {}))).toMatchObject({ status: "scored" });
    expect((await finish(one, id)).finalScore).toMatchObject({ passed: 1 });
    now = Date.parse("2027-01-11T00:00:00Z");
    expect((await start(two)).status).toBe(201);
  });

  it("of a round: the terminal and new test runs stop, and it is edited, finished and scored", async () => {
    const b = await app.signedIn();
    const { body: { id } } = await start(b);
    const t = await app.terminal(b, id);
    await ran(id, now, now + 2.9 * HOUR);
    expect(await view(b, id)).toMatchObject({ sandbox: "running", sandboxTimeUp: false });
    // Something that was changed in the terminal, and that no test run has seen.
    fs.writeFileSync(path.join(workspaceDir(app.deps.store, id), "from-terminal.txt"), "typed");
    await ran(id, now, now + 3 * HOUR);
    expect(await t.closed).toBe(1000);
    expect(t.seen.messages.at(-1)).toMatchObject({ type: "exit", message: expect.stringContaining("all of its sandbox time") });
    expect(box.stop).toHaveBeenCalledTimes(1);

    expect(await view(b, id)).toMatchObject({ status: "active", sandbox: "missing", sandboxTimeUp: true });
    const again = await app.terminal(b, id);
    expect(await again.closed).toBe(4001);
    const run = await b.go(`/api/attempts/${id}/test-runs`, {});
    expect([run.status, await run.json()]).toEqual([409, { error: expect.stringContaining("finish the round for your report"), sandboxTimeUp: true }]);
    expect(box.start).toHaveBeenCalledTimes(1);

    // The disk is lost: what was changed in the terminal comes from the log, with what was saved since.
    expect((await save(b, id, "later.txt", "saved")).status).toBe(200);
    await app.deps.flush!();
    fs.rmSync(app.deps.store.attemptDir(id), { recursive: true, force: true });
    expect(await view(b, id)).toMatchObject({ filesRestored: null, sandboxTimeUp: true });
    const file = async (p: string) => ((await (await b.go(`/api/attempts/${id}/file?path=${p}`)).json()) as any).content;
    expect([await file("from-terminal.txt"), await file("later.txt")]).toEqual(["typed", "saved"]);

    const report = await finish(b, id);
    expect(report.finalScore).toMatchObject({ passed: 1 });
    expect(report.notes.join(" ")).toContain("used all of its sandbox time");
    expect(report.notes.join(" ")).not.toContain("lost its copy");
  });

  it("of a round, after a restart: it is noticed when the round is opened, and a sandbox that does not answer is asked again", async () => {
    const b = await app.signedIn();
    const { body: { id } } = await start(b);
    await app.deps.store.addCloudUse(id, "round", { from: now, to: now + 4 * HOUR, vcpu: 2, gib: 2 });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const pull = vi.spyOn(box, "pull").mockRejectedValueOnce(new SandboxError("no answer"));
    app.deps.sandbox = box;
    expect(await view(b, id)).toMatchObject({ sandboxTimeUp: true, sandbox: "missing" });
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    expect(box.stop).not.toHaveBeenCalled();
    await view(b, id);
    await vi.waitFor(async () => expect((await app.deps.store.get(id))!.sandboxTimeUp).toBeDefined());
    expect(pull).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(box.stop).toHaveBeenCalledTimes(1));
    expect((await finish(b, id)).finalScore).toMatchObject({ passed: 1 });
  });
});

describe("what is stored of a round", () => {
  const MB = 1024 * 1024;
  beforeEach(async () => { app = await hostedApp({ sandbox: box }, { LIMIT_ROUND_STORAGE_MB: "4" }); });
  /** Everything in the database about the round. */
  const stored = async (id: string) => {
    const [{ bytes }] = await app.db.query<{ bytes: number }>(
      `select ((select coalesce(sum(octet_length(content)), 0) from round_contents where round = $1)
             + (select coalesce(sum(octet_length(data::text)), 0) from round_events where round = $1)
             + (select coalesce(sum(octet_length(output)), 0) from round_runs where round = $1)
             + (select coalesce(sum(octet_length(archive)), 0) from round_start where round = $1))::float8 as bytes`, [id],
    );
    return bytes;
  };

  it("large files again and again stop adding to the database, saving goes on, and the round is scored", async () => {
    const b = await app.signedIn();
    const { body: { id } } = await start(b);
    const contents = Array.from({ length: 10 }, () => randomBytes(700_000).toString("base64").slice(0, 900_000));
    const told: boolean[] = [];
    for (const c of contents) {
      const { status, body } = await save(b, id, "big.txt", c);
      expect(status).toBe(200);
      await app.deps.flush!();
      told.push(body.storageFull);
    }
    expect(await stored(id)).toBeLessThan(4 * MB);
    expect(await stored(id)).toBeGreaterThan(2 * MB);
    expect(told[0]).toBe(false);
    expect(told.at(-1)).toBe(true);
    // One that is stored already is no loss, and a small one still fits.
    const before = await stored(id);
    await save(b, id, "big.txt", contents[0]);
    await app.deps.flush!();
    expect((await stored(id)) - before).toBeLessThan(1000);

    expect((await view(b, id)).storageFull).toBe(true);
    await save(b, id, "big.txt", contents.at(-1)!);
    const report = await finish(b, id);
    expect(report.finalScore).toMatchObject({ passed: 1 });
    expect(report.notes.join(" ")).toContain("later versions of files are missing from the replay");
    expect(fs.readFileSync(path.join(workspaceDir(app.deps.store, id), "big.txt"), "utf8")).toBe(contents.at(-1));
    // The replay says so for the file, instead of failing.
    const { steps } = (await (await b.go(`/api/attempts/${id}/replay`)).json()) as { steps: { seq: number }[] };
    const shown = await b.go(`/api/attempts/${id}/replay/file?at=${steps.at(-1)!.seq}&path=big.txt`);
    expect([shown.status, await shown.json()]).toEqual([200, expect.objectContaining({ kept: false, content: null })]);
  });

  it("log entries without end stop too, and those that scoring needs do not", async () => {
    const b = await app.signedIn();
    const { body: { id } } = await start(b);
    const { store } = app.deps;
    const command = "x".repeat(100_000);
    for (let i = 0; i < 60; i++) void store.appendEvent(id, "terminal-cmd", { command, i });
    await app.deps.flush!();
    expect(await stored(id)).toBeLessThan(4 * MB);
    const count = (await store.readEvents(id)).filter((e) => e.type === "terminal-cmd").length;
    expect(count).toBeGreaterThan(30);
    expect((await finish(b, id)).finalScore).toMatchObject({ passed: 1 });
    expect((await store.readEvents(id)).map((e) => e.type)).toEqual(expect.arrayContaining(["finish", "test-run", "report", "attempt-end"]));
  });
});
