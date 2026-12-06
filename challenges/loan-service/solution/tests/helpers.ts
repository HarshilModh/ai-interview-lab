import request from 'supertest';
import { createApp } from '../src/app';
import type { Clock } from '../src/clock';
import { createDb } from '../src/db/connection';

// Seeded users (see the README).
export const ANA = 1; // borrower
export const BO = 2; // borrower
export const LOU = 3; // lender

export const START = Date.parse('2026-03-02T09:00:00.000Z');

/** A clock the tests move by hand. */
export function fakeClock(start = START) {
  let now = start;
  return {
    now: () => now,
    set: (ms: number) => {
      now = ms;
    },
    advance: (ms: number) => {
      now += ms;
    },
  } satisfies Clock & Record<string, unknown>;
}

/** A fresh app with its own in-memory database, the seeded users and a fake clock. */
export function makeApi(clock = fakeClock()) {
  const agent = request(createApp(createDb(), clock));
  return {
    clock,
    get: (path: string, as: number) => agent.get(path).set('X-User-Id', String(as)),
    post: (path: string, as: number, body: object = {}) => agent.post(path).set('X-User-Id', String(as)).send(body),
    raw: agent,
  };
}

export type Api = ReturnType<typeof makeApi>;

export const TEN_THOUSAND = { amountCents: 1_000_000, termMonths: 12, annualRateBps: 750 };

export async function requestLoan(api: Api, as: number, fields: object = {}): Promise<number> {
  const res = await api.post('/loans', as, { ...TEN_THOUSAND, ...fields });
  if (res.status !== 201) throw new Error(`could not request a loan: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id;
}

export async function fundedLoan(api: Api, as: number, fields: object = {}): Promise<number> {
  const id = await requestLoan(api, as, fields);
  const res = await api.post(`/loans/${id}/fund`, LOU);
  if (res.status !== 200) throw new Error(`could not fund the loan: ${res.status} ${JSON.stringify(res.body)}`);
  return id;
}
