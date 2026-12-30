import type { Booking } from '../models/booking';
import type { Event } from '../models/event';
import type { BookingRepository } from '../repositories/bookingRepository';

export class Waitlist {
  constructor(private readonly bookings: BookingRepository) {}

  freeSeats(event: Event): number {
    return event.capacity - this.bookings.confirmedSeats(event.id);
  }

  isEmpty(event: Event): boolean {
    return this.bookings.findWaitlist(event.id).length === 0;
  }

  /**
   * Gives free seats to the bookings that have waited longest. The queue is
   * strict: when the first booking in it does not fit, nobody behind it is
   * confirmed, however small their booking is.
   */
  promote(event: Event): void {
    let free = this.freeSeats(event);
    for (const booking of this.bookings.findWaitlist(event.id)) {
      if (booking.seats > free) break;

      this.bookings.setStatus(booking.id, 'confirmed');
      free -= booking.seats;
    }
  }

  /** Place in the queue, starting at 1; null for a booking that is not waiting. */
  position(booking: Booking): number | null {
    if (booking.status !== 'waitlisted') return null;
    const queue = this.bookings.findWaitlist(booking.eventId);
    return queue.findIndex((waiting) => waiting.id === booking.id) + 1;
  }
}
