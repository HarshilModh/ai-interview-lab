package dev.practice.loans.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "payments")
public class Payment {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "loan_id")
    private Long loanId;

    @Column(name = "amount_cents")
    private long amountCents;

    @Column(name = "paid_at")
    private Instant paidAt;

    protected Payment() {}

    public Payment(Long loanId, long amountCents, Instant paidAt) {
        this.loanId = loanId;
        this.amountCents = amountCents;
        this.paidAt = paidAt;
    }

    public Long getId() {
        return id;
    }

    public Long getLoanId() {
        return loanId;
    }

    public long getAmountCents() {
        return amountCents;
    }

    public Instant getPaidAt() {
        return paidAt;
    }
}
