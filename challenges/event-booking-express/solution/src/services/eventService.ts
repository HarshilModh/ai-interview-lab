import type { Clock } from '../clock';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors';
import type { Booking } from '../models/booking';
import type { Event, NewEvent } from '../models/event';
import type { User } from '../models/user';
import type { BookingRepository } from '../repositories/bookingRepository';
import type { EventRepository } from '../repositories/eventRepository';
import { type Page, type PageQuery, parsePageRequest } from '../utils/page';
import type { Waitlist } from './waitlist';

export class EventService {
  constructor(
    private readonly events: EventRepository,
    private readonly bookings: BookingRepository,
    private readonly waitlist: Waitlist,
    private readonly clock: Clock,
  ) {}

  getEvent(eventId: number): Event {
    const event = this.events.findById(eventId);
    if (!event) throw new NotFoundError('event not found');
    return event;
  }

  listUpcoming(availableOnly: boolean, query: PageQuery): Page<Event> {
    return this.events.findUpcoming(this.clock.now(), availableOnly, parsePageRequest(query));
  }

  createEvent(organizer: User, event: NewEvent): Event {
    return this.events.create(organizer.id, event, this.clock.now());
  }

  listBookings(user: User, eventId: number, query: PageQuery): Page<Booking> {
    const event = this.organizedBy(user, eventId);
    return this.bookings.findByEvent(event.id, parsePageRequest(query));
  }

  changeCapacity(user: User, eventId: number, capacity: number): Event {
    const event = this.organizedBy(user, eventId);
    this.ensureOpen(event);
    if (capacity < this.bookings.confirmedSeats(event.id)) {
      throw new ConflictError('more seats than that are already confirmed');
    }
    this.events.setCapacity(event.id, capacity);
    this.waitlist.promote(this.getEvent(eventId));
    return this.getEvent(eventId);
  }

  cancelEvent(user: User, eventId: number): Event {
    const event = this.organizedBy(user, eventId);
    this.ensureOpen(event);
    this.events.setStatus(event.id, 'cancelled');
    this.bookings.cancelAll(event.id);
    return this.getEvent(eventId);
  }

  /** Nothing about an event can change once it is cancelled or has started. */
  ensureOpen(event: Event): void {
    if (event.status === 'cancelled') {
      throw new ConflictError('the event is cancelled');
    }
    if (event.startsAt <= this.clock.now()) {
      throw new ConflictError('the event has already started');
    }
  }

  private organizedBy(user: User, eventId: number): Event {
    const event = this.getEvent(eventId);
    if (event.organizer.id !== user.id) {
      throw new ForbiddenError('only the organizer can do this');
    }
    return event;
  }
}
