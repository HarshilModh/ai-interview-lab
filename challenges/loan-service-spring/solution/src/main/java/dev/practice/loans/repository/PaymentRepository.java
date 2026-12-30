package dev.practice.loans.repository;

import dev.practice.loans.model.Payment;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PaymentRepository extends JpaRepository<Payment, Long> {
    /** A loan's payments, in the order they were made. */
    List<Payment> findByLoanIdOrderById(long loanId);
}
