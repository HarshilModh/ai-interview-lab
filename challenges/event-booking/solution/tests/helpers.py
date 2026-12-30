from datetime import datetime, timedelta, timezone

from rest_framework.test import APIClient

# Seeded users (see the README). In these tests Ada organizes and the others book.
ADA, BEN, CLEO, DEV, ELI = 1, 2, 3, 4, 5

START = datetime(2026, 3, 2, 9, 0, tzinfo=timezone.utc)


class FakeClock:
    def __init__(self) -> None:
        self._now = START

    def now(self) -> datetime:
        return self._now

    def advance(self, **delta) -> None:
        self._now += timedelta(**delta)


class Api:
    def __init__(self, clock: FakeClock) -> None:
        self.clock = clock
        self.client = APIClient()

    def get(self, path: str, user: int = ADA, **query):
        return self.client.get(path, query, headers={"X-User-Id": str(user)})

    def post(self, path: str, user: int = ADA, **body):
        return self.client.post(path, body, format="json", headers={"X-User-Id": str(user)})

    def patch(self, path: str, user: int = ADA, **body):
        return self.client.patch(path, body, format="json", headers={"X-User-Id": str(user)})

    # Steps that must succeed before a test gets to its point.

    def event(self, user: int = ADA, days: int = 7, **fields) -> int:
        """Publish an event that starts in `days` days and return its id."""
        starts_at = self.clock.now() + timedelta(days=days)
        body = {"title": "Pottery workshop", "starts_at": starts_at.isoformat(), "capacity": 10, "price_cents": 1000}
        res = self.post("/events", user, **{**body, **fields})
        assert res.status_code == 201, res.json()
        return res.json()["id"]

    def book(self, user: int, event_id: int, seats: int = 1) -> int:
        """Book seats and return the booking's id. Each booking is made a minute after the one before."""
        self.clock.advance(minutes=1)
        res = self.post(f"/events/{event_id}/bookings", user, seats=seats)
        assert res.status_code == 201, res.json()
        return res.json()["id"]

    def status(self, booking_id: int) -> str:
        return self.get(f"/bookings/{booking_id}").json()["status"]
