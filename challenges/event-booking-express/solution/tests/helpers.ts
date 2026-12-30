import request from 'supertest';
import { createApp } from '../src/app';
import type { Clock } from '../src/clock';
import { createDb } from '../src/db/connection';
import { seedEvents } from '../src/db/seed';
import { createServices } from '../src/services';

// Seeded users (see the README). In these tests Ada organizes and the others book.
export const ADA = 1;
export const BEN = 2;
export const CLEO = 3;
export const DEV = 4;
export const ELI = 5;

export const START = Date.parse('2026-03-02T09:00:00Z');
export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** A clock the tests move by hand. */
export function fakeClock(start = START) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  } satisfies Clock & Record<string, unknown>;
}

/** A fresh app with its own in-memory database, the seeded users and a fake clock. */
export function makeApi() {
  const clock = fakeClock();
  const db = createDb();
  const agent = request(createApp(db, clock));
  const api = {
    clock,
    raw: agent,
    get: (path: string, as = ADA) => agent.get(path).set('X-User-Id', String(as)),
    post: (path: string, as = ADA, body: object = {}) => agent.post(path).set('X-User-Id', String(as)).send(body),
    patch: (path: string, as = ADA, body: object = {}) => agent.patch(path).set('X-User-Id', String(as)).send(body),
    addSampleEvents: () => seedEvents(createServices(db, clock), clock),

    // Steps that must succeed before a test gets to its point.

    /** Publishes an event of Ada that starts in `days` days and returns its id. */
    event: async ({ days = 7, ...fields }: { days?: number; [field: string]: unknown } = {}): Promise<number> => {
      const starts_at = new Date(clock.now() + days * DAY).toISOString();
      const body = { title: 'Pottery workshop', starts_at, capacity: 10, price_cents: 1000, ...fields };
      const res = await api.post('/events', ADA, body);
      if (res.status !== 201) throw new Error(`could not publish: ${res.status} ${JSON.stringify(res.body)}`);
      return res.body.id;
    },

    /** Books seats and returns the booking's id. Each booking is made a minute after the one before. */
    book: async (as: number, eventId: number, seats = 1): Promise<number> => {
      clock.advance(MINUTE);
      const res = await api.post(`/events/${eventId}/bookings`, as, { seats });
      if (res.status !== 201) throw new Error(`could not book: ${res.status} ${JSON.stringify(res.body)}`);
      return res.body.id;
    },

    status: async (bookingId: number): Promise<string> => (await api.get(`/bookings/${bookingId}`)).body.status,
  };
  return api;
}

export type Api = ReturnType<typeof makeApi>;
