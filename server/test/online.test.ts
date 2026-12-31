import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetAlerts } from "../src/alert.js";
import { clock } from "../src/clock.js";
import { readLimits, ROOT } from "../src/config.js";
import { countSandboxUse } from "../src/sandboxTime.js";
import { describeStatus, readStatus } from "../src/status.js";
import { stubSandbox } from "./helpers.js";
import { hostedApp } from "./hostedApp.js";

// What the owner of the public service uses: its settings, its numbers, and the lines that become emails.

const { checkOnline, makeOnlineFile, readOnlineFile }: typeof import("../../scripts/online.js") = await import(path.join(ROOT, "scripts/online.ts"));
const { sendSettings }: typeof import("../../scripts/secrets-hosted.js") = await import(path.join(ROOT, "scripts/secrets-hosted.ts"));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-online-")));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const GOOD = {
  PUBLIC_URL: "https://rehearse.my-own.test", DATABASE_URL: "postgresql://u:db-pass@ep-one.example.com/n", GITHUB_CLIENT_ID: "online-id", GITHUB_CLIENT_SECRET: "github-secret",
  E2B_API_KEY: "e2b_key", REHEARSE_SECRET: "s".repeat(43), PUBLIC_SERVICE: "on", SIGN_UPS: "closed", ROUNDS_UNTIL: "2027-01-31",
};

describe("the settings of the public service", () => {
  it("the file is made once, only its owner can read it, and git never takes it", () => {
    const file = path.join(tmp, ".env.online");
    expect(makeOnlineFile(file)).toBe(true);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const made = readOnlineFile(file);
    expect(made.REHEARSE_SECRET).toMatch(/^[\w-]{43}$/);
    expect(made).toMatchObject({ PUBLIC_SERVICE: "on", SIGN_UPS: "closed", ROUNDS_UNTIL: "2027-01-31" });
    expect(() => checkOnline(made, {})).toThrow(/E2B_API_KEY is missing in \.env\.online/);
    expect(makeOnlineFile(file), "an existing one is left alone").toBe(false);
    expect(readOnlineFile(file)).toEqual(made);
    expect(execFileSync("git", ["check-ignore", ".env.online"], { cwd: ROOT, encoding: "utf8" }).trim()).toBe(".env.online");
  });

  it("only what the server uses is sent", () => {
    const { send, left } = checkOnline({ ...GOOD, GEMINI_API_KEY: "my-own-key", LIMIT_ROUNDS_PER_DAY: "3", LIMIT_OPEN_ROUNDS: " ", CONTACT_EMAIL: "me@example.com", PROMO_CODE: "friends-of-2027", PROMO_ROUNDS_PER_DAY: "10" }, {});
    expect([...send.keys()].sort()).toEqual([...Object.keys(GOOD), "LIMIT_ROUNDS_PER_DAY", "CONTACT_EMAIL", "PROMO_CODE", "PROMO_ROUNDS_PER_DAY"].sort());
    expect(left).toEqual(["GEMINI_API_KEY"]);
  });

  it.each([
    ["a missing one", { GITHUB_CLIENT_SECRET: "" }, "GITHUB_CLIENT_SECRET"],
    ["an address without https", { PUBLIC_URL: "http://localhost:5173" }, "PUBLIC_URL"],
    ["the address of the guide", { PUBLIC_URL: "https://rehearse.example.com" }, "PUBLIC_URL"],
    ["a service that nobody can reach", { PUBLIC_SERVICE: "off" }, "PUBLIC_SERVICE"],
    ["a wrong contact address", { CONTACT_EMAIL: "me@example" }, "CONTACT_EMAIL"],
    ["two contact addresses", { CONTACT_EMAIL: "me@example.com,you@example.com" }, "CONTACT_EMAIL"],
    ["a promo code that is easy to guess", { PROMO_CODE: "abc" }, "PROMO_CODE"],
    ["a wrong limit", { LIMIT_ROUND_HOURS: "lots" }, "LIMIT_ROUND_HOURS"],
    ["a pooled database", { DATABASE_URL: "postgresql://u:db-pass@ep-one-pooler.example.com/n" }, "pooled"],
    ["the database one develops with", { DATABASE_URL: "postgresql://u:own-pass@dev.example.com/n" }, "the one you develop with"],
  ])("refuses %s, by name and never with a value", (_what, change, name) => {
    let message = "";
    try { checkOnline({ ...GOOD, ...change }, { DATABASE_URL: "postgresql://u:own-pass@dev.example.com/n" }); } catch (e) { message = (e as Error).message; }
    expect(message).toContain(name);
    expect(message).not.toMatch(/\.env(?!\.online|\.example)/);
    for (const secret of ["db-pass", "own-pass", "github-secret", "e2b_key", "sssss"]) expect(message).not.toContain(secret);
  });

  it("sends what is new or changed, prints names only, and deletes nothing", () => {
    const there = new Map([["PUBLIC_URL", GOOD.PUBLIC_URL], ["DATABASE_URL", "postgresql://old"], ["LIMIT_OPEN_ROUNDS", "2"]]);
    const lines: string[] = [];
    const put = vi.fn((name: string, value: string) => void there.set(name, value));
    sendSettings(checkOnline(GOOD, {}).send, { all: () => new Map(there), put }, (l) => lines.push(l));
    const text = lines.join("\n");
    expect(put).toHaveBeenCalledTimes(Object.keys(GOOD).length - 1);
    expect(there.get("DATABASE_URL")).toBe(GOOD.DATABASE_URL);
    expect(text).toMatch(/PUBLIC_URL +the same/);
    expect(text).toMatch(/DATABASE_URL +changed/);
    expect(text).toMatch(/E2B_API_KEY +new/);
    expect(text).toMatch(/delete-parameter .*LIMIT_OPEN_ROUNDS/);
    for (const value of Object.values(GOOD).filter((v) => v.length > 6)) expect(text).not.toContain(value);
  });
});

describe("numbers and alerts", () => {
  let app: Awaited<ReturnType<typeof hostedApp>> | undefined;
  let now = Date.parse("2027-01-10T12:00:00Z");
  let errors: ReturnType<typeof vi.spyOn>;
  const alerts = () => errors.mock.calls.map((c: unknown[]) => String(c[0])).filter((l: string) => l.startsWith("[alert]"));
  beforeEach(() => {
    now = Date.parse("2027-01-10T12:00:00Z");
    clock.now = () => now;
    forgetAlerts();
    errors = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
    clock.now = () => Date.now();
    vi.restoreAllMocks();
  });
  const begin = async (env: Record<string, string>) => {
    app = await hostedApp({ sandbox: { ...stubSandbox(), start: async () => {}, stop: async () => {} } as never }, env);
    const person = await app.signedIn();
    const res = await person.go("/api/attempts", { challengeId: "word-tools", assistant: { enabled: false } });
    expect(res.status).toBe(201);
    return { app, id: ((await res.json()) as { id: string }).id };
  };
  const ran = (id: string, hours: number) => countSandboxUse(app!.deps, { attemptId: id, kind: "round", from: now, to: now + hours * 3600_000, vcpu: 2, gib: 2 });

  it("the numbers are those of the database, and name nobody", async () => {
    const { app, id } = await begin({ LIMIT_ROUND_HOURS: "9" });
    await ran(id, 1.5);
    const status = await readStatus(app.db, now);
    expect(status).toMatchObject({ day: "2027-01-10", people: 1, roundsStarted: 1, hoursUsed: 1.5, accounts: 1, roundsOpen: 1, roundsKept: 1 });
    expect(status.databaseMb).toBeGreaterThan(1);
    const text = describeStatus(status, readLimits({ ROUNDS_UNTIL: "2027-01-31" }), false);
    expect(text).toMatch(/Sandbox time today +1\.5 h +of 20 h for everybody/);
    expect(text).toMatch(/Last day for new rounds +2027-01-31/);
    expect(text).not.toMatch(new RegExp(`${id}|example\\.com|One`));
  });

  it("tells the owner once when the shared time is nearly used", async () => {
    const { id } = await begin({ LIMIT_ROUND_HOURS: "20", LIMIT_SERVICE_HOURS_PER_DAY: "2" });
    await ran(id, 1.5);
    expect(alerts()).toEqual([]);
    now += 1.5 * 3600_000;
    await ran(id, 0.2);
    now += 0.2 * 3600_000;
    await ran(id, 0.2);
    expect(alerts()).toEqual(["[alert] Sandboxes ran for 1.7 of the 2 hours that everybody shares on one day."]);
  });

  it("tells the owner when the database gets full", async () => {
    await begin({ LIMIT_DATABASE_MB: "1" });
    await vi.waitFor(() => expect(alerts()).toEqual([expect.stringMatching(/^\[alert\] The database is \d+% full\.$/)]));
  });
});
