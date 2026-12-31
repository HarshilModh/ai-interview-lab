import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { FsStore } from "../src/store/FsStore.js";
import { record, storeContract } from "./storeContract.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "lab-store-"));

storeContract("FsStore", async () => {
  const root = tmp();
  return { store: new FsStore(root), again: () => new FsStore(root) };
});

describe("FsStore: the files of a local round", () => {
  const store = new FsStore(tmp());
  beforeAll(() => store.create(record("aaaaaa1")));

  it("keeps attempt.json in meta/, outside the workspace folder", () => {
    expect(fs.existsSync(path.join(store.attemptDir("aaaaaa1"), "meta", "attempt.json"))).toBe(true);
    expect(fs.existsSync(path.join(store.attemptDir("aaaaaa1"), "workspace", "attempt.json"))).toBe(false);
  });
  it("saves a narrative in meta/ in both forms, and replaces it", async () => {
    const meta = path.join(store.attemptDir("aaaaaa1"), "meta");
    expect(await store.getNarrative("aaaaaa1")).toBeNull();
    await store.putNarrative("aaaaaa1", { overview: "first" }, "# first\n");
    expect(await store.getNarrative("aaaaaa1")).toEqual({ overview: "first" });
    expect(fs.readFileSync(path.join(meta, "narrative.md"), "utf8")).toBe("# first\n");

    await store.putNarrative("aaaaaa1", { overview: "second" }, "# second\n");
    expect(await store.getNarrative("aaaaaa1")).toEqual({ overview: "second" });
    expect(fs.readFileSync(path.join(meta, "narrative.md"), "utf8")).toBe("# second\n");
    expect(fs.readdirSync(meta).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    expect(await store.getReport("aaaaaa1")).toBeNull();
  });
  it("saves a test run in meta/runs/<n>/", async () => {
    const runs = path.join(store.attemptDir("aaaaaa1"), "meta", "runs");
    await store.putRun("aaaaaa1", 1, { output: "text", result: { status: "scored" } });
    expect(fs.readdirSync(path.join(runs, "1")).sort()).toEqual(["output.log", "result.json"]);
    expect(fs.readFileSync(path.join(runs, "1", "output.log"), "utf8")).toBe("text");
    expect(fs.readFileSync(path.join(runs, "1", "result.json"), "utf8")).toBe('{"status":"scored"}');
    fs.mkdirSync(path.join(runs, "2")); // cut short: its number is not used again
    expect(await store.lastRun("aaaaaa1")).toBe(2);
    expect(await store.getRun("aaaaaa1", 2)).toBeNull();
  });
});
