import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { maxCloudSandboxes, resetConfigWarnings } from "../src/config.js";
import { installationId } from "../src/installation.js";
import { FsStore } from "../src/store/FsStore.js";
import { addUse, type AttemptRecord } from "../src/store/Store.js";

let dir: string;
beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-use-"))));
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});
const at = (s: number) => Date.parse("2026-01-01T10:00:00Z") + s * 1000;
const size = { vcpu: 2, gib: 2 };
const record: AttemptRecord = { id: "round1", challengeId: "x", bugIds: [], targetTests: [], status: "active", createdAt: "", endedAt: null, lastScore: null };

it("adds up stretches, and counts none twice when it is told again", () => {
  let use = addUse(undefined, { from: at(0), to: at(300), ...size });
  use = addUse(use, { from: at(0), to: at(600), ...size });
  use = addUse(use, { from: at(0), to: at(600), ...size });
  use = addUse(use, { from: at(0), to: at(500), ...size }); // an earlier end arrives late
  expect(use).toEqual({ seconds: 600, vcpuSeconds: 1200, gibSeconds: 1200, until: "2026-01-01T10:10:00.000Z" });
  use = addUse(use, { from: at(4000), to: at(4001.5), vcpu: 4, gib: 1 });
  expect(use).toMatchObject({ seconds: 601.5, vcpuSeconds: 1206, gibSeconds: 1201.5 });
});

it("is kept with the attempt, beside other changes made at the same moment", async () => {
  const store = new FsStore(dir);
  await store.create(record);
  await Promise.all([
    store.addCloudUse("round1", "round", { from: at(0), to: at(10), ...size }),
    store.update("round1", { status: "finishing" }),
    store.addCloudUse("round1", "runs", { from: at(5), to: at(8), ...size }),
    store.update("round1", { lastScore: { passed: 1, total: 2, regressions: [] } }),
  ]);
  expect(await store.get("round1")).toMatchObject({
    status: "finishing", lastScore: { passed: 1 }, cloudUsage: { round: { seconds: 10 }, runs: { seconds: 3 } },
  });
  await store.addCloudUse("unknown1", "round", { from: at(0), to: at(10), ...size });
  expect(await store.get("unknown1")).toBeNull();
});

it("an installation keeps its name, and another folder has another", async () => {
  const [a, b] = [path.join(dir, "a"), path.join(dir, "b")];
  const id = installationId(a);
  expect(id).toMatch(/^[\w-]{36}$/);
  expect(installationId(a)).toBe(id);
  expect(installationId(b)).not.toBe(id);
  fs.writeFileSync(path.join(a, ".installation"), "");
  expect(installationId(a), "an empty file is made again").toMatch(/^[\w-]{36}$/);
  expect(await new FsStore(a).list(), "it is not taken for a round").toEqual([]);
});

it("the number of sandboxes is 4, or what is set, from 2 to 10", () => {
  resetConfigWarnings();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const read = (v?: string) => maxCloudSandboxes({ CLOUD_MAX_SANDBOXES: v });
  expect([read(), read(""), read("7")]).toEqual([4, 4, 7]);
  expect(warn).not.toHaveBeenCalled();
  expect([read("1"), read("50"), read("many")]).toEqual([2, 10, 4]);
  expect(warn).toHaveBeenCalledTimes(3);
});
