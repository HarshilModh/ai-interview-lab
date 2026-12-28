import { type Clock, systemClock } from '../clock';
import type { Db } from '../db/connection';
import { BookingRepository } from '../repositories/bookingRepository';
import { EventRepository } from '../repositories/eventRepository';
import { BookingService } from './bookingService';
import { EventService } from './eventService';
import { Waitlist } from './waitlist';

export interface Services {
  events: EventService;
  bookings: BookingService;
  waitlist: Waitlist;
}

export function createServices(db: Db, clock: Clock = systemClock): Services {
  const bookingRepo = new BookingRepository(db);
  const waitlist = new Waitlist(bookingRepo);
  const events = new EventService(new EventRepository(db), bookingRepo, waitlist, clock);
  const bookings = new BookingService(bookingRepo, events, waitlist, clock);
  return { events, bookings, waitlist };
}
