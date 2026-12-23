from datetime import datetime

from django.db.models import QuerySet, Sum

from bookings.models import Booking, Event, User

ACTIVE = (Booking.Status.CONFIRMED, Booking.Status.WAITLISTED)


def get(booking_id: int) -> Booking | None:
    return Booking.objects.select_related("event", "user").filter(pk=booking_id).first()


def create(event: Event, user: User, seats: int, status: Booking.Status, total_cents: int, created_at: datetime) -> Booking:
    return Booking.objects.create(
        event=event, user=user, seats=seats, status=status, total_cents=total_cents, created_at=created_at
    )


def set_status(booking: Booking, status: Booking.Status) -> None:
    booking.status = status
    booking.save(update_fields=["status"])


def confirmed_seats(event: Event) -> int:
    confirmed = event.bookings.filter(status=Booking.Status.CONFIRMED)
    return confirmed.aggregate(total=Sum("seats"))["total"] or 0


def seats_held_by(event: Event, user: User) -> int:
    """Seats this user has at the event, confirmed or waiting."""
    held = event.bookings.filter(user=user, status__in=ACTIVE)
    return held.aggregate(total=Sum("seats"))["total"] or 0


def waitlist(event: Event) -> QuerySet[Booking]:
    """Bookings waiting for seats, the longest waiting first."""
    return event.bookings.filter(status=Booking.Status.WAITLISTED).order_by("created_at", "id")


def for_event(event: Event) -> QuerySet[Booking]:
    """An event's active bookings, in the order they were made."""
    return event.bookings.filter(status__in=ACTIVE).select_related("event", "user").order_by("created_at", "id")


def for_user(user: User) -> QuerySet[Booking]:
    """Everything a user has booked, cancelled bookings included, the newest first."""
    return user.bookings.select_related("event", "user").order_by("-created_at", "-id")


def cancel_all(event: Event) -> None:
    event.bookings.filter(status__in=ACTIVE).update(status=Booking.Status.CANCELLED)
