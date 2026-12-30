from django.db import transaction
from django.db.models import QuerySet

from loans import clock
from loans.errors import BadRequest, Conflict, Forbidden
from loans.models import Loan, LoanStatus, Payment, User
from loans.numbers import whole_number
from loans.repositories import loans, payments
from loans.services import loan_service


def list_payments(user: User, loan_id: int) -> QuerySet[Payment]:
    loan_service.require_visible(user, loan_id)
    return payments.for_loan(loan_id)


@transaction.atomic
def pay(user: User, loan_id: int, amount_cents: object) -> Loan:
    """Records a payment by the borrower and returns the loan with its new balance."""
    loan = loan_service.require_loan(loan_id)
    if loan.borrower_id != user.id:
        raise Forbidden("Only the borrower can pay this loan")

    amount = whole_number(amount_cents)
    if amount is None or amount < 1:
        raise BadRequest("amountCents must be a positive whole number of cents")
    if loan.status != LoanStatus.FUNDED:
        raise Conflict(f"A {loan.status} loan cannot be paid")
    if amount > loan.balance_cents:
        raise BadRequest(f"The payment is more than the {loan.balance_cents} cents still owed")

    paid_at = clock.now()
    balance = loan.balance_cents - amount
    payments.add(loan_id, amount, paid_at)
    loans.set_balance(loan_id, balance, paid_at if balance == 0 else None)
    return loan_service.require_loan(loan_id)
