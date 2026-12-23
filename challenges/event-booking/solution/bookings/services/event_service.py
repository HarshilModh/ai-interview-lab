from datetime import datetime

from django.db import transaction
from django.db.models import QuerySet

from bookings import clock
from bookings.errors import Conflict, Forbidden, NotFound
from bookings.models import Booking, Event, User
from bookings.repositories import bookings, events
from bookings.services import waitlist


def get_event(event_id: int) -> Event:
    event = events.get(event_id)
    if event is None:
        raise NotFound("event not found")
    return event


def list_upcoming(available_only: bool) -> QuerySet[Event]:
    return events.upcoming(clock.now(), available_only)


def create_event(organizer: User, title: str, starts_at: datetime, capacity: int, price_cents: int) -> Event:
    event = events.create(
        organizer, clock.now(), title=title, starts_at=starts_at, capacity=capacity, price_cents=price_cents
    )
    return get_event(event.id)


def list_bookings(user: User, event_id: int) -> QuerySet[Booking]:
    return bookings.for_event(_organized_by(user, event_id))


@transaction.atomic
def change_capacity(user: User, event_id: int, capacity: int) -> Event:
    event = _organized_by(user, event_id)
    ensure_open(event)
    if capacity < bookings.confirmed_seats(event):
        raise Conflict("more seats than that are already confirmed")
    events.set_capacity(event, capacity)
    waitlist.promote(event)
    return get_event(event_id)


@transaction.atomic
def cancel_event(user: User, event_id: int) -> Event:
    event = _organized_by(user, event_id)
    ensure_open(event)
    events.set_status(event, Event.Status.CANCELLED)
    bookings.cancel_all(event)
    return get_event(event_id)


def ensure_open(event: Event) -> None:
    """Nothing about an event can change once it is cancelled or has started."""
    if event.status == Event.Status.CANCELLED:
        raise Conflict("the event is cancelled")
    if event.starts_at <= clock.now():
        raise Conflict("the event has already started")


def _organized_by(user: User, event_id: int) -> Event:
    event = get_event(event_id)
    if event.organizer_id != user.id:
        raise Forbidden("only the organizer can do this")
    return event
