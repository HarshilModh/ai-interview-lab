import { describe, expect, it, vi } from "vitest";
import { machinesOf } from "./e2bLive.js";
import { bothLive, hostedServer } from "./hostedLive.js";
import type { Browser } from "./people.js";

// `NEON_LIVE_TEST=1 E2B_LIVE_TEST=1 npx vitest run hosted.live` in server/: see hostedLive.ts.
const live = describe.runIf(bothLive);

live("hosted mode on Neon and E2B", () => {
  it("one account plays a round, and for another it does not exist", async ({ onTestFinished }) => {
    const s = await hostedServer();
    onTestFinished(s.close);
    expect(s.notPrepared).toContain("npm run setup:hosted");
    const [one, two] = [await s.signedIn(1), await s.signedIn(2)];
    const id = await s.start(one, "movie-watchlist");
    expect(await machinesOf(id)).toHaveLength(1);
    const at = `/api/attempts/${id}`;
    // A key as the real database gives it back.
    const settings = "/api/assistant/settings";
    const gemini = async (b: Browser) => ((await (await b.go(settings)).json()) as any).providers[0];
    expect((await one.go(`${settings}/gemini-key`, { key: "not-a-real-key" }, {}, "PUT")).status).toBe(200);
    expect(await gemini(one)).toMatchObject({ usable: true, keySource: "account" });
    expect(await gemini(two)).toMatchObject({ usable: false, keySet: false });
    expect((await one.go(`${at}/file?path=notes.md`, { content: "mine\n" }, {}, "PUT")).status).toBe(200);
    expect(await (await one.go(`${at}/test-runs`, {})).text()).toContain("event: result");
    for (const [p, body, method] of [["", undefined, "GET"], ["/file?path=notes.md", undefined, "GET"], ["/test-runs", {}, "POST"], ["", {}, "DELETE"]] as const) {
      expect((await two.go(at + p, body, {}, method)).status).toBe(404);
    }
    const from = Date.now();
    for (let n = 0; n < 5; n++) expect((await one.go(at)).status).toBe(200);
    console.log(`asking for the round takes ${Math.round((Date.now() - from) / 5)} ms`);
    expect((await one.go(at, {}, {}, "DELETE")).status).toBe(200);
    expect((await one.go(`${at}/report`)).status).toBe(200);
    await one.go("/api/auth/sign-out", {});
    expect((await one.go(at)).status).toBe(401);
    await vi.waitFor(async () => expect(await machinesOf(id)).toEqual([]), 10_000);
  }, 120_000);
});
