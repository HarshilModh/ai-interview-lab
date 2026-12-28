package dev.practice.loans.service;

import dev.practice.loans.error.BadRequestException;
import dev.practice.loans.error.ConflictException;
import dev.practice.loans.error.ForbiddenException;
import dev.practice.loans.error.NotFoundException;
import dev.practice.loans.model.Loan;
import dev.practice.loans.model.LoanStatus;
import dev.practice.loans.model.Role;
import dev.practice.loans.model.User;
import dev.practice.loans.repository.LoanRepository;
import java.time.Clock;
import java.util.Arrays;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class LoanService {
    private static final long MAX_AMOUNT_CENTS = 5_000_000;
    private static final long MAX_TERM_MONTHS = 60;
    private static final long MAX_RATE_BPS = 5_000;

    private final LoanRepository loans;
    private final Clock clock;

    LoanService(LoanRepository loans, Clock clock) {
        this.loans = loans;
        this.clock = clock;
    }

    @Transactional
    public LoanView requestLoan(User user, JsonNode input) {
        if (user.getRole() != Role.BORROWER) {
            throw new ForbiddenException("Only borrowers can request loans");
        }

        long amountCents = WholeNumbers.require(input.path("amountCents"), 1, MAX_AMOUNT_CENTS,
            "amountCents must be a whole number of cents from 1 to " + MAX_AMOUNT_CENTS);
        int termMonths = (int) WholeNumbers.require(input.path("termMonths"), 1, MAX_TERM_MONTHS,
            "termMonths must be a whole number of months from 1 to " + MAX_TERM_MONTHS);
        int annualRateBps = 0;
        if (input.hasNonNull("annualRateBps")) {
            annualRateBps = (int) WholeNumbers.require(input.path("annualRateBps"), 0, MAX_RATE_BPS,
                "annualRateBps must be a whole number from 0 to " + MAX_RATE_BPS);
        }

        long totalOwed = RepaymentSchedule.totalOwed(RepaymentSchedule.build(amountCents, annualRateBps, termMonths));
        return LoanView.of(loans.save(
            new Loan(user.getId(), amountCents, termMonths, annualRateBps, totalOwed, clock.instant())));
    }

    /** Borrowers see their own loans; lenders see every loan. */
    public List<LoanView> listLoans(User user, String statusFilter) {
        List<LoanStatus> statuses = parseStatuses(statusFilter);
        List<Loan> visible = user.getRole() == Role.LENDER
            ? loans.findEveryones(statuses)
            : loans.findByBorrower(user.getId(), statuses);
        return visible.stream().map(LoanView::of).toList();
    }

    public LoanView getLoan(User user, long loanId) {
        return LoanView.of(requireVisible(user, loanId));
    }

    public List<Installment> getSchedule(User user, long loanId) {
        Loan loan = requireVisible(user, loanId);
        return RepaymentSchedule.build(loan.getAmountCents(), loan.getAnnualRateBps(), loan.getTermMonths());
    }

    @Transactional
    public LoanView fund(User user, long loanId) {
        if (user.getRole() != Role.LENDER) {
            throw new ForbiddenException("Only lenders can fund loans");
        }
        Loan loan = requireLoan(loanId);
        if (loan.getStatus() != LoanStatus.REQUESTED) {
            throw new ConflictException("A " + loan.getStatus().text() + " loan cannot be funded");
        }
        loan.markFunded(clock.instant());
        return LoanView.of(loan);
    }

    Loan requireLoan(long loanId) {
        return loans.findById(loanId).orElseThrow(() -> new NotFoundException("Loan not found"));
    }

    /** The loan, if the user may see it: its borrower or any lender. */
    Loan requireVisible(User user, long loanId) {
        Loan loan = requireLoan(loanId);
        if (user.getRole() != Role.LENDER && !loan.getBorrowerId().equals(user.getId())) {
            throw new ForbiddenException("This is not your loan");
        }
        return loan;
    }

    private static List<LoanStatus> parseStatuses(String raw) {
        if (raw == null) return List.of();
        return Arrays.stream(raw.split(",", -1)).map(String::strip).map(LoanService::parseStatus).toList();
    }

    private static LoanStatus parseStatus(String text) {
        return LoanStatus.parse(text)
            .orElseThrow(() -> new BadRequestException("Unknown status \"" + text + "\""));
    }
}
