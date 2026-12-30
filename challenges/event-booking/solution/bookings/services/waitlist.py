from bookings.models import Booking, Event
from bookings.repositories import bookings


def free_seats(event: Event) -> int:
    return event.capacity - bookings.confirmed_seats(event)


def promote(event: Event) -> None:
    """
    Give free seats to the bookings that have waited longest.

    The queue is strict: when the first booking in it does not fit, nobody
    behind it is confirmed, however small their booking is.
    """
    free = free_seats(event)
    for booking in bookings.waitlist(event):
        if booking.seats > free:
            break
        bookings.set_status(booking, Booking.Status.CONFIRMED)
        free -= booking.seats


def position(booking: Booking) -> int | None:
    """Place in the queue, starting at 1; None for a booking that is not waiting."""
    if booking.status != Booking.Status.WAITLISTED:
        return None
    queue = list(bookings.waitlist(booking.event).values_list("id", flat=True))
    return queue.index(booking.id) + 1
