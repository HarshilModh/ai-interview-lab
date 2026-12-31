import { createHmac, timingSafeEqual } from "node:crypto";
import { alertOwner } from "./alert.js";
import { listChallenges } from "./challenges.js";
import { clock } from "./clock.js";
import type { LimitSettings } from "./config.js";
import { HttpError } from "./errors.js";
import type { Db, Query } from "./store/db.js";
import type { AttemptRecord } from "./store/Store.js";

// ======================================================================
// THE LIMITS OF HOSTED MODE
// ======================================================================
//
//   per person    rounds started on a day, and rounds open at a time
//   everybody     the time that all sandboxes of a day run together
//   per round     the time of its sandboxes (sandboxTime.ts), and what is stored of it (PgStore.ts)
//   all rounds    the last day on which one can start, for when the credit at E2B ends
//
// Those per person and of everybody are counted in the table daily_use, inside the transactions that store a round and
// its sandbox time. So they hold for requests at the same moment and after a restart. A day is a day
// in UTC. Requests per minute are in requests.ts.
//
// The accounts in LIMIT_NOT_FOR can always start a round, and its sandboxes may run for any time. Their use is counted all the same.
//
// Whoever enters PROMO_CODE may start more rounds a day from then on. It is kept with the account, and it
// ends for everybody when the code is changed or taken away. No other limit changes with it.

/** Any fixed number: starts of one person wait for each other. */
const LOCK = 7_346_202;
/** The row that counts for all people together. */
export const EVERYBODY = "everybody";
const DAY_MS = 24 * 3600_000;
/** How long before the last day for new rounds the start screen says it. */
const SAID_BEFORE_MS = 14 * DAY_MS;
/** From which part of what is shared the owner is told, and how often the size of the database is looked at. */
const ALERT_AT = 0.8;
const LOOK_AFTER_MS = 3600_000;

export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
/** When the next day begins. */
const nextDay = (ms: number): number => (Math.floor(ms / DAY_MS) + 1) * DAY_MS;

/** How big the database is. */
export async function databaseBytes(query: Query): Promise<number> {
  const [{ bytes }] = await query<{ bytes: number }>("select pg_database_size(current_database())::float8 as bytes");
  return bytes;
}

export interface Refusal {
  limit: "ended" | "open" | "rounds" | "hours";
  message: string;
  /** When it is possible again (ISO 8601). The page says it in the person's own time zone. Null: when they end a round, or not for now. */
  again: string | null;
}

/** What the start screen says about the limits. */
export interface Standing {
  roundsPerDay: number;
  /** Null: there is no limit for this person. */
  roundsLeft: number | null;
  /** Why no round can be started now. */
  refusal: Refusal | null;
  /** Until when rounds can be started (ISO 8601), once that is near. */
  until: string | null;
  /** Whether a promo code would give this person more rounds a day. */
  promo: boolean;
}

export class Limits {
  private timer: NodeJS.Timeout | null = null;
  private lookedAt = -Infinity;

  constructor(readonly settings: LimitSettings, private readonly secret: string) {}

  private async personOf(query: Query, owner: string): Promise<{ person: string; free: boolean }> {
    const [account] = await query<{ number: string }>(
      `select "accountId" as number from "account" where "userId" = $1 and "providerId" = 'github'`, [owner],
    );
    const person = createHmac("sha256", this.secret).update(account ? `github ${account.number}` : `user ${owner}`).digest("base64url");
    return { person, free: !!account && this.settings.notFor.includes(account.number) };
  }

  /** For the start screen. The start itself checks again. */
  async standing(db: Db, owner: string): Promise<Standing> {
    const { person, free } = await this.personOf(db.query, owner);
    if (free) return { roundsPerDay: this.settings.roundsPerDay, roundsLeft: null, refusal: null, until: null, promo: false };
    return this.look(db.query, owner, person, clock.now());
  }

  /** What is stored of the promo code. In any case, because it may be typed by hand. */
  private markOf(code: string): string {
    return createHmac("sha256", this.secret).update(`promo ${code.trim().toLowerCase()}`).digest("base64url");
  }

  /** Somebody entered a promo code. Throws when it is not the one. */
  async redeem(db: Db, owner: string, code: unknown): Promise<Standing> {
    const { promo } = this.settings;
    const mark = promo && this.markOf(promo.code);
    if (!mark || typeof code !== "string" || !timingSafeEqual(Buffer.from(this.markOf(code)), Buffer.from(mark))) {
      throw new HttpError(400, "This promo code is not valid.");
    }
    await db.query("insert into promo_uses (owner, code) values ($1, $2) on conflict (owner) do update set code = excluded.code, used_at = now()", [owner, mark]);
    return this.standing(db, owner);
  }

  /** How many rounds this person may start on a day, and whether a promo code would make it more. */
  private async allowance(query: Query, owner: string): Promise<{ roundsPerDay: number; promo: boolean }> {
    const { roundsPerDay, promo } = this.settings;
    if (!promo || promo.roundsPerDay <= roundsPerDay) return { roundsPerDay, promo: false };
    const used = await query("select 1 as yes from promo_uses where owner = $1 and code = $2", [owner, this.markOf(promo.code)]);
    return used.length ? { roundsPerDay: promo.roundsPerDay, promo: false } : { roundsPerDay, promo: true };
  }

  private async look(query: Query, owner: string, person: string, now: number): Promise<Standing> {
    const { openRounds, serviceHoursPerDay, roundsEndAt } = this.settings;
    const { roundsPerDay, promo } = await this.allowance(query, owner);
    // Not one whose time is up, which the server is finishing, nor one that can no longer be opened to end it.
    const [{ open }] = await query<{ open: number }>(
      `select count(*)::int as open from rounds
       where owner = $1 and status = 'active' and (deadline is null or deadline > $2) and record ->> 'challengeId' = any($3::text[])`,
      [owner, new Date(now).toISOString(), listChallenges().map((c) => c.id)],
    );
    const used = await query<{ person: string; rounds: number; seconds: number }>(
      "select person, rounds, seconds from daily_use where day = $1 and person = any($2::text[])", [dayOf(now), [person, EVERYBODY]],
    );
    const started = used.find((u) => u.person === person)?.rounds ?? 0;
    const seconds = used.find((u) => u.person === EVERYBODY)?.seconds ?? 0;
    const endsAt = roundsEndAt ?? Infinity;
    const again = nextDay(now) < endsAt ? new Date(nextDay(now)).toISOString() : null;
    const refusal: Refusal | null =
      now >= endsAt
        ? { limit: "ended", again: null, message: "No new rounds can start for now. Rounds in progress go on, and your reports and replays stay here." }
      : open >= openRounds
        ? { limit: "open", again: null, message: open === 1 ? "You have a round in progress. Finish or end it, then start another one." : `You have ${open} rounds in progress, which is the most at one time. Finish or end one, then start another one.` }
      : started >= roundsPerDay
        ? { limit: "rounds", again, message: `You have started ${started === 1 ? "a round" : `${started} rounds`} today, which is the most for one day.` }
      : seconds >= serviceHoursPerDay * 3600
        ? { limit: "hours", again, message: "The free sandbox time that everybody shares is used up for today. Rounds in progress go on." }
      : null;
    const until = now < endsAt && now >= endsAt - SAID_BEFORE_MS ? new Date(endsAt).toISOString() : null;
    return { roundsPerDay, roundsLeft: Math.max(0, roundsPerDay - started), refusal, until, promo };
  }

  /** Count a round that is being stored in this transaction. Throws when it may not be started. Returns whether it is one without limits. */
  async admit(query: Query, { owner, createdAt }: AttemptRecord): Promise<boolean> {
    if (!owner) return false;
    const { person, free } = await this.personOf(query, owner);
    await query("select pg_advisory_xact_lock($1, hashtext($2))", [LOCK, person]);
    const refusal = free ? null : (await this.look(query, owner, person, Date.parse(createdAt))).refusal;
    if (refusal) throw new HttpError(refusal.limit === "open" ? 409 : refusal.limit === "ended" ? 403 : 429, refusal.message, { limit: refusal.limit, again: refusal.again });
    await query(
      "insert into daily_use (day, person, rounds) values ($1, $2, 1) on conflict (day, person) do update set rounds = daily_use.rounds + 1",
      [createdAt.slice(0, 10), person],
    );
    return free;
  }

  /** The round did not start, so it does not count. */
  async giveBack(query: Query, { owner, createdAt }: AttemptRecord): Promise<void> {
    if (!owner) return;
    await query("update daily_use set rounds = rounds - 1 where day = $1 and person = $2 and rounds > 0", [createdAt.slice(0, 10), (await this.personOf(query, owner)).person]);
  }

  /** Sandboxes of the service ran from one moment to the other. Each day gets its own part. */
  async ran(query: Query, from: number, to: number): Promise<void> {
    for (let at = from; at < to; at = nextDay(at)) {
      const [{ seconds }] = await query<{ seconds: number }>(
        "insert into daily_use (day, person, seconds) values ($1, $2, $3) on conflict (day, person) do update set seconds = daily_use.seconds + excluded.seconds returning seconds",
        [dayOf(at), EVERYBODY, (Math.min(to, nextDay(at)) - at) / 1000],
      );
      const hours = this.settings.serviceHoursPerDay;
      if (seconds >= ALERT_AT * hours * 3600) alertOwner("hours", `Sandboxes ran for ${(seconds / 3600).toFixed(1)} of the ${hours} hours that everybody shares on one day.`);
    }
  }

  /**
   * Remove what is older than two days: now, and shortly after midnight for as long as anything is
   * left. With nothing left there is no timer, so that the database can sleep. Never fails.
   */
  async tidy(db: Db): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    let left = true;
    try {
      const now = clock.now();
      await db.query("delete from daily_use where day < $1", [dayOf(now - DAY_MS)]);
      left = (await db.query("select 1 as yes from daily_use limit 1")).length > 0;
    } catch {
      /* the database reports its own errors */
    }
    if (left) this.tidyLater(db);
  }

  /** Tell the owner when the database gets full. Asked when a round was stored, so that it does not keep the database awake. Never fails. */
  async checkSize(db: Db): Promise<void> {
    if (clock.now() < this.lookedAt + LOOK_AFTER_MS) return;
    this.lookedAt = clock.now();
    try {
      const part = (await databaseBytes(db.query)) / this.settings.databaseBytes;
      if (part >= ALERT_AT) alertOwner("database", `The database is ${Math.floor(part * 100)}% full.`);
    } catch {
      /* the database reports its own errors */
    }
  }

  /** Something was counted, so that there will be something to remove. */
  tidyLater(db: Db): void {
    this.timer ??= setTimeout(() => void this.tidy(db), nextDay(clock.now()) + 60_000 - clock.now()).unref();
  }
}
