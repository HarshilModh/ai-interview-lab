package dev.practice.loans.service;

import dev.practice.loans.error.BadRequestException;
import dev.practice.loans.error.ConflictException;
import dev.practice.loans.error.ForbiddenException;
import dev.practice.loans.model.Loan;
import dev.practice.loans.model.LoanStatus;
import dev.practice.loans.model.Payment;
import dev.practice.loans.model.User;
import dev.practice.loans.repository.PaymentRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class PaymentService {
    private static final long NO_LIMIT = Long.MAX_VALUE;

    private final PaymentRepository payments;
    private final LoanService loans;
    private final Clock clock;

    PaymentService(PaymentRepository payments, LoanService loans, Clock clock) {
        this.payments = payments;
        this.loans = loans;
        this.clock = clock;
    }

    public List<Payment> listPayments(User user, long loanId) {
        loans.requireVisible(user, loanId);
        return payments.findByLoanIdOrderById(loanId);
    }

    /** Records a payment by the borrower and returns the loan with its new balance. */
    @Transactional
    public LoanView pay(User user, long loanId, JsonNode amount) {
        Loan loan = loans.requireLoan(loanId);
        if (!loan.getBorrowerId().equals(user.getId())) {
            throw new ForbiddenException("Only the borrower can pay this loan");
        }

        long amountCents = WholeNumbers.require(amount, 1, NO_LIMIT,
            "amountCents must be a positive whole number of cents");
        if (loan.getStatus() != LoanStatus.FUNDED) {
            throw new ConflictException("A " + loan.getStatus().text() + " loan cannot be paid");
        }
        if (amountCents > loan.getBalanceCents()) {
            throw new BadRequestException(
                "The payment is more than the " + loan.getBalanceCents() + " cents still owed");
        }

        Instant paidAt = clock.instant();
        payments.save(new Payment(loanId, amountCents, paidAt));
        loan.pay(amountCents, paidAt);
        return LoanView.of(loan);
    }
}
