import { createHmac, randomBytes } from "node:crypto";
import type http from "node:http";
import { clock } from "./clock.js";
import { HttpError } from "./errors.js";

/**
 * Requests per minute in hosted mode. Counted in memory only, under codes that change with every
 * start of the server: no address is stored, here or anywhere else.
 */
export const PER_PERSON = 600;
export const PER_ADDRESS = 60;
/** Promo codes one person may try, so that nobody finds one by guessing. */
export const PROMO_TRIES = 10;
const MINUTE = 60_000;

/** The sign-in cookie. Its value is checked by the library; here it only tells requests apart. */
const SIGN_IN = /(?:^|;\s*)(?:__Secure-)?rehearse\.session_token=([^;]+)/;

/** Where a visitor's address comes from: behind CloudFront only this header cannot be made up. */
function addressOf(req: http.IncomingMessage, behindCloudFront: boolean): string {
  const told = behindCloudFront ? req.headers["cloudfront-viewer-address"] : undefined;
  // "address:port", also for IPv6.
  const address = typeof told === "string" ? told.replace(/:\d+$/, "") : (req.socket.remoteAddress ?? "");
  return networkOf(address.replace(/^::ffff:(?=\d+\.)/i, ""));
}

/** One connection to the internet has a whole IPv6 network, so only the first half of the address counts. */
export function networkOf(address: string): string {
  if (!address.includes(":")) return address;
  const [head, tail] = address.split("::").map((part) => part.split(":").filter(Boolean));
  const all = tail ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
  return all.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":");
}

export class RequestLimit {
  private readonly secret = randomBytes(32);
  private windows = new Map<string, { until: number; count: number }>();
  private sweepAt = 0;

  constructor(private readonly behindCloudFront: boolean) {}

  /** A request with a sign-in, before it is known whose it is, which may need the database. */
  signIn(req: http.IncomingMessage): void {
    const token = SIGN_IN.exec(req.headers.cookie ?? "")?.[1];
    if (token) this.count(`sign-in ${token}`, PER_PERSON);
  }

  person(id: string): void {
    this.count(`person ${id}`, PER_PERSON);
  }

  promo(id: string): void {
    this.count(`promo ${id}`, PROMO_TRIES);
  }

  /** A request of nobody who is signed in. */
  stranger(req: http.IncomingMessage): void {
    this.count(`address ${addressOf(req, this.behindCloudFront)}`, PER_ADDRESS);
  }

  private count(who: string, most: number): void {
    const now = clock.now();
    if (now >= this.sweepAt) {
      for (const [key, w] of this.windows) if (now >= w.until) this.windows.delete(key);
      this.sweepAt = now + MINUTE;
    }
    const key = createHmac("sha256", this.secret).update(who).digest("base64url");
    let w = this.windows.get(key);
    if (!w || now >= w.until) this.windows.set(key, (w = { until: now + MINUTE, count: 0 }));
    if (++w.count <= most) return;
    const wait = Math.ceil((w.until - now) / 1000);
    throw new HttpError(429, `Too many requests. Wait ${wait === 1 ? "a second" : `${wait} seconds`}, then try again.`, { waitSeconds: wait });
  }
}
