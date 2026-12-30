from django.db import models

from loans.models.user import User


class LoanStatus(models.TextChoices):
    REQUESTED = "requested"
    FUNDED = "funded"
    REPAID = "repaid"


class Loan(models.Model):
    borrower = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    amount_cents = models.BigIntegerField()
    term_months = models.IntegerField()
    annual_rate_bps = models.IntegerField()
    status = models.CharField(max_length=10, choices=LoanStatus.choices, default=LoanStatus.REQUESTED)
    # Principal plus all interest, as the schedule adds up.
    total_owed_cents = models.BigIntegerField()
    # What is still owed.
    balance_cents = models.BigIntegerField()
    requested_at = models.DateTimeField()
    funded_at = models.DateTimeField(null=True)
    repaid_at = models.DateTimeField(null=True)


class Payment(models.Model):
    loan = models.ForeignKey(Loan, on_delete=models.CASCADE, related_name="payments")
    amount_cents = models.BigIntegerField()
    paid_at = models.DateTimeField()
