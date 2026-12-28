import type { User } from './user';

export type EventStatus = 'scheduled' | 'cancelled';

export interface Event {
  id: number;
  title: string;
  organizer: User;
  /** Milliseconds since the epoch. */
  startsAt: number;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  seatsLeft: number;
  /** Bookings on the waitlist. */
  waiting: number;
}

export type NewEvent = Pick<Event, 'title' | 'startsAt' | 'capacity' | 'priceCents'>;
