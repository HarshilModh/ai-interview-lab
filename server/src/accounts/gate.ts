import type http from "node:http";
import { HttpError } from "../errors.js";
import type { Store } from "../store/Store.js";

/**
 * Who may do what in hosted mode. The routes (app.ts) and the terminal (terminal.ts) use these same
 * functions. Local mode has no accounts, and there only the checks of the address remain.
 */

export interface Person {
  id: string;
  name: string;
  email: string;
  /** Which sign-in this is: a person has one for each browser. */
  session: string;
}

/** Signing in. The implementation is in auth.ts, which only hosted mode loads. */
export interface Accounts {
  /** The one address of the app, without a slash at the end. */
  publicUrl: string;
  /** Answer a request to /api/auth/. */
  handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void>;
  /** Who sent a request, or null. `res` gets the cookies that extend the sign-in. */
  whoIs(req: http.IncomingMessage, res?: http.ServerResponse): Promise<Person | null>;
}

const LOCAL_HOSTS = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

/** Refusing every other host name stops a web page from reaching this server through DNS rebinding. */
export function isKnownHost(accounts: Accounts | undefined, host: string | undefined): boolean {
  return LOCAL_HOSTS.test(host ?? "") || (!!accounts && host === new URL(accounts.publicUrl).host);
}

/** Whether a request was sent by the application's own page. Browsers always say who sent a change. */
export function isOwnPage(accounts: Accounts | undefined, origin: string | undefined): boolean {
  if (accounts) return origin === accounts.publicUrl;
  return !!origin && URL.canParse(origin) && LOCAL_HOSTS.test(new URL(origin).host);
}

/** The person who sent the request. Throws when nobody is signed in. */
export async function requirePerson(accounts: Accounts, req: http.IncomingMessage, res?: http.ServerResponse): Promise<Person> {
  const person = await accounts.whoIs(req, res);
  if (!person) throw new HttpError(401, "Sign in to continue.");
  return person;
}

/** The owner of a round never changes, so each is asked for once. */
const owners = new WeakMap<Store, Map<string, string | undefined>>();

/** Refuse a round that is not this person's with the answer for one that does not exist. */
export async function requireOwner(store: Store, id: string, person: Person): Promise<void> {
  const known = owners.get(store) ?? new Map<string, string | undefined>();
  owners.set(store, known);
  if (!known.has(id)) {
    const rec = await store.get(id);
    if (rec) known.set(id, rec.owner);
  }
  if (known.get(id) !== person.id) throw new HttpError(404, NO_ROUND);
}

export const NO_ROUND = "attempt not found";
