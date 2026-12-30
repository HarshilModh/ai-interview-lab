from datetime import datetime, timedelta, timezone

from rest_framework.test import APIClient

# Seeded users (see the README).
ANA = 1  # borrower
BO = 2  # borrower
LOU = 3  # lender

START = datetime(2026, 3, 2, 9, 0, tzinfo=timezone.utc)
TEN_THOUSAND = {"amountCents": 1_000_000, "termMonths": 12, "annualRateBps": 750}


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

    def post(self, path: str, user: int, **body):
        return self.client.post(path, body, format="json", headers={"X-User-Id": str(user)})

    def request_loan(self, user: int, **fields) -> int:
        res = self.post("/loans", user, **{**TEN_THOUSAND, **fields})
        assert res.status_code == 201, f"could not request a loan: {res.status_code} {res.content!r}"
        return res.json()["id"]

    def funded_loan(self, user: int, **fields) -> int:
        loan_id = self.request_loan(user, **fields)
        res = self.post(f"/loans/{loan_id}/fund", LOU)
        assert res.status_code == 200, f"could not fund the loan: {res.status_code} {res.content!r}"
        return loan_id


def time_of(value: str) -> datetime:
    """A time in a response."""
    return datetime.fromisoformat(value)
