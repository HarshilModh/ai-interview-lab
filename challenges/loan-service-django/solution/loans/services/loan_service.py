from django.db.models import QuerySet

from loans import clock
from loans.errors import BadRequest, Conflict, Forbidden, NotFound
from loans.models import Loan, LoanStatus, Role, User
from loans.numbers import whole_number
from loans.repositories import loans
from loans.services.schedule import Installment, build_schedule, total_owed

MAX_AMOUNT_CENTS = 5_000_000
MAX_TERM_MONTHS = 60
MAX_RATE_BPS = 5_000


def request_loan(user: User, amount_cents: object, term_months: object, annual_rate_bps: object) -> Loan:
    if user.role != Role.BORROWER:
        raise Forbidden("Only borrowers can request loans")

    amount = whole_number(amount_cents)
    if amount is None or amount < 1 or amount > MAX_AMOUNT_CENTS:
        raise BadRequest(f"amountCents must be a whole number of cents from 1 to {MAX_AMOUNT_CENTS}")

    term = whole_number(term_months)
    if term is None or term < 1 or term > MAX_TERM_MONTHS:
        raise BadRequest(f"termMonths must be a whole number of months from 1 to {MAX_TERM_MONTHS}")

    rate = whole_number(0 if annual_rate_bps is None else annual_rate_bps)
    if rate is None or rate < 0 or rate > MAX_RATE_BPS:
        raise BadRequest(f"annualRateBps must be a whole number from 0 to {MAX_RATE_BPS}")

    return loans.create(
        borrower_id=user.id,
        amount_cents=amount,
        term_months=term,
        annual_rate_bps=rate,
        total_owed_cents=total_owed(build_schedule(amount, rate, term)),
        requested_at=clock.now(),
    )


def list_loans(user: User, status_filter: str | None) -> QuerySet[Loan]:
    """Borrowers see their own loans; lenders see every loan."""
    statuses = _parse_statuses(status_filter)
    return loans.everyone(statuses) if user.role == Role.LENDER else loans.by_borrower(user.id, statuses)


def get_schedule(user: User, loan_id: int) -> list[Installment]:
    loan = require_visible(user, loan_id)
    return build_schedule(loan.amount_cents, loan.annual_rate_bps, loan.term_months)


def fund(user: User, loan_id: int) -> Loan:
    if user.role != Role.LENDER:
        raise Forbidden("Only lenders can fund loans")
    loan = require_loan(loan_id)
    if loan.status != LoanStatus.REQUESTED:
        raise Conflict(f"A {loan.status} loan cannot be funded")
    loans.mark_funded(loan_id, clock.now())
    return require_loan(loan_id)


def require_loan(loan_id: int) -> Loan:
    loan = loans.get(loan_id)
    if loan is None:
        raise NotFound("Loan not found")
    return loan


def require_visible(user: User, loan_id: int) -> Loan:
    """The loan, if the user may see it: its borrower or any lender."""
    loan = require_loan(loan_id)
    if user.role != Role.LENDER and loan.borrower_id != user.id:
        raise Forbidden("This is not your loan")
    return loan


def _parse_statuses(raw: str | None) -> list[str]:
    if raw is None:
        return []
    statuses = [status.strip() for status in raw.split(",")]
    for status in statuses:
        if status not in LoanStatus.values:
            raise BadRequest(f'Unknown status "{status}"')
    return statuses
