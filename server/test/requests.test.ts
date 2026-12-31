import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clock } from "../src/clock.js";
import { networkOf, PER_ADDRESS, PER_PERSON, PROMO_TRIES, RequestLimit } from "../src/requests.js";
import { hostedApp } from "./hostedApp.js";
import type { Browser } from "./people.js";

let now = Date.parse("2027-01-10T12:00:00Z");
beforeEach(() => { clock.now = () => now; });
afterEach(() => { clock.now = () => Date.now(); });

/** A request as the limiter sees it. */
const from = (address: string, headers: Record<string, string> = {}) => ({ headers, socket: { remoteAddress: address } }) as any;
const times = (n: number, f: () => void) => { for (let i = 0; i < n; i++) f(); };

describe("counting", () => {
  it("allows so many a minute, says how long to wait, and begins again after that", () => {
    const limit = new RequestLimit(false);
    times(PER_ADDRESS, () => limit.stranger(from("192.0.2.1")));
    now += 20_000;
    expect(() => limit.stranger(from("192.0.2.1"))).toThrow("Too many requests. Wait 40 seconds, then try again.");
    limit.stranger(from("192.0.2.2"));
    now += 40_000;
    limit.stranger(from("192.0.2.1"));
  });
  it("lets one person try only a few promo codes a minute", () => {
    const limit = new RequestLimit(false);
    times(PROMO_TRIES, () => limit.promo("one"));
    expect(() => limit.promo("one")).toThrow("Too many requests. Wait 60 seconds");
    limit.promo("two");
    limit.person("one");
  });
  it("behind CloudFront only its own header says who it is; elsewhere nobody can use it", () => {
    const online = new RequestLimit(true);
    const visitor = (address: string, forwarded: string) => from("10.0.0.1", { "cloudfront-viewer-address": address, "x-forwarded-for": forwarded });
    times(PER_ADDRESS, () => online.stranger(visitor(`192.0.2.1:${1000 + Math.floor(Math.random() * 9000)}`, String(Math.random()))));
    expect(() => online.stranger(visitor("192.0.2.1:7", "made-up"))).toThrow("Too many");
    online.stranger(visitor("192.0.2.2:7", "192.0.2.1"));
    const here = new RequestLimit(false);
    let n = 0;
    times(PER_ADDRESS, () => here.stranger(from("::ffff:127.0.0.1", { "cloudfront-viewer-address": `192.0.2.${n++}:1` })));
    expect(() => here.stranger(from("127.0.0.1"))).toThrow("Too many");
  });
  it("a whole IPv6 network counts as one", () => {
    expect(networkOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
    expect(networkOf("2001:0db8:0001:0002::9")).toBe("2001:db8:1:2");
    expect([networkOf("2001:db8::1"), networkOf("::1"), networkOf("2001:db8:1::")]).toEqual(["2001:db8:0:0", "0:0:0:0", "2001:db8:1:0"]);
    expect(networkOf("192.0.2.1")).toBe("192.0.2.1");
  });
  it("keeps no address, sign-in or person, and forgets everything after a minute", () => {
    const limit = new RequestLimit(false);
    limit.stranger(from("192.0.2.77"));
    limit.signIn(from("192.0.2.77", { cookie: "a=b; __Secure-rehearse.session_token=the-token.sig; c=d" }));
    limit.person("the-person");
    const { windows } = limit as unknown as { windows: Map<string, unknown> };
    expect(windows.size).toBe(3);
    expect(JSON.stringify([...windows])).not.toMatch(/192|the-token|the-person/);
    now += 61_000;
    limit.person("another");
    expect(windows.size).toBe(1);
  });
});

describe("at the server", () => {
  let app: Awaited<ReturnType<typeof hostedApp>>;
  beforeEach(async () => { app = await hostedApp({ requests: new RequestLimit(false) }); });
  afterEach(() => app.close());
  const status = async (b: Browser, path: string) => (await b.go(path)).status;

  it("a flood of one person is refused with the time to wait, and somebody else's round is as quick as before", async () => {
    const [one, two] = [await app.signedIn(1), await app.signedIn(2)];
    const id = await app.round(two);
    // Forty at a time, as many as the test's own connections can take.
    let left = PER_PERSON + 200;
    const answers: Response[] = [];
    const flood = Promise.all(Array.from({ length: 40 }, async () => {
      while (left-- > 0) {
        const r = await one.go("/api/me");
        await r.arrayBuffer();
        answers.push(r);
      }
    }));
    const waits: number[] = [];
    let done = false;
    void flood.then(() => { done = true; });
    do {
      const at = performance.now();
      expect(await status(two, `/api/attempts/${id}/tree`)).toBe(200);
      waits.push(performance.now() - at);
    } while (!done && waits.length < 200);
    await flood;
    const refused = answers.filter((r) => r.status === 429);
    expect(refused.length).toBeGreaterThanOrEqual(200);
    expect(refused[0].headers.get("retry-after")).toBe("60");
    expect(Math.max(...waits)).toBeLessThan(1000);
    const said = await one.go("/api/challenges");
    expect([said.status, await said.json()]).toEqual([429, { error: "Too many requests. Wait 60 seconds, then try again.", waitSeconds: 60 }]);
    // The terminal is another way in.
    const t = await app.terminal(one, id);
    expect(await t.closed).toBe(4001);
    expect(t.seen.messages[0].message).toContain("Too many requests");
  });

  it("a busy minute in two windows passes", async () => {
    const b = await app.signedIn();
    const id = await app.round(b);
    // What the page was seen to send, with ten open files. Nobody does more than this in a minute.
    const at = `/api/attempts/${id}`;
    const file = `${at}/file?path=README.md`;
    const files = (n: number) => Array<string>(n).fill(file);
    const minute = [
      ...Array(30).fill([`${at}/tree?auto=1`, ...files(10)]).flat(), // a command in a terminal, every two seconds
      ...Array(6).fill([`${at}/file?path=run`, at, ...files(10)]).flat(), // a test run
      ...files(2 * 12), // saves
      ...files(2 * 8), // files opened and noted, and prompts
      ...Array(2 * 15).fill("/api/health"),
    ];
    expect(minute.length).toBeGreaterThan(450);
    const seen = new Set<number>();
    for (let i = 0; i < minute.length; i += 40) for (const s of await Promise.all(minute.slice(i, i + 40).map((p) => status(b, p)))) seen.add(s);
    expect([...seen]).not.toContain(429);
    expect([...seen].every((s) => s < 500)).toBe(true);
  });

  it("strangers are counted by their address, on every way in, and those who are signed in go on", async () => {
    const b = await app.signedIn();
    const stranger = Object.assign(await app.signedIn(2), { cookies: new Map() });
    const seen = new Set<number>();
    for (let i = 0; i < PER_ADDRESS; i++) seen.add(await status(stranger, ["/api/me", "/api/challenges", "/api/auth/get-session"][i % 3]));
    expect(seen).toContain(429);
    expect(await status(stranger, "/api/challenges")).toBe(429);
    const t = await app.terminal(stranger, "abcdef");
    expect(await t.closed).toBe(4001);
    expect(t.seen.messages[0].message).toContain("Too many requests");
    expect(await status(stranger, "/api/health/live")).toBe(200);
    expect(await status(b, "/api/challenges")).toBe(200);
  });

  it("no address is stored: not in any table", async () => {
    const b = await app.signedIn();
    await app.round(b);
    const tables = await app.db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public'");
    const all = await Promise.all(tables.map(({ t }) => app.db.query(`select * from "${t}"`)));
    expect(tables.map(({ t }) => t)).toContain("daily_use");
    expect(JSON.stringify(all)).not.toMatch(/127\.0\.0\.1|::1/);
  });
});
