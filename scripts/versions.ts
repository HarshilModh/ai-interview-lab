// The versions of a problem (docs/authoring-bugs.md, "Versions in other stacks"): challenges that name
// the same "problem" and differ only in their tech stack. These checks need no Docker.
import type { ReportParser } from "../server/src/reportParsers.js";

export interface VersionBug {
  id: string;
  ticket: string;
  category: string;
  tests: string[];
}

export interface Version {
  id: string;
  problem: string;
  stackName: string | null;
  title: string;
  summary: string;
  /** The task text shown above the tickets (README.md beside challenge.json). */
  task: string;
  timeLimitMin: number;
  bugCount: number | undefined;
  reportParser: ReportParser;
  /** Empty while the version is being written: its pool is not compared yet. */
  bugs: VersionBug[];
}

/** Every group of challenges that are versions of one problem, the original first. A problem with one version is left out. */
export function problemsOf(all: Version[]): Version[][] {
  const groups = new Map<string, Version[]>();
  for (const v of all) groups.set(v.problem, [...(groups.get(v.problem) ?? []), v]);
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => Number(b.id === b.problem) - Number(a.id === a.problem) || a.id.localeCompare(b.id)));
}

/**
 * What a test's name says, without how its language writes it: letters and digits only,
 * and no leading "test". A Jest name starts with its describe titles (`whole: false`).
 */
function titleOf(name: string, parser: ReportParser): { text: string; whole: boolean } {
  const whole = parser !== "jest-json";
  const title = whole ? name.slice(name.lastIndexOf(" ") + 1) : name;
  const text = title.toLowerCase().replace(/[^a-z0-9]/g, "");
  return { text: whole ? text.replace(/^test/, "") : text, whole };
}

/** Do two versions' tests have the same title? */
export function sameTitle(a: string, parserA: ReportParser, b: string, parserB: ReportParser): boolean {
  const x = titleOf(a, parserA);
  const y = titleOf(b, parserB);
  if (!x.text || !y.text) return false;
  if (x.text === y.text) return true;
  return (!x.whole && x.text.endsWith(y.text)) || (!y.whole && y.text.endsWith(x.text));
}

/** What differs between the versions of one problem and must not. Empty when they are the same problem. */
export function versionProblems(versions: Version[]): string[] {
  const [first, ...others] = versions;
  const out: string[] = [];
  const stacks = new Map<string, string>();
  for (const v of versions) {
    if (!v.stackName) out.push(`${v.id} is a version of "${v.problem}" but has no "stackName"`);
    else if (stacks.has(v.stackName)) out.push(`${stacks.get(v.stackName)} and ${v.id} are both the ${v.stackName} version of "${v.problem}"`);
    else stacks.set(v.stackName, v.id);
  }
  for (const v of others) {
    const pair = `${first.id} and ${v.id}`;
    for (const [field, what] of [["title", `"title"`], ["summary", `"summary"`], ["task", "task text (README.md)"], ["timeLimitMin", `"timeLimitMin"`], ["bugCount", `"bugCount"`]] as const) {
      if (first[field] !== v[field]) out.push(`${pair} have a different ${what}`);
    }
    if (first.bugs.length === 0 || v.bugs.length === 0) continue; // still being written
    const mine = new Map(v.bugs.map((b) => [b.id, b]));
    for (const b of first.bugs) {
      const other = mine.get(b.id);
      if (!other) {
        out.push(`bug "${b.id}" of ${first.id} is not in the pool of ${v.id}`);
        continue;
      }
      if (b.ticket !== other.ticket) out.push(`bug "${b.id}" has a different ticket in ${pair}`);
      if (b.category !== other.category) out.push(`bug "${b.id}" has a different category in ${pair}`);
      if (b.tests[0] && other.tests[0] && !sameTitle(b.tests[0], first.reportParser, other.tests[0], v.reportParser)) {
        out.push(`bug "${b.id}" breaks tests with different titles in ${pair}:\n"${b.tests[0]}"\n"${other.tests[0]}"`);
      }
    }
    const known = new Set(first.bugs.map((b) => b.id));
    for (const b of v.bugs) if (!known.has(b.id)) out.push(`bug "${b.id}" of ${v.id} is not in the pool of ${first.id}`);
  }
  return out;
}

// ---------- the same request, the same answer (compare-versions.ts) ----------

export interface RequestList {
  /** Keys whose values differ by nature (times, tokens): only the kind of value and the keys inside are compared. */
  loose?: string[];
  requests: { send: string; body?: unknown; raw?: string; headers?: Record<string, string>; save?: Record<string, string> }[];
}
export interface Answer {
  status: number;
  body: unknown;
}

const kindOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

function bodyDifference(a: unknown, b: unknown, loose: Set<string>, at: string, isLoose: boolean): string | null {
  const where = at || "the body";
  if (kindOf(a) !== kindOf(b)) return `${where}: ${JSON.stringify(a)} became ${JSON.stringify(b)}`;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (isLoose) return null;
    if (a.length !== b.length) return `${where}: ${a.length} entries became ${b.length}`;
    for (let i = 0; i < a.length; i++) {
      const d = bodyDifference(a[i], b[i], loose, `${at}[${i}]`, false);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === "object") {
    const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
    const [kx, ky] = [Object.keys(x).sort(), Object.keys(y).sort()];
    if (kx.join() !== ky.join()) return `${where}: the fields ${kx.join(", ") || "(none)"} became ${ky.join(", ") || "(none)"}`;
    for (const k of kx) {
      const d = bodyDifference(x[k], y[k], loose, at ? `${at}.${k}` : k, isLoose || loose.has(k));
      if (d) return d;
    }
    return null;
  }
  return isLoose || a === b ? null : `${where}: ${JSON.stringify(a)} became ${JSON.stringify(b)}`;
}

/** Every request two versions answer differently, in words. */
export function answerDifferences(list: RequestList, want: Answer[], got: Answer[]): string[] {
  const loose = new Set(list.loose ?? []);
  return list.requests.flatMap((r, i) => {
    const [a, b] = [want[i], got[i]];
    const d = a.status !== b.status ? `status ${a.status} became ${b.status}` : bodyDifference(a.body, b.body, loose, "", false);
    return d ? [`  ${i + 1}. ${r.send}${r.body === undefined ? "" : ` ${JSON.stringify(r.body)}`}\n     ${d}`] : [];
  });
}
