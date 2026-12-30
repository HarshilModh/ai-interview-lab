import type { Database } from 'better-sqlite3';
import type { Clock } from '../clock';
import type { Services } from '../services';

// Ids are fixed so tests and the README can refer to them.
const ADA = { id: 1, name: 'Ada' };
const BEN = { id: 2, name: 'Ben' };
const CLEO = { id: 3, name: 'Cleo' };
const DEV = { id: 4, name: 'Dev' };
const ELI = { id: 5, name: 'Eli' };

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export function seedUsers(db: Database): void {
  const insert = db.prepare('INSERT INTO users (id, name) VALUES (@id, @name)');
  for (const user of [ADA, BEN, CLEO, DEV, ELI]) insert.run(user);
}

/** A few events to try the API with, always in the days after the service starts. */
export function seedEvents({ events, bookings }: Services, clock: Clock): void {
  const start = Math.floor(clock.now() / HOUR) * HOUR;
  const workshop = events.createEvent(ADA, {
    title: 'Pottery workshop',
    startsAt: start + 3 * DAY,
    capacity: 8,
    priceCents: 2500,
  });
  events.createEvent(ADA, { title: 'Rooftop concert', startsAt: start + 10 * DAY, capacity: 120, priceCents: 4000 });
  events.createEvent(CLEO, { title: 'Chess evening', startsAt: start + 5 * DAY, capacity: 20, priceCents: 0 });
  bookings.book(BEN, workshop.id, 6);
  bookings.book(CLEO, workshop.id, 3);
}
