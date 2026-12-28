import type { Booking } from '../models/booking';
import type { Event } from '../models/event';
import type { Page } from '../utils/page';

// The JSON that goes out.

export function eventJson(event: Event) {
  return {
    id: event.id,
    title: event.title,
    organizer: event.organizer,
    starts_at: timeJson(event.startsAt),
    capacity: event.capacity,
    price_cents: event.priceCents,
    status: event.status,
    seats_left: event.seatsLeft,
    waiting: event.waiting,
  };
}

export function bookingJson(booking: Booking, waitlistPosition: number | null) {
  return {
    id: booking.id,
    event_id: booking.eventId,
    event_title: booking.eventTitle,
    user: booking.user,
    seats: booking.seats,
    status: booking.status,
    total_cents: booking.totalCents,
    waitlist_position: waitlistPosition,
    created_at: timeJson(booking.createdAt),
  };
}

export function pageJson<T>({ items, total, page, pageSize }: Page<T>, itemJson: (item: T) => object) {
  return { items: items.map(itemJson), total, page, page_size: pageSize };
}

/** A time in UTC, with a fraction of a second only when there is one. */
function timeJson(time: number): string {
  return new Date(time).toISOString().replace('.000Z', 'Z');
}
