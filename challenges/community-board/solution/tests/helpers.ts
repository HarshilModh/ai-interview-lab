import request from 'supertest';
import { createApp } from '../src/app';
import type { Clock } from '../src/clock';
import { createDb } from '../src/db/connection';

// Seeded users (see the README).
export const MIA = 1;
export const NOOR = 2;
export const OLI = 3;
export const PAT = 4; // moderator
export const QUINN = 5;

export const MINUTE = 60 * 1000;

/** A clock the tests move by hand. */
export function fakeClock(start = Date.parse('2026-03-02T09:00:00.000Z')) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  } satisfies Clock & Record<string, unknown>;
}

/** A fresh app with its own in-memory database, the seeded users and a fake clock. */
export function makeApi(clock = fakeClock()) {
  const db = createDb();
  const agent = request(createApp(db, clock));
  return {
    clock,
    /** Emails the service has sent to this address, oldest first. */
    emailsTo: (email: string) =>
      db.prepare('SELECT subject, body FROM outbox WHERE to_email = ? ORDER BY id').all(email) as { subject: string; body: string }[],
    get: (path: string, as: number) => agent.get(path).set('X-User-Id', String(as)),
    post: (path: string, as: number, body: object = {}) => agent.post(path).set('X-User-Id', String(as)).send(body),
    raw: agent,
  };
}

export type Api = ReturnType<typeof makeApi>;

/** Asks for a reset link and returns the token from the email it sent. */
export async function resetToken(api: Api, email: string): Promise<string> {
  const res = await api.raw.post('/password-resets').send({ email });
  if (res.status !== 202) throw new Error(`reset request failed: ${res.status}`);
  const emails = api.emailsTo(email);
  const match = emails.at(-1)?.body.match(/token=([0-9a-f]+)/);
  if (!match) throw new Error('no reset email was sent');
  return match[1];
}

export async function writePost(api: Api, as: number, body = 'Lost cat near the park, grey with a white tail'): Promise<number> {
  const res = await api.post('/posts', as, { body });
  if (res.status !== 201) throw new Error(`could not post: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id;
}

export async function report(api: Api, as: number, postId: number, reason = 'spam') {
  return api.post(`/posts/${postId}/reports`, as, { reason });
}
