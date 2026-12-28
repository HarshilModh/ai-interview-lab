from datetime import datetime

from django.db.models import QuerySet

from loans.models import Payment


def for_loan(loan_id: int) -> QuerySet[Payment]:
    """A loan's payments, in the order they were made."""
    return Payment.objects.filter(loan_id=loan_id).order_by("id")


def add(loan_id: int, amount_cents: int, paid_at: datetime) -> Payment:
    return Payment.objects.create(loan_id=loan_id, amount_cents=amount_cents, paid_at=paid_at)
