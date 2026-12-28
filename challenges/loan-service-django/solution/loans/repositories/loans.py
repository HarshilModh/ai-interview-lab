from datetime import datetime

from django.db.models import QuerySet

from loans.models import Loan, LoanStatus


def get(loan_id: int) -> Loan | None:
    return Loan.objects.filter(pk=loan_id).first()


def by_borrower(borrower_id: int, statuses: list[str]) -> QuerySet[Loan]:
    """A borrower's loans, newest first, optionally only those in the given statuses."""
    loans = Loan.objects.filter(borrower_id=borrower_id)
    if statuses:
        loans = loans.filter(status__in=statuses)
    return loans.order_by("-id")


def everyone(statuses: list[str]) -> QuerySet[Loan]:
    """Every loan, newest first, optionally only those in the given statuses."""
    loans = Loan.objects.all()
    if statuses:
        loans = loans.filter(status__in=statuses)
    return loans.order_by("-id")


def create(
    borrower_id: int,
    amount_cents: int,
    term_months: int,
    annual_rate_bps: int,
    total_owed_cents: int,
    requested_at: datetime,
) -> Loan:
    return Loan.objects.create(
        borrower_id=borrower_id,
        amount_cents=amount_cents,
        term_months=term_months,
        annual_rate_bps=annual_rate_bps,
        total_owed_cents=total_owed_cents,
        balance_cents=total_owed_cents,
        requested_at=requested_at,
    )


def mark_funded(loan_id: int, funded_at: datetime) -> None:
    Loan.objects.filter(pk=loan_id).update(status=LoanStatus.FUNDED, funded_at=funded_at)


def set_balance(loan_id: int, balance_cents: int, repaid_at: datetime | None) -> None:
    status = LoanStatus.REPAID if repaid_at else LoanStatus.FUNDED
    Loan.objects.filter(pk=loan_id).update(balance_cents=balance_cents, status=status, repaid_at=repaid_at)
