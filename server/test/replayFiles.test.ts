import { describe, expect, it } from "vitest";
import { changedAt, changeOf, normalizePath, notYetAdded, sourceAt } from "../src/replay/files.js";
import type { LabEvent } from "../src/store/Store.js";

/** Task 2.1: file state at a step, for the `session-replay` scenarios. */

// Baseline: two files with known hashes.
const BASE: Record<string, string> = { "src/app.ts": "H-app-0", "src/items.ts": "H-items-0" };
const baselineHash = (p: string) => BASE[p] ?? null;

/** A log whose events sit at the given sequence numbers, other numbers filled with file-opens. */
function logAt(entries: Record<number, { type: string; data: Record<string, unknown> }>): LabEvent[] {
  const last = Math.max(...Object.keys(entries).map(Number));
  const events: LabEvent[] = [];
  for (let seq = 1; seq <= last; seq++) {
    const e = entries[seq] ?? { type: "file-open", data: { path: "src/app.ts" } };
    events.push({ seq, ts: new Date(Date.UTC(2026, 0, 1, 10, 0, seq)).toISOString(), ...e });
  }
  return events;
}
const save = (p: string, snapshot?: string) => ({ type: "file-save", data: { path: p, bytes: 1, ...(snapshot ? { snapshot } : {}) } });
const run = (changedFiles: { path: string; change: string; hash?: string }[]) => ({
  type: "test-run", data: { run: 1, status: "scored", score: { passed: 0, total: 6, regressions: [] }, tests: [], changedFiles },
});

describe("file state at a step", () => {
  it("a saved edit: step 20 has the save from step 12, step 30 its own", () => {
    const events = logAt({ 1: { type: "attempt-start", data: {} }, 12: save("src/app.ts", "H-app-12"), 30: save("src/app.ts", "H-app-30"), 31: { type: "finish", data: {} } });
    expect(sourceAt(events, 11, "src/app.ts")).toEqual({ kind: "baseline" });
    expect(sourceAt(events, 12, "src/app.ts")).toEqual({ kind: "content", hash: "H-app-12", seq: 12 });
    expect(sourceAt(events, 20, "src/app.ts")).toEqual({ kind: "content", hash: "H-app-12", seq: 12 });
    expect(sourceAt(events, 30, "src/app.ts")).toEqual({ kind: "content", hash: "H-app-30", seq: 30 });
    expect(changedAt(events, 20, baselineHash)).toEqual([{ path: "src/app.ts", change: "modified", kept: true, since: 12 }]);
  });

  it("before any change: nothing is changed and every file has its starting content", () => {
    const events = logAt({ 1: { type: "attempt-start", data: {} }, 5: save("src/app.ts", "H-app-5") });
    expect(changedAt(events, 1, baselineHash)).toEqual([]);
    expect(sourceAt(events, 1, "src/app.ts")).toEqual({ kind: "baseline" });
    expect(sourceAt(events, 1, "src/items.ts")).toEqual({ kind: "baseline" });
  });

  it("an edit made in the terminal shows from the next test run on", () => {
    // No save of src/items.ts: the change is only seen when the run at step 40 reads the workspace.
    const events = logAt({
      1: { type: "attempt-start", data: {} },
      20: { type: "terminal-cmd", data: { command: "sed -i s/a/b/ src/items.ts" } },
      40: run([{ path: "src/items.ts", change: "modified", hash: "H-items-40" }]),
    });
    expect(sourceAt(events, 39, "src/items.ts")).toEqual({ kind: "baseline" });
    expect(sourceAt(events, 40, "src/items.ts")).toEqual({ kind: "content", hash: "H-items-40", seq: 40 });
    expect(changedAt(events, 40, baselineHash)).toEqual([{ path: "src/items.ts", change: "modified", kept: true, since: 40 }]);
  });

  it("a deleted file is listed as deleted from that run on and has no content", () => {
    const events = logAt({ 1: { type: "attempt-start", data: {} }, 50: run([{ path: "src/items.ts", change: "deleted" }]) });
    expect(changedAt(events, 49, baselineHash)).toEqual([]);
    expect(sourceAt(events, 50, "src/items.ts")).toEqual({ kind: "deleted", seq: 50 });
    expect(changedAt(events, 50, baselineHash)).toEqual([{ path: "src/items.ts", change: "deleted", kept: true, since: 50 }]);
  });

  it("a file put back to its starting content is no longer changed", () => {
    const events = logAt({
      1: { type: "attempt-start", data: {} },
      5: save("src/app.ts", "H-app-5"),
      6: save("src/items.ts", "H-items-6"),
      8: save("src/app.ts", "H-app-0"), // saved back to the baseline content
      10: run([{ path: "src/new.ts", change: "added", hash: "H-new" }]), // src/items.ts reverted in the terminal
    });
    expect(changedAt(events, 6, baselineHash).map((f) => f.path)).toEqual(["src/app.ts", "src/items.ts"]);
    expect(changedAt(events, 8, baselineHash).map((f) => f.path)).toEqual(["src/items.ts"]);
    // The run's manifest omits src/items.ts, so it is back to the baseline; the new file is added.
    expect(sourceAt(events, 10, "src/items.ts")).toEqual({ kind: "baseline" });
    expect(changedAt(events, 10, baselineHash)).toEqual([{ path: "src/new.ts", change: "added", kept: true, since: 10 }]);
  });

  it("a file over the snapshot size limit is changed with its content not kept", () => {
    const events = logAt({
      1: { type: "attempt-start", data: {} },
      7: run([{ path: "src/items.ts", change: "modified" }, { path: "data/big.json", change: "added" }]),
    });
    expect(sourceAt(events, 7, "data/big.json")).toEqual({ kind: "not-kept", seq: 7 });
    expect(changedAt(events, 7, baselineHash)).toEqual([
      { path: "data/big.json", change: "added", kept: false, since: 7 },
      { path: "src/items.ts", change: "modified", kept: false, since: 7 },
    ]);
  });

  it("a later save wins over an earlier run, and a later run over an earlier save", () => {
    const events = logAt({
      1: { type: "attempt-start", data: {} },
      3: run([{ path: "src/app.ts", change: "modified", hash: "H-app-3" }]),
      4: save("src/app.ts", "H-app-4"),
      5: run([{ path: "src/app.ts", change: "modified", hash: "H-app-5" }]),
    });
    expect(sourceAt(events, 4, "src/app.ts")).toMatchObject({ hash: "H-app-4" });
    expect(sourceAt(events, 5, "src/app.ts")).toMatchObject({ hash: "H-app-5" });
  });

  it("a save logged without a snapshot is a change whose content was not kept", () => {
    const events = logAt({ 1: { type: "attempt-start", data: {} }, 2: save("./src/app.ts") });
    expect(changedAt(events, 2, baselineHash)).toEqual([{ path: "src/app.ts", change: "modified", kept: false, since: 2 }]);
  });

  it("ignores a test run with no manifest (an older log)", () => {
    const events = logAt({ 1: { type: "attempt-start", data: {} }, 2: save("src/app.ts", "H-app-2"), 3: { type: "test-run", data: { status: "scored" } } });
    expect(sourceAt(events, 3, "src/app.ts")).toMatchObject({ hash: "H-app-2" });
  });

  it("does not report a file deleted that the baseline never had", () => {
    expect(changeOf({ kind: "deleted", seq: 1 }, null)).toBeNull();
  });

  it("normalizes paths the way the manifest writes them", () => {
    expect(normalizePath("./src//a.ts")).toBe("src/a.ts");
    expect(normalizePath("src\\a.ts")).toBe("src/a.ts");
  });
});

describe("files a stage unlock adds", () => {
  const unlock = (files: unknown) => ({ type: "stage-unlock", data: { stage: 2, title: "t", run: 1, files } });

  it("are missing until the unlock, and each unlock counts for its own files", () => {
    const events = logAt({ 5: unlock(["tasks/stage-2.md", "./tests/test_stage_2.py"]), 9: unlock(["tasks/stage-3.md"]) });
    expect([...notYetAdded(events, 4)]).toEqual(["tasks/stage-2.md", "tests/test_stage_2.py", "tasks/stage-3.md"]);
    expect([...notYetAdded(events, 5)]).toEqual(["tasks/stage-3.md"]);
    expect([...notYetAdded(events, 9)]).toEqual([]);
  });

  it("replace what was at the path, and later edits count again", () => {
    const events = logAt({ 2: save("src/items.ts", "H-mine"), 3: save("src/app.ts", "H-app-3"), 5: unlock(["src/items.ts"]), 7: save("src/items.ts", "H-later") });
    expect(sourceAt(events, 4, "src/items.ts")).toEqual({ kind: "content", hash: "H-mine", seq: 2 });
    expect(sourceAt(events, 5, "src/items.ts")).toEqual({ kind: "baseline" });
    expect(sourceAt(events, 5, "src/app.ts")).toEqual({ kind: "content", hash: "H-app-3", seq: 3 });
    expect(sourceAt(events, 7, "src/items.ts")).toEqual({ kind: "content", hash: "H-later", seq: 7 });
  });

  it("a malformed list is no files", () => {
    for (const bad of [undefined, "x", [1, null]]) expect(notYetAdded(logAt({ 2: unlock(bad) }), 1).size).toBe(0);
  });
});
