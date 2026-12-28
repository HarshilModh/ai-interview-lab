import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Installment:
    number: int
    principal_cents: int
    interest_cents: int

    @property
    def amount_cents(self) -> int:
        return self.principal_cents + self.interest_cents


def round_cents(amount: float) -> int:
    """The nearest whole cent; half a cent rounds up."""
    whole = math.floor(amount)
    return whole + 1 if amount - whole >= 0.5 else whole


def build_schedule(amount_cents: int, annual_rate_bps: int, term_months: int) -> list[Installment]:
    """
    The monthly repayment schedule for a fixed-rate loan (see the README).

    Each installment is the same amount, rounded to the cent; interest for a
    month is the remaining principal times the monthly rate, rounded to the cent.
    """
    monthly_rate = annual_rate_bps / 10000 / 12
    if monthly_rate == 0:
        payment = round_cents(amount_cents / term_months)
    else:
        payment = round_cents(amount_cents * monthly_rate / (1 - (1 + monthly_rate) ** -term_months))

    installments = []
    remaining = amount_cents
    for number in range(1, term_months + 1):
        interest = round_cents(remaining * monthly_rate)
        principal = remaining if number == term_months else payment - interest
        remaining -= principal
        installments.append(Installment(number, principal, interest))
    return installments


def total_owed(schedule: list[Installment]) -> int:
    return sum(installment.amount_cents for installment in schedule)
