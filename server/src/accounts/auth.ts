import { betterAuth } from "better-auth";
import { toNodeHandler } from "better-auth/node";
import type pg from "pg";
import { ASK_FOR_MS, databaseOn, DatabaseError, whileAway } from "../store/db.js";
import type { Accounts } from "./gate.js";

/** Sign-in for hosted mode, with GitHub and the library better-auth. Imported only by that mode. */
export interface AuthSettings {
  pool: pg.Pool;
  secret: string;
  /** The one address of the app, without a slash at the end. */
  publicUrl: string;
  github: { clientId: string; clientSecret: string };
  /** Whether people without an account can make one. */
  signUps: boolean;
}

/** How long a browser's own copy of its sign-in is believed without asking the database. */
const COPY_SECONDS = 300;

/** The app needs none of these after the sign-in. */
const noTokens = { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null };

/** What the library reports, without what may be private in it. The database reports its own errors. */
function log(level: string, message: string, ...more: unknown[]): void {
  if (more.some((m) => causeIn(m))) return;
  const reason = more.find((m) => m instanceof Error)?.message;
  const text = `[sign-in] ${message}${reason ? `: ${reason}` : ""}`.replace(/[^\s"'<>]+@[^\s"'<>]+/g, "***");
  if (level === "error") console.error(text);
  else console.warn(text);
}

/** The DatabaseError behind an error of the library. */
function causeIn(e: unknown): DatabaseError | null {
  for (let x = e, n = 0; x instanceof Error && n < 5; x = x.cause, n++) if (x instanceof DatabaseError) return x;
  return null;
}

export function authOptions(s: AuthSettings) {
  return {
    appName: "Rehearse",
    baseURL: s.publicUrl,
    secret: s.secret,
    database: s.pool,
    socialProviders: {
      // Only the email address. The library would also ask for the whole profile.
      github: { ...s.github, disableSignUp: !s.signUps, disableDefaultScope: true, scope: ["user:email"], requireEmailVerification: true, mapProfileToUser: () => ({ image: undefined }) },
    },
    session: { expiresIn: 7 * 24 * 3600, updateAge: 24 * 3600, cookieCache: { enabled: true, maxAge: COPY_SECONDS } },
    // Said explicitly: the library turns these checks off by itself when it sees a test run.
    advanced: { cookiePrefix: "rehearse", disableOriginCheck: false, disableCSRFCheck: false },
    onAPIError: { errorURL: `${s.publicUrl}/app/?signin=failed` },
    databaseHooks: {
      // By itself the library keeps the IP address and the browser with every session.
      session: { create: { before: async (x: object) => ({ data: { ...x, ipAddress: null, userAgent: null } }) } },
      // The library refuses the session of an unconfirmed address, but would still make its account,
      // which would then stand in the way of the person the address really belongs to.
      user: { create: { before: async (u: { emailVerified: boolean }) => (u.emailVerified ? { data: u } : false) } },
      account: {
        create: { before: async (a: object) => ({ data: { ...a, ...noTokens } }) },
        update: { before: async (a: object) => ({ data: { ...a, ...noTokens } }) },
      },
    },
    telemetry: { enabled: false },
    logger: { log },
  } satisfies Parameters<typeof betterAuth>[0];
}

export const makeAuth = (s: AuthSettings) => betterAuth(authOptions(s));

/** The library answers more addresses than the app uses. The others do not exist here. */
const USED = /^\/api\/auth\/(sign-in\/social|callback\/github|get-session|sign-out)$/;

/** `pool` must be a `guardedPool`: the library reports the errors of its pool as they are. */
export function accountsOn(s: AuthSettings): Accounts {
  const auth = makeAuth(s);
  const answer = toNodeHandler(auth);
  const db = databaseOn(s.pool);
  /** Accounts that are deleted, for as long as a browser may still have its copy of a sign-in. */
  const gone = new Set<string>();
  return {
    publicUrl: s.publicUrl,
    async handle(req, res) {
      if (USED.test((req.url ?? "").split("?")[0])) return answer(req, res);
      res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "not found" }));
    },
    async whoIs(req, res) {
      const headers = new Headers({ cookie: req.headers.cookie ?? "" });
      const ask = () => auth.api.getSession({ headers, query: { disableRefresh: !res }, returnHeaders: true }).catch((e) => {
        // It ended at this same moment, for example by signing out in another tab.
        if (e?.status === "UNAUTHORIZED") return null;
        throw causeIn(e) ?? e;
      });
      const found = await whileAway(ask, Date.now() + ASK_FOR_MS);
      for (const cookie of found?.headers.getSetCookie() ?? []) res?.appendHeader("set-cookie", cookie);
      if (!found?.response) return null;
      const { session, user } = found.response;
      if (gone.has(user.id)) return null;
      return { id: user.id, name: user.name, email: user.email, session: session.id };
    },
    async remove(id, first) {
      gone.add(id);
      try {
        await first();
        const rounds = new Set<string>(); // kept between two tries, because the second finds nothing any more
        await whileAway(() => db.transaction(async (query) => {
          await query('select 1 from "user" where id = $1 for update', [id]); // no round can begin now
          for (const r of await query<{ id: string }>("select id from rounds where owner = $1", [id])) rounds.add(r.id);
          await query('delete from "user" where id = $1', [id]);
        }), Date.now() + ASK_FOR_MS);
        setTimeout(() => gone.delete(id), 2 * COPY_SECONDS * 1000).unref();
        return [...rounds];
      } catch (e) {
        gone.delete(id);
        throw e;
      }
    },
  };
}
