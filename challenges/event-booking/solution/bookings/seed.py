from datetime import timedelta

from bookings import clock
from bookings.models import User
from bookings.services import booking_service, event_service

# Ids are fixed so tests and the README can refer to them.
USERS = {1: "Ada", 2: "Ben", 3: "Cleo", 4: "Dev", 5: "Eli"}


def seed_users() -> None:
    User.objects.bulk_create(User(id=id, name=name) for id, name in USERS.items())


def seed_events() -> None:
    """A few events to try the API with, always in the days after the service starts."""
    ada, ben, cleo = (User.objects.get(pk=id) for id in (1, 2, 3))
    start = clock.now().replace(minute=0, second=0, microsecond=0)
    workshop = event_service.create_event(ada, "Pottery workshop", start + timedelta(days=3), 8, 2500)
    event_service.create_event(ada, "Rooftop concert", start + timedelta(days=10), 120, 4000)
    event_service.create_event(cleo, "Chess evening", start + timedelta(days=5), 20, 0)
    booking_service.book(ben, workshop.id, 6)
    booking_service.book(cleo, workshop.id, 3)
