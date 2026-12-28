package dev.practice.loans.repository;

import dev.practice.loans.model.Loan;
import dev.practice.loans.model.LoanStatus;
import java.util.List;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

public interface LoanRepository extends JpaRepository<Loan, Long>, JpaSpecificationExecutor<Loan> {
    /** A borrower's loans, newest first, optionally only those in the given statuses. */
    default List<Loan> findByBorrower(long borrowerId, List<LoanStatus> statuses) {
        Specification<Loan> wanted = ofBorrower(borrowerId);
        if (!statuses.isEmpty()) {
            wanted = wanted.and(inAnyOf(statuses));
        }
        return findAll(wanted, Sort.by("id").descending());
    }

    /** Every loan, newest first, optionally only those in the given statuses. */
    default List<Loan> findEveryones(List<LoanStatus> statuses) {
        Sort newestFirst = Sort.by("id").descending();
        return statuses.isEmpty() ? findAll(newestFirst) : findAll(inAnyOf(statuses), newestFirst);
    }

    private static Specification<Loan> ofBorrower(long borrowerId) {
        return (loan, query, criteria) -> criteria.equal(loan.get("borrowerId"), borrowerId);
    }

    private static Specification<Loan> inAnyOf(List<LoanStatus> statuses) {
        return (loan, query, criteria) -> loan.get("status").in(statuses);
    }
}
