from datetime import datetime

from django.db.models import Count, F, Q, QuerySet, Sum
from django.db.models.functions import Coalesce

from bookings.models import Booking, Event, User


def _with_counts() -> QuerySet[Event]:
    """Events with `seats_left` and `waiting` (the number of bookings on the waitlist)."""
    confirmed = Q(bookings__status=Booking.Status.CONFIRMED)
    waitlisted = Q(bookings__status=Booking.Status.WAITLISTED)
    return Event.objects.select_related("organizer").annotate(
        seats_left=F("capacity") - Coalesce(Sum("bookings__seats", filter=confirmed), 0),
        waiting=Count("bookings", filter=waitlisted),
    )


def get(event_id: int) -> Event | None:
    return _with_counts().filter(pk=event_id).first()


def upcoming(now: datetime, available_only: bool) -> QuerySet[Event]:
    """Events people can still book, the soonest first."""
    events = _with_counts().filter(status=Event.Status.SCHEDULED, starts_at__gt=now)
    if available_only:
        events = events.filter(seats_left__gt=0)
    return events.order_by("starts_at", "id")


def create(organizer: User, created_at: datetime, **fields) -> Event:
    return Event.objects.create(organizer=organizer, created_at=created_at, **fields)


def set_capacity(event: Event, capacity: int) -> None:
    event.capacity = capacity
    event.save(update_fields=["capacity"])


def set_status(event: Event, status: Event.Status) -> None:
    event.status = status
    event.save(update_fields=["status"])
