from datetime import timedelta

from django.db import transaction
from django.db.models import QuerySet

from bookings import clock
from bookings.errors import Conflict, Forbidden, NotFound
from bookings.models import Booking, User
from bookings.repositories import bookings
from bookings.services import event_service, pricing, waitlist

MAX_SEATS_PER_PERSON = 6
CANCELLATION_NOTICE = timedelta(hours=24)


@transaction.atomic
def book(user: User, event_id: int, seats: int) -> Booking:
    event = event_service.get_event(event_id)
    event_service.ensure_open(event)
    if seats > event.capacity:
        raise Conflict("the event does not have that many seats")
    if bookings.seats_held_by(event, user) + seats > MAX_SEATS_PER_PERSON:
        raise Conflict(f"a person can have at most {MAX_SEATS_PER_PERSON} seats at an event")
    # New bookings go behind anyone already waiting, even when they would fit.
    fits = seats <= waitlist.free_seats(event) and not bookings.waitlist(event).exists()
    return bookings.create(
        event,
        user,
        seats,
        status=Booking.Status.CONFIRMED if fits else Booking.Status.WAITLISTED,
        total_cents=pricing.total_cents(event.price_cents, seats),
        created_at=clock.now(),
    )


def get_booking(user: User, booking_id: int) -> Booking:
    """A booking, for the person who made it or the event's organizer."""
    booking = bookings.get(booking_id)
    if booking is None:
        raise NotFound("booking not found")
    if user.id not in (booking.user_id, booking.event.organizer_id):
        raise Forbidden("this booking belongs to someone else")
    return booking


def list_mine(user: User) -> QuerySet[Booking]:
    return bookings.for_user(user)


@transaction.atomic
def cancel(user: User, booking_id: int) -> Booking:
    booking = get_booking(user, booking_id)
    event = booking.event
    if booking.status == Booking.Status.CANCELLED:
        raise Conflict("the booking is already cancelled")
    event_service.ensure_open(event)
    # Organizers can cancel until the start, and leaving the waitlist costs nobody a seat.
    needs_notice = booking.status == Booking.Status.CONFIRMED and user.id != event.organizer_id
    if needs_notice and event.starts_at - clock.now() < CANCELLATION_NOTICE:
        raise Conflict("confirmed seats can only be cancelled up to 24 hours before the start")
    bookings.set_status(booking, Booking.Status.CANCELLED)
    waitlist.promote(event)
    return booking
