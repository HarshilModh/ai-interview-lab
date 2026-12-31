import type { ChallengeInfo } from "../api";

/** The tech stacks a problem can be played in, and the one this browser chose last. */

const STACK_KEY = "stack";
/** The order stacks are offered in; any other comes after these. */
const ORDER = ["Express", "Django", "Spring Boot"];

export interface Problem {
  id: string;
  title: string;
  /** One per stack, in the order they are offered. */
  versions: ChallengeInfo[];
}

/** One entry per problem, in the order the server lists them. */
export function groupProblems(challenges: ChallengeInfo[]): Problem[] {
  const groups = new Map<string, ChallengeInfo[]>();
  for (const c of challenges) groups.set(c.problem, [...(groups.get(c.problem) ?? []), c]);
  const rank = (c: ChallengeInfo) => {
    const i = ORDER.indexOf(c.stackName ?? "");
    return i === -1 ? ORDER.length : i;
  };
  return [...groups].map(([id, versions]) => ({ id, title: versions[0].title, versions: versions.sort((a, b) => rank(a) - rank(b)) }));
}

/** The stacks there is a choice between, in the order they are offered. */
export function stackNames(problems: Problem[]): string[] {
  const names = new Set(problems.filter((p) => p.versions.length > 1).flatMap((p) => p.versions.map((v) => v.stackName ?? v.stack)));
  return [...ORDER.filter((n) => names.has(n)), ...[...names].filter((n) => !ORDER.includes(n))];
}

/** The version a card has selected: the preferred stack where the problem has it, otherwise the version it was first written in. */
export function chosenVersion(p: Problem, preferred: string | null): ChallengeInfo {
  return p.versions.find((v) => v.stackName !== null && v.stackName === preferred) ?? p.versions.find((v) => v.id === p.id) ?? p.versions[0];
}

/** Where an arrow, Home or End key moves the selection to; null for any other key. */
export function nextIndex(key: string, index: number, count: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function readStack(): string | null {
  try {
    return window.localStorage.getItem(STACK_KEY);
  } catch {
    return null; // storage switched off: the choice lasts as long as the page
  }
}

export function saveStack(stack: string): void {
  try {
    window.localStorage.setItem(STACK_KEY, stack);
  } catch {
    // Not remembered; the page keeps it.
  }
}
