import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { config } from "../src/config.js";
import { roundsOf } from "../src/rounds.js";
import { FsStore } from "../src/store/FsStore.js";
import { PAGE, type AttemptRecord } from "../src/store/Store.js";
import { createApp } from "../src/app.js";
import { noAssistant, stubSandbox } from "./helpers.js";

/** "My rounds": what an entry says. Whose rounds are in it is checked in gate.test.ts and storeContract.ts. */

const saved = config.challengesDir;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-rounds-"));
afterEach(() => { config.challengesDir = saved; fs.rmSync(root, { recursive: true, force: true }); });

/** Everything a record holds that nobody may read in the list. */
const HIDDEN = {
  seed: 424242, bugIds: ["secret-bug"], targetTests: ["secret target test"], bugTests: { "secret-bug": ["secret target test"] },
  lastScore: { passed: 2, total: 3, regressions: ["secret regression"] },
  assistant: { enabled: true, provider: "gemini", fallible: { rate: 0.77, maxPlanted: 3 } },
  template: { id: "secret-template-id", name: "Bug-fix, open assistant", timeLimitMin: 60 },
};
const record = (n: number, more: object = {}) => ({
  id: `round${String(n).padStart(4, "0")}`, owner: "me", challengeId: "word-tools", playedAs: { title: "As it was called", stackName: "Then" },
  status: "active", createdAt: new Date(1_800_000_000_000 + n * 1000).toISOString(), endedAt: null, ...HIDDEN, ...more,
}) as unknown as AttemptRecord;

it("says of each round what it is and how it ended, and nothing hidden", async () => {
  config.challengesDir = path.join(import.meta.dirname, "fixtures/staged");
  const store = new FsStore(root);
  const stages = { ids: ["one", "secret-locked-stage"], tests: { "secret-locked-stage": ["secret stage test"] }, unlocked: 1, passed: [] };
  for (const r of [
    record(1, { status: "ended", outcome: "finished" }),
    record(2, { status: "ended", outcome: "abandoned" }),
    record(3, { status: "finishing" }),
    record(4, { stages }),
    record(5, { status: "ended", outcome: "finished", stages }),
    record(6, { status: "ended", outcome: "finished", lastScore: null, template: undefined }),
    record(7, { status: "ended", outcome: "finished", challengeId: "gone" }),
    record(8, { challengeId: "gone", playedAs: undefined }),
    record(9, { playedAs: undefined }),
  ]) await store.create(r);
  const { rounds } = await roundsOf(store, "me");
  const brief = rounds.map((r) => [Number(r.id.slice(5)), r.title, r.state, r.score && `${r.score.passed}/${r.score.total} ${r.score.unit}`, r.opens]);
  expect(brief).toEqual([
    [9, "Word Tools", "open", null, true],
    [8, "gone", "open", null, false],
    [7, "As it was called", "finished", "2/3 bugs", false],
    [6, "As it was called", "finished", null, true],
    [5, "As it was called", "finished", "2/3 stages", true],
    [4, "As it was called", "open", null, true],
    [3, "As it was called", "explaining", null, true],
    [2, "As it was called", "abandoned", null, true],
    [1, "As it was called", "finished", "2/3 bugs", true],
  ]);
  expect(rounds[0].template).toBe("Bug-fix, open assistant");
  expect(rounds[3].template).toBeNull();
  expect(JSON.stringify(rounds)).not.toMatch(/secret|424242|0\.77|fallible/);
});

it("says when there may be older ones", async () => {
  const store = new FsStore(root);
  for (let n = 0; n < PAGE + 1; n++) await store.create(record(n));
  const first = await roundsOf(store, "me");
  expect([first.rounds.length, first.more]).toEqual([PAGE, true]);
  expect(await roundsOf(store, "me", first.rounds.at(-1)!.id)).toMatchObject({ rounds: [{ id: "round0000" }], more: false });
});

it("does not exist in local mode", async () => {
  const server = createApp({ store: new FsStore(root), sandbox: stubSandbox(), assistant: noAssistant() }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/attempts`);
  expect(res.status).toBe(404);
  server.close();
});
