import type { User } from './user';

export type BookingStatus = 'confirmed' | 'waitlisted' | 'cancelled';

export interface Booking {
  id: number;
  eventId: number;
  eventTitle: string;
  user: User;
  seats: number;
  status: BookingStatus;
  /** Fixed when the booking is made, so a later price change does not touch it. */
  totalCents: number;
  /** Milliseconds since the epoch. */
  createdAt: number;
}
