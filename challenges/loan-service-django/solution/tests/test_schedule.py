from tests.helpers import ANA


def schedule(api, **fields) -> list[dict]:
    loan_id = api.request_loan(ANA, **fields)
    return api.get(f"/loans/{loan_id}/schedule", ANA).json()["installments"]


def test_a_12_month_loan_has_12_monthly_installments_numbered_from_1(api):
    assert [i["number"] for i in schedule(api, termMonths=12)] == list(range(1, 13))


def test_the_schedule_repays_exactly_the_amount_borrowed(api):
    installments = schedule(api, amountCents=1_234_567, termMonths=7, annualRateBps=1_299)
    assert sum(i["principalCents"] for i in installments) == 1_234_567


def test_every_installment_but_the_last_is_the_same_amount(api):
    assert len({i["amountCents"] for i in schedule(api)[:-1]}) == 1


def test_each_installment_is_its_principal_plus_its_interest(api):
    assert all(i["amountCents"] == i["principalCents"] + i["interestCents"] for i in schedule(api))


def test_a_0_loan_is_split_into_equal_installments_with_no_interest(api):
    installments = schedule(api, amountCents=120_000, termMonths=12, annualRateBps=0)
    assert {(i["amountCents"], i["interestCents"]) for i in installments} == {(10_000, 0)}


def test_interest_falls_each_month_as_the_balance_goes_down(api):
    interest = [i["interestCents"] for i in schedule(api)]
    assert all(later < earlier for earlier, later in zip(interest, interest[1:]))


def test_the_total_owed_is_the_sum_of_the_installments(api):
    loan_id = api.request_loan(ANA)
    installments = api.get(f"/loans/{loan_id}/schedule", ANA).json()["installments"]
    assert api.get(f"/loans/{loan_id}", ANA).json()["totalOwedCents"] == sum(i["amountCents"] for i in installments)
