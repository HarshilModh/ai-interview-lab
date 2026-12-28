package dev.practice.loans.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "loans")
public class Loan {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "borrower_id")
    private Long borrowerId;

    @Column(name = "amount_cents")
    private long amountCents;

    @Column(name = "term_months")
    private int termMonths;

    @Column(name = "annual_rate_bps")
    private int annualRateBps;

    @Enumerated(EnumType.STRING)
    private LoanStatus status;

    /** Principal plus all interest, as the schedule adds up. */
    @Column(name = "total_owed_cents")
    private long totalOwedCents;

    /** What is still owed. */
    @Column(name = "balance_cents")
    private long balanceCents;

    @Column(name = "requested_at")
    private Instant requestedAt;

    @Column(name = "funded_at")
    private Instant fundedAt;

    @Column(name = "repaid_at")
    private Instant repaidAt;

    protected Loan() {}

    public Loan(
        Long borrowerId, long amountCents, int termMonths, int annualRateBps, long totalOwedCents, Instant requestedAt) {
        this.borrowerId = borrowerId;
        this.amountCents = amountCents;
        this.termMonths = termMonths;
        this.annualRateBps = annualRateBps;
        this.totalOwedCents = totalOwedCents;
        this.balanceCents = totalOwedCents;
        this.status = LoanStatus.REQUESTED;
        this.requestedAt = requestedAt;
    }

    public void markFunded(Instant at) {
        status = LoanStatus.FUNDED;
        fundedAt = at;
    }

    /** Takes a payment off the balance; the loan is repaid once nothing is owed. */
    public void pay(long cents, Instant at) {
        balanceCents -= cents;
        if (balanceCents == 0) {
            status = LoanStatus.REPAID;
            repaidAt = at;
        }
    }

    public Long getId() {
        return id;
    }

    public Long getBorrowerId() {
        return borrowerId;
    }

    public long getAmountCents() {
        return amountCents;
    }

    public int getTermMonths() {
        return termMonths;
    }

    public int getAnnualRateBps() {
        return annualRateBps;
    }

    public LoanStatus getStatus() {
        return status;
    }

    public long getTotalOwedCents() {
        return totalOwedCents;
    }

    public long getBalanceCents() {
        return balanceCents;
    }

    public Instant getRequestedAt() {
        return requestedAt;
    }

    public Instant getFundedAt() {
        return fundedAt;
    }

    public Instant getRepaidAt() {
        return repaidAt;
    }
}
