import type { Db } from '../db/connection';
import type { Event, EventStatus, NewEvent } from '../models/event';
import { type Page, type PageRequest, selectPage } from '../utils/page';

interface EventRow {
  id: number;
  title: string;
  organizer_id: number;
  organizer_name: string;
  starts_at: number;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  seats_left: number;
  waiting: number;
}

/** Events with `seats_left` and `waiting` (the number of bookings on the waitlist). */
const EVENTS = `
  SELECT e.*, o.name AS organizer_name,
    e.capacity - (
      SELECT COALESCE(SUM(b.seats), 0) FROM bookings b WHERE b.event_id = e.id AND b.status = 'confirmed'
    ) AS seats_left,
    (SELECT COUNT(*) FROM bookings b WHERE b.event_id = e.id AND b.status = 'waitlisted') AS waiting
  FROM events e JOIN users o ON o.id = e.organizer_id`;

function toModel(row: EventRow): Event {
  return {
    id: row.id,
    title: row.title,
    organizer: { id: row.organizer_id, name: row.organizer_name },
    startsAt: row.starts_at,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    seatsLeft: row.seats_left,
    waiting: row.waiting,
  };
}

export class EventRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): Event | undefined {
    const row = this.db.prepare(`${EVENTS} WHERE e.id = ?`).get(id) as EventRow | undefined;
    return row ? toModel(row) : undefined;
  }

  /** Events people can still book, the soonest first. */
  findUpcoming(now: number, availableOnly: boolean, page: PageRequest): Page<Event> {
    const conditions = ["e.status = 'scheduled'"];
    conditions.push('e.starts_at > @now');
    if (availableOnly) {
      conditions.push('seats_left > 0');
    }
    const sql = `${EVENTS} WHERE ${conditions.join(' AND ')} ORDER BY e.starts_at, e.id`;
    return selectPage(this.db, sql, { now }, page, toModel);
  }

  create(organizerId: number, event: NewEvent, createdAt: number): Event {
    const result = this.db
      .prepare(
        `INSERT INTO events (organizer_id, title, starts_at, capacity, price_cents, created_at)
         VALUES (@organizerId, @title, @startsAt, @capacity, @priceCents, @createdAt)`,
      )
      .run({ ...event, organizerId, createdAt });
    return this.findById(Number(result.lastInsertRowid))!;
  }

  setCapacity(id: number, capacity: number): void {
    this.db.prepare('UPDATE events SET capacity = ? WHERE id = ?').run(capacity, id);
  }

  setStatus(id: number, status: EventStatus): void {
    this.db.prepare('UPDATE events SET status = ? WHERE id = ?').run(status, id);
  }
}
