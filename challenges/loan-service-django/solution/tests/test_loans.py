from tests.helpers import ANA, BO, LOU, TEN_THOUSAND, time_of


def ids(res) -> list[int]:
    return [loan["id"] for loan in res.json()["items"]]


def request(api, **changes):
    return api.post("/loans", ANA, **{**TEN_THOUSAND, **changes})


def test_a_request_without_a_user_is_rejected_with_401(api):
    assert api.client.get("/loans").status_code == 401


def test_requesting_a_loan_responds_with_201_and_the_loan(api):
    res = request(api)
    assert res.status_code == 201
    loan = res.json()
    assert (loan["borrowerId"], loan["amountCents"], loan["termMonths"]) == (ANA, 1_000_000, 12)
    assert (loan["status"], loan["fundedAt"]) == ("requested", None)
    assert loan["totalOwedCents"] > 1_000_000
    assert loan["balanceCents"] == loan["totalOwedCents"]


def test_a_loan_for_0_is_rejected_with_400(api):
    assert request(api, amountCents=0).status_code == 400


def test_an_amount_that_is_not_a_whole_number_of_cents_is_rejected_with_400(api):
    assert request(api, amountCents=100.5).status_code == 400


def test_a_60_month_loan_can_be_requested(api):
    assert request(api, termMonths=60).status_code == 201


def test_a_term_longer_than_60_months_is_rejected_with_400(api):
    assert request(api, termMonths=61).status_code == 400


def test_a_lender_cannot_request_a_loan(api):
    assert api.post("/loans", LOU, **TEN_THOUSAND).status_code == 403


def test_a_loan_shows_its_yearly_rate_as_a_percentage(api):
    assert request(api, annualRateBps=750).json()["annualRatePercent"] == 7.5


def test_records_when_the_loan_was_requested(api):
    assert time_of(request(api).json()["requestedAt"]) == api.clock.now()


def test_my_loans_are_listed_newest_first(api):
    first, second, third = (api.request_loan(ANA) for _ in range(3))
    assert ids(api.get("/loans", ANA)) == [third, second, first]


def test_a_borrower_only_sees_their_own_loans(api):
    mine = api.request_loan(ANA)
    api.request_loan(BO)
    assert ids(api.get("/loans", ANA)) == [mine]


def test_a_lender_sees_every_borrowers_loans(api):
    loans = [api.request_loan(ANA), api.request_loan(BO)]
    assert sorted(ids(api.get("/loans", LOU))) == loans


def test_filters_my_loans_by_status(api):
    waiting = api.request_loan(ANA)
    api.funded_loan(ANA)
    assert ids(api.get("/loans?status=requested", ANA)) == [waiting]


def test_filtering_by_several_statuses_shows_only_my_loans(api):
    mine = [api.request_loan(ANA), api.funded_loan(ANA)]
    api.funded_loan(BO)
    assert sorted(ids(api.get("/loans?status=requested,funded", ANA))) == mine


def test_an_unknown_status_filter_is_rejected_with_400(api):
    assert api.get("/loans?status=late", ANA).status_code == 400


def test_another_borrower_cannot_view_my_loan(api):
    loan = api.request_loan(ANA)
    assert api.get(f"/loans/{loan}", BO).status_code == 403


def test_a_loan_that_does_not_exist_returns_404(api):
    assert api.get("/loans/999", ANA).status_code == 404


def test_a_non_numeric_loan_id_is_rejected_with_400(api):
    assert api.get("/loans/abc", ANA).status_code == 400
