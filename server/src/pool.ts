/**
 * Bug-pool rules shared by the server (drawing an attempt's bugs) and
 * scripts/verify-challenges.ts (checking a pool), so the two always agree on
 * which bugs may be drawn together. Pure: no file access, no global state.
 */

/** What the pool rules need to know about one bug. */
export interface PoolBug {
  id: string;
  /** Full names of the tests the bug breaks. */
  tests: string[];
  /** Other bugs it must never be drawn with (either side declaring is enough). */
  conflictsWith?: string[];
  /** The bug's patch.diff text. */
  patch: string;
}

/** Old-side line ranges of each hunk, context lines included, per file. */
export function hunkRanges(patch: string): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>();
  let file: string | null = null;
  for (const line of patch.split("\n")) {
    const f = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (f) {
      file = f[1];
      if (!out.has(file)) out.set(file, []);
      continue;
    }
    const h = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(line);
    if (h && file) {
      const start = Number(h[1]);
      const len = h[2] === undefined ? 1 : Number(h[2]);
      // A pure insertion (length 0) sits between line `start` and the next one.
      out.get(file)!.push(len === 0 ? [start, start + 1] : [start, start + len - 1]);
    }
  }
  return out;
}

/** True when the two patches change the same or touching hunks of a file. */
function patchesOverlap(a: Map<string, [number, number][]>, b: Map<string, [number, number][]>): boolean {
  for (const [file, ra] of a) {
    const rb = b.get(file);
    if (!rb) continue;
    for (const [s1, e1] of ra) {
      for (const [s2, e2] of rb) {
        if (s1 <= e2 + 1 && s2 <= e1 + 1) return true;
      }
    }
  }
  return false;
}

/** Why two bugs conflict. */
export type ConflictReason = "overlapping lines" | "shared test" | "declared";

/** The symmetric conflict relation of a pool. */
export class Conflicts {
  private readonly reasons = new Map<string, ConflictReason[]>();

  private static key(a: string, b: string): string {
    return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
  }

  add(a: string, b: string, reason: ConflictReason): void {
    if (a === b) return;
    const k = Conflicts.key(a, b);
    const list = this.reasons.get(k) ?? [];
    if (!list.includes(reason)) list.push(reason);
    this.reasons.set(k, list);
  }

  has(a: string, b: string): boolean {
    return this.reasons.has(Conflicts.key(a, b));
  }

  /** Why a and b conflict, or an empty list when they do not. */
  why(a: string, b: string): ConflictReason[] {
    return this.reasons.get(Conflicts.key(a, b)) ?? [];
  }

  /** Every conflicting pair, each once, as [a, b] with a < b. */
  pairs(): [string, string][] {
    return [...this.reasons.keys()].map((k) => k.split("\u0000") as [string, string]);
  }
}

/** Conflicts from the three rules: overlapping hunks, a shared test, a declared conflict. */
export function conflicts(bugs: PoolBug[]): Conflicts {
  const out = new Conflicts();
  const ranges = new Map(bugs.map((b) => [b.id, hunkRanges(b.patch)]));
  for (let i = 0; i < bugs.length; i++) {
    for (let j = i + 1; j < bugs.length; j++) {
      const a = bugs[i];
      const b = bugs[j];
      if (patchesOverlap(ranges.get(a.id)!, ranges.get(b.id)!)) out.add(a.id, b.id, "overlapping lines");
      if (a.tests.some((t) => b.tests.includes(t))) out.add(a.id, b.id, "shared test");
    }
  }
  const ids = new Set(bugs.map((b) => b.id));
  for (const b of bugs) {
    for (const other of b.conflictsWith ?? []) {
      if (ids.has(other)) out.add(b.id, other, "declared");
    }
  }
  return out;
}

/** Bugs that name a conflict missing from the pool, as [bug, unknown name]. */
export function unknownConflicts(bugs: PoolBug[]): [string, string][] {
  const ids = new Set(bugs.map((b) => b.id));
  return bugs.flatMap((b) => (b.conflictsWith ?? []).filter((o) => !ids.has(o)).map((o) => [b.id, o] as [string, string]));
}

/** A seeded 32-bit generator returning numbers in [0, 1). Same seed, same sequence. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle into a new array. */
export function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The first set of `count` mutually compatible bugs found by walking `order`
 * depth-first, in the order taken; null when none exists. Backtracks, so an
 * early choice that leads to a dead end is undone.
 */
export function pickInOrder(order: readonly string[], c: Conflicts, count: number, taken: string[] = []): string[] | null {
  if (taken.length >= count) return taken.slice(0, count);
  const search = (from: number, chosen: string[]): string[] | null => {
    if (chosen.length === count) return chosen;
    // Not enough bugs left to fill the set.
    if (order.length - from < count - chosen.length) return null;
    for (let i = from; i < order.length; i++) {
      const id = order[i];
      if (chosen.includes(id) || chosen.some((t) => c.has(t, id))) continue;
      const found = search(i + 1, [...chosen, id]);
      if (found) return found;
    }
    return null;
  };
  return search(0, [...taken]);
}

/** Thrown when a pool cannot give `count` compatible bugs. */
export class NoDrawError extends Error {}

/**
 * Draw `count` compatible bugs from `pool` with `seed`: shuffle the pool, then
 * take the first compatible set in that order. The result's order is the ticket order.
 */
export function draw(pool: readonly string[], c: Conflicts, count: number, seed: number): string[] {
  if (count > pool.length) throw new NoDrawError(`the pool has ${pool.length} bugs, fewer than the ${count} an attempt needs`);
  const picked = pickInOrder(shuffle(pool, mulberry32(seed)), c, count);
  if (!picked) throw new NoDrawError(`no ${count} bugs in the pool can be drawn together without a conflict`);
  return picked;
}

/** True when some full draw can include `bugId`. */
export function canBeDrawn(bugId: string, pool: readonly string[], c: Conflicts, count: number): boolean {
  if (!pool.includes(bugId)) return false;
  return pickInOrder(pool.filter((b) => b !== bugId), c, count, [bugId]) !== null;
}

/** Number of distinct sets (order ignored) of `count` compatible bugs. */
export function countDraws(pool: readonly string[], c: Conflicts, count: number): number {
  let total = 0;
  const walk = (from: number, chosen: string[]): void => {
    if (chosen.length === count) {
      total++;
      return;
    }
    for (let i = from; i <= pool.length - (count - chosen.length); i++) {
      const id = pool[i];
      if (chosen.some((t) => c.has(t, id))) continue;
      walk(i + 1, [...chosen, id]);
    }
  };
  walk(0, []);
  return total;
}

/** Files a patch changes, from its `diff --git` lines. */
export function patchFiles(patch: string): string[] {
  return [...patch.matchAll(/^diff --git a\/(.+) b\/(.+)$/gm)].map((m) => m[2]);
}

/**
 * Ways a patch breaks the bug patch format: a `git diff` against the solution with
 * `a/` and `b/` prefixes that only modifies existing text files. Empty when it is fine.
 */
export function patchProblems(patch: string): string[] {
  const problems: string[] = [];
  const sections = patch.split(/^(?=diff --git )/m).filter((s) => s.startsWith("diff --git "));
  if (sections.length === 0) return ["it is not a git diff (no `diff --git a/… b/…` line)"];
  for (const s of sections) {
    const head = /^diff --git (\S+) (\S+)$/m.exec(s);
    const a = head?.[1] ?? "";
    const b = head?.[2] ?? "";
    if (!a.startsWith("a/") || !b.startsWith("b/")) {
      problems.push(`"${a} ${b}" does not use the a/ and b/ prefixes`);
      continue;
    }
    const file = b.slice(2);
    const before = problems.length;
    if (a.slice(2) !== file) problems.push(`it renames ${a.slice(2)} to ${file}`);
    if (/^new file mode /m.test(s) || /^--- \/dev\/null$/m.test(s)) problems.push(`it adds ${file}`);
    if (/^deleted file mode /m.test(s) || /^\+\+\+ \/dev\/null$/m.test(s)) problems.push(`it deletes ${file}`);
    if (/^(rename|copy) (from|to) /m.test(s)) problems.push(`it renames or copies ${file}`);
    if (/^(old|new) mode /m.test(s)) problems.push(`it changes the mode of ${file}`);
    if (/^Binary files |^GIT binary patch$/m.test(s)) problems.push(`it changes binary file ${file}`);
    if (problems.length === before && !/^@@ /m.test(s)) problems.push(`it has no changes for ${file}`);
  }
  return problems;
}

/** True when `ids` is a valid draw: all in the pool, no repeats, no two conflicting. */
export function isValidDraw(ids: readonly string[], pool: readonly string[], c: Conflicts): string | null {
  for (const id of ids) if (!pool.includes(id)) return `"${id}" is not in the pool`;
  if (new Set(ids).size !== ids.length) return "a bug is listed twice";
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (c.has(ids[i], ids[j])) return `"${ids[i]}" and "${ids[j]}" conflict (${c.why(ids[i], ids[j]).join(", ")})`;
    }
  }
  return null;
}
