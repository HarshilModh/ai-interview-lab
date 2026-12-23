from django.db import models

from bookings.models.event import Event
from bookings.models.user import User


class Booking(models.Model):
    class Status(models.TextChoices):
        CONFIRMED = "confirmed"
        WAITLISTED = "waitlisted"
        CANCELLED = "cancelled"

    event = models.ForeignKey(Event, on_delete=models.PROTECT, related_name="bookings")
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="bookings")
    seats = models.PositiveIntegerField()
    status = models.CharField(max_length=20, choices=Status.choices)
    # Fixed when the booking is made, so a later price change does not touch it.
    total_cents = models.PositiveIntegerField()
    created_at = models.DateTimeField()
