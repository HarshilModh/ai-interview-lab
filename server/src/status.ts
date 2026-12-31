import type { LimitSettings } from "./config.js";
import { databaseBytes, dayOf, EVERYBODY } from "./limits.js";
import type { Db } from "./store/db.js";

/** How much the service is used, for its owner: numbers only, nothing about one person. */
export interface Status {
  day: string;
  people: number;
  roundsStarted: number;
  hoursUsed: number;
  newAccounts: number;
  accounts: number;
  roundsOpen: number;
  roundsKept: number;
  databaseMb: number;
}

export async function readStatus({ query }: Pick<Db, "query">, now: number): Promise<Status> {
  const day = dayOf(now);
  const [use] = await query<{ people: number; started: number; seconds: number }>(
    `select count(*) filter (where person <> $2 and rounds > 0)::int as people,
            coalesce(sum(rounds) filter (where person <> $2), 0)::int as started,
            coalesce(sum(seconds) filter (where person = $2), 0)::float8 as seconds
     from daily_use where day = $1`, [day, EVERYBODY],
  );
  const [accounts] = await query<{ everybody: number; today: number }>(
    `select count(*)::int as everybody, count(*) filter (where "createdAt" >= $1::timestamptz)::int as today from "user"`, [`${day}T00:00:00Z`],
  );
  const [rounds] = await query<{ kept: number; open: number }>("select count(*)::int as kept, count(*) filter (where status = 'active')::int as open from rounds");
  return {
    day, people: use.people, roundsStarted: use.started, hoursUsed: use.seconds / 3600,
    newAccounts: accounts.today, accounts: accounts.everybody, roundsOpen: rounds.open, roundsKept: rounds.kept,
    databaseMb: (await databaseBytes(query)) / 1024 / 1024,
  };
}

/** The numbers beside their limits. */
export function describeStatus(s: Status, limits: LimitSettings, signUps: boolean): string {
  const lines: [string, string, string][] = [
    ["People with a round today", `${s.people}`, ""],
    ["Rounds started today", `${s.roundsStarted}`, `at most ${limits.roundsPerDay} per person${limits.promo ? `, ${limits.promo.roundsPerDay} with the promo code` : ""}`],
    ["Sandbox time today", `${s.hoursUsed.toFixed(1)} h`, `of ${limits.serviceHoursPerDay} h for everybody`],
    ["New accounts today", `${s.newAccounts}`, `sign-ups are ${signUps ? "open" : "closed"}`],
    ["Accounts", `${s.accounts}`, ""],
    ["Rounds in progress", `${s.roundsOpen}`, `at most ${limits.openRounds} per person`],
    ["Rounds kept", `${s.roundsKept}`, ""],
    ["Database", `${Math.ceil(s.databaseMb)} MB`, `of ${limits.databaseBytes / 1024 / 1024} MB`],
  ];
  if (limits.roundsEndAt !== null) lines.push(["Last day for new rounds", dayOf(limits.roundsEndAt - 1), ""]);
  return [`${s.day} (a day in UTC)`, ...lines.map(([what, n, limit]) => `  ${what.padEnd(26)}${n.padStart(10)}   ${limit}`.trimEnd())].join("\n");
}
