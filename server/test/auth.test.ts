// GitHub is a stand-in, and Postgres runs inside the test process.
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMigrations } from "better-auth/db/migration";
import { authOptions, makeAuth, type AuthSettings } from "../src/accounts/auth.js";
import { databaseOn } from "../src/store/db.js";
import { migrate } from "../src/store/migrate.js";
import { Browser as AnyBrowser, standIn, TOKEN, URL_ } from "./people.js";
import { pglitePool } from "./pglitePool.js";

/** A browser whose requests go straight to the library. */
class Browser extends AnyBrowser {
  constructor(auth: ReturnType<typeof makeAuth>) { super((path, init) => auth.handler(new Request(URL_ + path, init))); }
}

describe("sign-in", () => {
  let db: PGlite, s: AuthSettings, auth: ReturnType<typeof makeAuth>;
  beforeEach(async () => {
    db = new PGlite();
    s = { pool: pglitePool(db), secret: "a".repeat(40), publicUrl: URL_, github: { clientId: "github-id", clientSecret: "x" }, signUps: true };
    await migrate(databaseOn(s.pool));
    auth = makeAuth(s);
  });
  afterEach(async () => { vi.unstubAllGlobals(); await db.close(); });
  const count = async (t: string) => Number((await db.query<{ n: number }>(`select count(*)::int n from "${t}"`)).rows[0].n);

  it("has every table and column the library expects", async () => {
    const { toBeCreated, toBeAdded } = await getMigrations(authOptions(s));
    expect([toBeCreated, toBeAdded]).toEqual([[], []]);
  });
  it("makes an account, returns to the address asked for and accepts the session", async () => {
    standIn({ github: { id: 1, email: "one@example.com", verified: true } });
    const b = new Browser(auth);
    const { url, location } = await b.signIn("github");
    expect(url.searchParams.get("scope")).toBe("user:email");
    expect(url.searchParams.get("redirect_uri")).toBe(`${URL_}/api/auth/callback/github`);
    expect(location).toBe("/app/#/attempt/abc123");
    expect((await b.me())!.user).toMatchObject({ email: "one@example.com" });
    expect(await new Browser(auth).me()).toBeNull();
  });
  it("while sign-ups are closed, a new person gets no account and the page is told why; one who has an account signs in", async () => {
    standIn({ github: { id: 1, email: "one@example.com", verified: true } });
    await new Browser(auth).signIn("github");
    const closed = makeAuth({ ...s, signUps: false });
    const again = new Browser(closed);
    expect((await again.signIn("github")).location).toBe("/app/#/attempt/abc123");
    expect((await again.me())!.user.email).toBe("one@example.com");
    const before = [await count("user"), await count("account"), await count("session")];
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    standIn({ github: { id: 2, email: "two@example.com", verified: true } });
    const b = new Browser(closed);
    expect(new URL((await b.signIn("github")).location, URL_).searchParams.get("error")).toBe("signup_disabled");
    expect(await b.me()).toBeNull();
    expect([await count("user"), await count("account"), await count("session")]).toEqual(before);
    expect(JSON.stringify(quiet.mock.calls)).not.toContain("two@");
    quiet.mockRestore();
  });
  it("does not accept a changed cookie", async () => {
    standIn({ github: { id: 1, email: "one@example.com", verified: true } });
    const b = new Browser(auth);
    await b.signIn("github");
    for (const k of [...b.cookies.keys()]) {
      const v = b.cookies.get(k)!;
      b.cookies.set(k, (v[4] === "A" ? "B" : "A") + v.slice(1));
    }
    expect(await b.me()).toBeNull();
  });
  it("keeps no access key and no picture", async () => {
    standIn({ github: { id: 1, email: "one@example.com", verified: true } });
    await new Browser(auth).signIn("github");
    await new Browser(auth).signIn("github"); // a second time updates the row
    const all = JSON.stringify([(await db.query(`select * from account`)).rows, (await db.query(`select * from "user"`)).rows]);
    expect(all).toContain("one@example.com");
    for (const no of [TOKEN, "eyJ", "pictures"]) expect(all).not.toContain(no);
  });
  it.each(["existing", "new"])("lets an unconfirmed address into no account (%s)", async (kind) => {
    if (kind === "existing") {
      standIn({ github: { id: 9, email: "one@example.com", verified: true } });
      await new Browser(auth).signIn("github");
    }
    standIn({ github: { id: 1, email: "one@example.com", verified: false } });
    const users = await count("user");
    const b = new Browser(auth);
    const { location } = await b.signIn("github");
    expect(location).toContain("signin=failed");
    expect(await b.me()).toBeNull();
    expect(await count("user")).toBe(users);
  });
  it("opens the same account the second time, and keeps no IP address or browser", async () => {
    standIn({ github: { id: 1, email: "one@example.com", verified: true } });
    await new Browser(auth).signIn("github");
    await new Promise((r) => setTimeout(r, 50));
    const b = new Browser(auth);
    await b.go("/api/auth/get-session", undefined, { "user-agent": "TestBrowser/1", "x-forwarded-for": "203.0.113.9" });
    const asked = await (await b.go("/api/auth/sign-in/social", { provider: "github", callbackURL: "/" })).json() as { url: string };
    await b.go(`/api/auth/callback/github?code=x&state=${new URL(asked.url).searchParams.get("state")}`, undefined, { "user-agent": "TestBrowser/1", "x-forwarded-for": "203.0.113.9" });
    expect((await db.query(`select "updatedAt" > "createdAt" u from account`)).rows).toEqual([{ u: true }]);
    const none = { ipAddress: null, userAgent: null };
    expect((await db.query(`select "ipAddress", "userAgent" from session`)).rows).toEqual([none, none]);
    expect([await count("user"), await count("account")]).toEqual([1, 1]);
  });
  it("comes back with a reason when the person refuses", async () => {
    const b = new Browser(auth);
    const { location } = await b.signIn("github", "error=access_denied");
    expect(location).toContain("signin=failed");
    expect(await count("user")).toBe(0);
  });
  it("signs out, also for a copy of the cookies once the short copy has run out", async () => {
    standIn({ github: { id: 1, email: "one@example.com", verified: true } });
    const b = new Browser(auth), copy = new Browser(auth);
    await b.signIn("github");
    copy.cookies = new Map(b.cookies);
    await b.go("/api/auth/sign-out", {});
    expect(await b.me()).toBeNull();
    copy.cookies.delete("rehearse.session_data");
    expect(await copy.me()).toBeNull();
  });
  it("refuses another website and a return address elsewhere", async () => {
    const b = new Browser(auth);
    expect((await b.go("/api/auth/sign-out", {}, { origin: "https://evil.example", cookie: "x=1" })).status).toBe(403);
    expect((await b.go("/api/auth/sign-in/social", { provider: "github", callbackURL: "https://evil.example/" })).status).toBe(403);
  });
  it("sets cookies that scripts cannot read and other websites do not send, on https only over https", async () => {
    standIn({ github: { id: 1, email: "one@example.com", verified: true } });
    for (const publicUrl of [URL_, "https://app.example"]) {
      const set: string[] = [];
      const own = makeAuth({ ...s, publicUrl });
      const b = new AnyBrowser(async (path, init) => {
        const res = await own.handler(new Request(publicUrl + path, { ...init, headers: { ...(init.headers as object), origin: publicUrl } }));
        set.push(...res.headers.getSetCookie());
        return res;
      });
      await b.signIn("github");
      const session = set.filter((c) => /session_(token|data)=[^;]/.test(c));
      expect(session.length).toBeGreaterThanOrEqual(2);
      for (const c of session) {
        expect(c).toMatch(/; HttpOnly/i);
        expect(c).toMatch(/; SameSite=Lax/i);
        expect(/; Secure/i.test(c)).toBe(publicUrl.startsWith("https"));
      }
    }
  });
});
