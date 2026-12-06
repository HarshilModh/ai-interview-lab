import { describe, expect, it } from "vitest";
import { loadChallenge, readPatch } from "../src/challenges.js";
import {
  canBeDrawn, conflicts, countDraws, draw, hunkRanges, isValidDraw, mulberry32, NoDrawError, patchFiles, patchProblems,
  pickInOrder, shuffle, unknownConflicts, type PoolBug,
} from "../src/pool.js";

/** A one-hunk patch on `file` covering old lines start..start+len-1. */
function patch(file: string, start: number, len = 7): string {
  return [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -${start},${len} +${start},${len} @@`,
    " context",
    "-old",
    "+new",
  ].join("\n");
}

const bug = (id: string, over: Partial<PoolBug> = {}): PoolBug => ({
  id,
  tests: [`test of ${id}`],
  patch: patch(`src/${id}.ts`, 10),
  ...over,
});

describe("hunkRanges", () => {
  it("reads each file's hunk ranges, context included", () => {
    const p = `${patch("src/a.ts", 3, 6)}\n@@ -40,7 +40,6 @@\n x\n${patch("src/b.ts", 1, 3)}`;
    const r = hunkRanges(p);
    expect(r.get("src/a.ts")).toEqual([[3, 8], [40, 46]]);
    expect(r.get("src/b.ts")).toEqual([[1, 3]]);
  });

  it("treats a missing length as one line and an insertion as the gap it fills", () => {
    const p = "diff --git a/x b/x\n@@ -5 +5 @@\n-a\n+b\ndiff --git a/y b/y\n@@ -9,0 +10,1 @@\n+c";
    expect(hunkRanges(p).get("x")).toEqual([[5, 5]]);
    expect(hunkRanges(p).get("y")).toEqual([[9, 10]]);
  });
});

describe("conflicts", () => {
  it("overlapping hunks in the same file conflict", () => {
    const c = conflicts([bug("a", { patch: patch("src/s.ts", 10) }), bug("b", { patch: patch("src/s.ts", 14) })]);
    expect(c.has("a", "b")).toBe(true);
    expect(c.why("a", "b")).toEqual(["overlapping lines"]);
  });

  it("touching hunks conflict; separated hunks and other files do not", () => {
    const at = (start: number, file = "src/s.ts") => patch(file, start); // 7 lines: start..start+6
    expect(conflicts([bug("a", { patch: at(10) }), bug("b", { patch: at(17) })]).has("a", "b")).toBe(true);
    expect(conflicts([bug("a", { patch: at(10) }), bug("b", { patch: at(18) })]).has("a", "b")).toBe(false);
    expect(conflicts([bug("a", { patch: at(10) }), bug("b", { patch: at(10, "src/t.ts") })]).has("a", "b")).toBe(false);
  });

  it("a shared declared test is a conflict", () => {
    const c = conflicts([bug("a", { tests: ["t1", "t2"] }), bug("b", { tests: ["t2"] })]);
    expect(c.why("a", "b")).toEqual(["shared test"]);
  });

  it("a declared conflict holds whichever side declares it", () => {
    const c = conflicts([bug("a", { conflictsWith: ["b"] }), bug("b"), bug("c")]);
    expect(c.has("a", "b")).toBe(true);
    expect(c.has("b", "a")).toBe(true);
    expect(c.why("b", "a")).toEqual(["declared"]);
    expect(c.has("a", "c")).toBe(false);
    expect(c.pairs()).toEqual([["a", "b"]]);
  });

  it("reports declared conflicts that name a bug outside the pool", () => {
    expect(unknownConflicts([bug("a", { conflictsWith: ["b", "zzz"] }), bug("b")])).toEqual([["a", "zzz"]]);
  });
});

describe("random numbers", () => {
  it("the same seed gives the same sequence", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 10; i++) expect(a()).toBe(b());
  });

  it("stays in [0, 1)", () => {
    const r = mulberry32(7);
    for (let i = 0; i < 10_000; i++) {
      const x = r();
      expect(x >= 0 && x < 1).toBe(true);
    }
  });

  it("shuffle keeps every item", () => {
    expect(shuffle(["a", "b", "c", "d"], mulberry32(1)).sort()).toEqual(["a", "b", "c", "d"]);
  });
});

describe("draw", () => {
  const ids = Array.from({ length: 20 }, (_, i) => `bug-${String(i).padStart(2, "0")}`);
  // A pool with some conflicts: each bug conflicts with the next one.
  const bugs = ids.map((id, i) => bug(id, { conflictsWith: i + 1 < ids.length ? [ids[i + 1]] : [] }));
  const c = conflicts(bugs);

  it("the same seed gives the same bugs in the same order", () => {
    expect(draw(ids, c, 6, 1234)).toEqual(draw(ids, c, 6, 1234));
  });

  it("different seeds give different draws", () => {
    const seen = new Set(Array.from({ length: 50 }, (_, s) => draw(ids, c, 6, s).join(",")));
    expect(seen.size).toBeGreaterThan(40);
  });

  it("never draws two conflicting bugs, and every bug turns up, over 1,000 seeds", () => {
    const seen = new Set<string>();
    for (let s = 0; s < 1000; s++) {
      const d = draw(ids, c, 6, s);
      expect(d).toHaveLength(6);
      expect(isValidDraw(d, ids, c)).toBeNull();
      d.forEach((id) => seen.add(id));
    }
    expect(seen.size).toBe(ids.length);
  });

  it("backtracks out of an order where taking bugs greedily dead-ends", () => {
    // Greedy takes a, then b, then c and d both conflict with a.
    const cc = conflicts([bug("a", { conflictsWith: ["c", "d"] }), bug("b"), bug("c"), bug("d")]);
    expect(pickInOrder(["a", "b", "c", "d"], cc, 3)).toEqual(["b", "c", "d"]);
  });

  it("fails clearly when no valid draw exists", () => {
    const all = ["a", "b", "c"];
    const cc = conflicts([bug("a", { conflictsWith: ["b", "c"] }), bug("b", { conflictsWith: ["c"] }), bug("c")]);
    expect(() => draw(all, cc, 2, 1)).toThrow(NoDrawError);
    expect(() => draw(all, cc, 4, 1)).toThrow(/fewer than the 4/);
  });

  it("drawing the whole pool works when nothing conflicts", () => {
    const pool = ["a", "b", "c"];
    expect(draw(pool, conflicts(pool.map((id) => bug(id))), 3, 9).sort()).toEqual(pool);
  });
});

describe("reachability and counting", () => {
  it("finds bugs that can never be in a full draw", () => {
    const pool = ["a", "b", "c", "d"];
    // a conflicts with everything, so no draw of 2 includes it.
    const c = conflicts([bug("a", { conflictsWith: ["b", "c", "d"] }), bug("b"), bug("c"), bug("d")]);
    expect(canBeDrawn("a", pool, c, 2)).toBe(false);
    expect(canBeDrawn("b", pool, c, 2)).toBe(true);
  });

  it("counts distinct draws", () => {
    const pool = ["a", "b", "c", "d"];
    expect(countDraws(pool, conflicts(pool.map((id) => bug(id))), 2)).toBe(6);
    expect(countDraws(pool, conflicts([bug("a", { conflictsWith: ["b"] }), bug("b"), bug("c"), bug("d")]), 2)).toBe(5);
  });

  it("isValidDraw names the problem", () => {
    const pool = ["a", "b"];
    const c = conflicts([bug("a", { conflictsWith: ["b"] }), bug("b")]);
    expect(isValidDraw(["a", "b"], pool, c)).toMatch(/conflict \(declared\)/);
    expect(isValidDraw(["a", "x"], pool, c)).toMatch(/not in the pool/);
    expect(isValidDraw(["a", "a"], pool, c)).toMatch(/twice/);
  });
});

describe("patch format", () => {
  const mw = loadChallenge("movie-watchlist")!;
  const modify = patch("src/a.ts", 3);

  it("accepts a plain modification", () => {
    expect(patchProblems(modify)).toEqual([]);
    expect(patchFiles(modify)).toEqual(["src/a.ts"]);
  });

  it("accepts every movie-watchlist patch", () => {
    for (const id of mw.bugs) expect(patchProblems(readPatch(mw, id)), id).toEqual([]);
  });

  it("rejects added, deleted, renamed, mode-changed and binary files", () => {
    expect(patchProblems("diff --git a/n.ts b/n.ts\nnew file mode 100644\n--- /dev/null\n+++ b/n.ts\n@@ -0,0 +1 @@\n+x")).toEqual(["it adds n.ts"]);
    expect(patchProblems("diff --git a/d.ts b/d.ts\ndeleted file mode 100644\n--- a/d.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-x")).toEqual(["it deletes d.ts"]);
    expect(patchProblems("diff --git a/o.ts b/r.ts\nsimilarity index 100%\nrename from o.ts\nrename to r.ts")).toEqual([
      "it renames o.ts to r.ts", "it renames or copies r.ts",
    ]);
    expect(patchProblems("diff --git a/m.sh b/m.sh\nold mode 100644\nnew mode 100755")).toEqual(["it changes the mode of m.sh"]);
    expect(patchProblems("diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ")).toEqual(["it changes binary file i.png"]);
  });

  it("rejects text that is not a git diff, lacks the prefixes, or changes nothing", () => {
    expect(patchProblems("--- x\n+++ y\n@@ -1 +1 @@\n-a\n+b")[0]).toMatch(/not a git diff/);
    expect(patchProblems("diff --git x y\n@@ -1 +1 @@")[0]).toMatch(/prefixes/);
    expect(patchProblems("diff --git a/e.ts b/e.ts\nindex 1..2 100644")).toEqual(["it has no changes for e.ts"]);
  });
});
