package dev.practice.loans.service;

import dev.practice.loans.model.Loan;
import dev.practice.loans.model.LoanStatus;
import java.time.Instant;

/** A loan as the API shows it. */
public record LoanView(
    Long id,
    Long borrowerId,
    long amountCents,
    int termMonths,
    int annualRateBps,
    double annualRatePercent,
    LoanStatus status,
    long totalOwedCents,
    long balanceCents,
    Instant requestedAt,
    Instant fundedAt,
    Instant repaidAt) {

    static LoanView of(Loan loan) {
        return new LoanView(
            loan.getId(),
            loan.getBorrowerId(),
            loan.getAmountCents(),
            loan.getTermMonths(),
            loan.getAnnualRateBps(),
            percent(loan.getAnnualRateBps()),
            loan.getStatus(),
            loan.getTotalOwedCents(),
            loan.getBalanceCents(),
            loan.getRequestedAt(),
            loan.getFundedAt(),
            loan.getRepaidAt());
    }

    /** Basis points as a percentage, e.g. 7.5 for 750. */
    private static double percent(int basisPoints) {
        return basisPoints / 100.0;
    }
}
