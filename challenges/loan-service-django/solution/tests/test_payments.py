from tests.helpers import ANA, BO, time_of


def loan(api, loan_id: int) -> dict:
    return api.get(f"/loans/{loan_id}", ANA).json()


def pay(api, loan_id: int, amount_cents: int, user: int = ANA):
    return api.post(f"/loans/{loan_id}/payments", user, amountCents=amount_cents)


def test_a_payment_returns_the_loan_with_its_new_balance(api):
    loan_id = api.funded_loan(ANA)
    before = loan(api, loan_id)["balanceCents"]
    res = pay(api, loan_id, 50_000)
    assert res.status_code == 200
    assert res.json()["balanceCents"] == before - 50_000


def test_paying_every_installment_repays_the_loan(api):
    loan_id = api.funded_loan(ANA)
    for installment in api.get(f"/loans/{loan_id}/schedule", ANA).json()["installments"]:
        api.clock.advance(days=30)
        assert pay(api, loan_id, installment["amountCents"]).status_code == 200
    after = loan(api, loan_id)
    assert (after["status"], after["balanceCents"]) == ("repaid", 0)
    assert time_of(after["repaidAt"]) == api.clock.now()


def test_paying_more_than_is_owed_is_rejected_with_400(api):
    loan_id = api.funded_loan(ANA)
    assert pay(api, loan_id, loan(api, loan_id)["balanceCents"] + 1).status_code == 400


def test_a_negative_payment_is_rejected_with_400(api):
    loan_id = api.funded_loan(ANA)
    before = loan(api, loan_id)["balanceCents"]
    assert pay(api, loan_id, -5_000).status_code == 400
    assert loan(api, loan_id)["balanceCents"] == before


def test_paying_a_loan_that_is_not_funded_yet_is_refused_with_409(api):
    assert pay(api, api.request_loan(ANA), 10_000).status_code == 409


def test_a_repaid_loan_accepts_no_more_payments(api):
    loan_id = api.funded_loan(ANA, amountCents=60_000, termMonths=1, annualRateBps=0)
    assert pay(api, loan_id, 60_000).status_code == 200
    assert pay(api, loan_id, 1).status_code == 409


def test_only_the_borrower_can_pay_their_loan(api):
    assert pay(api, api.funded_loan(ANA), 10_000, user=BO).status_code == 403


def test_payments_are_listed_in_the_order_they_were_made(api):
    loan_id = api.funded_loan(ANA)
    pay(api, loan_id, 30_000)
    pay(api, loan_id, 20_000)
    items = api.get(f"/loans/{loan_id}/payments", ANA).json()["items"]
    assert [payment["amountCents"] for payment in items] == [30_000, 20_000]
