import pytest

from tests.helpers import ANA, BO, LOU, time_of


@pytest.fixture
def loan(api) -> int:
    return api.request_loan(ANA)


def test_a_lender_funds_a_requested_loan(api, loan):
    res = api.post(f"/loans/{loan}/fund", LOU)
    assert res.status_code == 200
    assert res.json()["status"] == "funded"


def test_funding_records_when_the_loan_was_funded(api, loan):
    api.clock.advance(days=3)
    api.post(f"/loans/{loan}/fund", LOU)
    assert time_of(api.get(f"/loans/{loan}", ANA).json()["fundedAt"]) == api.clock.now()


def test_a_borrower_cannot_fund_a_loan(api, loan):
    assert api.post(f"/loans/{loan}/fund", BO).status_code == 403


def test_a_loan_cannot_be_funded_twice(api, loan):
    api.post(f"/loans/{loan}/fund", LOU)
    assert api.post(f"/loans/{loan}/fund", LOU).status_code == 409


def test_funding_a_loan_that_does_not_exist_returns_404(api):
    assert api.post("/loans/999/fund", LOU).status_code == 404
