package dev.practice.loans.service;

import java.util.ArrayList;
import java.util.List;

/** The monthly repayment schedule for a fixed-rate loan (see the README). */
final class RepaymentSchedule {
    private RepaymentSchedule() {}

    /**
     * Each installment is the same amount, rounded to the cent; interest for a
     * month is the remaining principal times the monthly rate, rounded to the cent.
     */
    static List<Installment> build(long amountCents, int annualRateBps, int termMonths) {
        double monthlyRate = annualRateBps / 10000.0 / 12;
        long payment = monthlyRate == 0
            ? Math.round((double) amountCents / termMonths)
            : Math.round(amountCents * monthlyRate / (1 - Math.pow(1 + monthlyRate, -termMonths)));

        List<Installment> installments = new ArrayList<>();
        long remaining = amountCents;
        for (int number = 1; number <= termMonths; number++) {
            long interest = Math.round(remaining * monthlyRate);
            long principal = number == termMonths ? remaining : payment - interest;
            remaining -= principal;
            installments.add(new Installment(number, principal + interest, principal, interest));
        }
        return installments;
    }

    static long totalOwed(List<Installment> schedule) {
        return schedule.stream().mapToLong(Installment::amountCents).sum();
    }
}
