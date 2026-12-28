import type { Clock } from '../clock';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors';
import type { Booking } from '../models/booking';
import type { User } from '../models/user';
import type { BookingRepository } from '../repositories/bookingRepository';
import { type Page, type PageQuery, parsePageRequest } from '../utils/page';
import type { EventService } from './eventService';
import { totalCents } from './pricing';
import type { Waitlist } from './waitlist';

const MAX_SEATS_PER_PERSON = 6;
const CANCELLATION_NOTICE_MS = 24 * 60 * 60 * 1000;

export class BookingService {
  constructor(
    private readonly bookings: BookingRepository,
    private readonly events: EventService,
    private readonly waitlist: Waitlist,
    private readonly clock: Clock,
  ) {}

  book(user: User, eventId: number, seats: number): Booking {
    const event = this.events.getEvent(eventId);
    this.events.ensureOpen(event);
    if (seats > event.capacity) {
      throw new ConflictError('the event does not have that many seats');
    }
    if (this.bookings.seatsHeldBy(user.id, event.id) + seats > MAX_SEATS_PER_PERSON) {
      throw new ConflictError(`a person can have at most ${MAX_SEATS_PER_PERSON} seats at an event`);
    }
    // New bookings go behind anyone already waiting, even when they would fit.
    const fits = seats <= this.waitlist.freeSeats(event) && this.waitlist.isEmpty(event);
    return this.bookings.create(
      event.id,
      user.id,
      seats,
      fits ? 'confirmed' : 'waitlisted',
      totalCents(event.priceCents, seats),
      this.clock.now(),
    );
  }

  /** A booking, for the person who made it or the event's organizer. */
  getBooking(user: User, bookingId: number): Booking {
    const booking = this.bookings.findById(bookingId);
    if (!booking) throw new NotFoundError('booking not found');
    const { organizer } = this.events.getEvent(booking.eventId);
    if (user.id !== booking.user.id && user.id !== organizer.id) {
      throw new ForbiddenError('this booking belongs to someone else');
    }
    return booking;
  }

  listMine(user: User, query: PageQuery): Page<Booking> {
    return this.bookings.findByUser(user.id, parsePageRequest(query));
  }

  cancel(user: User, bookingId: number): Booking {
    const booking = this.getBooking(user, bookingId);
    const event = this.events.getEvent(booking.eventId);
    if (booking.status === 'cancelled') {
      throw new ConflictError('the booking is already cancelled');
    }
    this.events.ensureOpen(event);
    // Organizers can cancel until the start, and leaving the waitlist costs nobody a seat.
    const needsNotice = booking.status === 'confirmed' && user.id !== event.organizer.id;
    if (needsNotice && event.startsAt - this.clock.now() < CANCELLATION_NOTICE_MS) {
      throw new ConflictError('confirmed seats can only be cancelled up to 24 hours before the start');
    }

    this.bookings.setStatus(booking.id, 'cancelled');
    this.waitlist.promote(event);
    return { ...booking, status: 'cancelled' };
  }
}
