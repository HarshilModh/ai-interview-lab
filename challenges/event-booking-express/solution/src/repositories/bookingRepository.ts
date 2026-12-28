import type { Db } from '../db/connection';
import type { Booking, BookingStatus } from '../models/booking';
import { type Page, type PageRequest, selectPage } from '../utils/page';

interface BookingRow {
  id: number;
  event_id: number;
  event_title: string;
  user_id: number;
  user_name: string;
  seats: number;
  status: BookingStatus;
  total_cents: number;
  created_at: number;
}

const BOOKINGS = `
  SELECT b.*, e.title AS event_title, u.name AS user_name
  FROM bookings b JOIN events e ON e.id = b.event_id JOIN users u ON u.id = b.user_id`;

const ACTIVE = "('confirmed', 'waitlisted')";

function toModel(row: BookingRow): Booking {
  return {
    id: row.id,
    eventId: row.event_id,
    eventTitle: row.event_title,
    user: { id: row.user_id, name: row.user_name },
    seats: row.seats,
    status: row.status,
    totalCents: row.total_cents,
    createdAt: row.created_at,
  };
}

export class BookingRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): Booking | undefined {
    const row = this.db.prepare(`${BOOKINGS} WHERE b.id = ?`).get(id) as BookingRow | undefined;
    return row ? toModel(row) : undefined;
  }

  create(eventId: number, userId: number, seats: number, status: BookingStatus, totalCents: number, createdAt: number): Booking {
    const result = this.db
      .prepare(
        `INSERT INTO bookings (event_id, user_id, seats, status, total_cents, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(eventId, userId, seats, status, totalCents, createdAt);
    return this.findById(Number(result.lastInsertRowid))!;
  }

  setStatus(id: number, status: BookingStatus): void {
    this.db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(status, id);
  }

  confirmedSeats(eventId: number): number {
    const row = this.db
      .prepare("SELECT COALESCE(SUM(seats), 0) AS seats FROM bookings WHERE event_id = ? AND status = 'confirmed'")
      .get(eventId) as { seats: number };
    return row.seats;
  }

  /** Seats this user has at the event, confirmed or waiting. */
  seatsHeldBy(userId: number, eventId: number): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(seats), 0) AS seats FROM bookings
         WHERE event_id = ? AND user_id = ? AND status IN ${ACTIVE}`,
      )
      .get(eventId, userId) as { seats: number };
    return row.seats;
  }

  /** Bookings waiting for seats, the longest waiting first. */
  findWaitlist(eventId: number): Booking[] {
    const rows = this.db
      .prepare(`${BOOKINGS} WHERE b.event_id = ? AND b.status = 'waitlisted' ORDER BY b.created_at, b.id`)
      .all(eventId) as BookingRow[];
    return rows.map(toModel);
  }

  /** An event's active bookings, in the order they were made. */
  findByEvent(eventId: number, page: PageRequest): Page<Booking> {
    const sql = `${BOOKINGS} WHERE b.event_id = @eventId AND b.status IN ${ACTIVE} ORDER BY b.created_at, b.id`;
    return selectPage(this.db, sql, { eventId }, page, toModel);
  }

  /** Everything a user has booked, cancelled bookings included, the newest first. */
  findByUser(userId: number, page: PageRequest): Page<Booking> {
    const sql = `${BOOKINGS} WHERE b.user_id = @userId ORDER BY b.created_at DESC, b.id DESC`;
    return selectPage(this.db, sql, { userId }, page, toModel);
  }

  cancelAll(eventId: number): void {
    this.db.prepare(`UPDATE bookings SET status = 'cancelled' WHERE event_id = ? AND status IN ${ACTIVE}`).run(eventId);
  }
}
