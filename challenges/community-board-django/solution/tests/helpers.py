import re
from datetime import datetime, timedelta, timezone

from rest_framework.test import APIClient

from board.models import OutboxEmail

# Seeded users (see the README).
MIA = 1
NOOR = 2
OLI = 3
PAT = 4  # moderator
QUINN = 5

START = datetime(2026, 3, 2, 9, 0, tzinfo=timezone.utc)


class FakeClock:
    """A clock the tests move by hand."""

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

    def get(self, path: str, user: int):
        return self.client.get(path, headers={"X-User-Id": str(user)})

    def post(self, path: str, user: int | None = None, **body):
        """A request of the user, or of someone who is not signed in."""
        headers = {} if user is None else {"X-User-Id": str(user)}
        return self.client.post(path, body, format="json", headers=headers)

    def emails_to(self, address: str) -> list[OutboxEmail]:
        """Emails the service has sent to this address, oldest first."""
        return list(OutboxEmail.objects.filter(to_email=address).order_by("id"))

    def reset_token(self, email: str) -> str:
        """Asks for a reset link and returns the token from the email it sent."""
        res = self.post("/password-resets", email=email)
        assert res.status_code == 202, f"the reset request failed: {res.status_code}"
        emails = self.emails_to(email)
        assert emails, "no reset email was sent"
        return re.search(r"token=([0-9a-f]+)", emails[-1].body)[1]

    def write_post(self, user: int, body: str = "Lost cat near the park, grey with a white tail") -> int:
        res = self.post("/posts", user, body=body)
        assert res.status_code == 201, f"could not post: {res.status_code} {res.content!r}"
        return res.json()["id"]

    def report(self, user: int, post_id: int, reason: str = "spam"):
        return self.post(f"/posts/{post_id}/reports", user, reason=reason)
