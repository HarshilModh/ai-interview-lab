package dev.practice.loans;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class ScheduleTest extends ApiTest {
    private JsonNode schedule(Map<String, Object> changes) {
        return get("/loans/" + requestLoan(ANA, changes) + "/schedule", ANA).has(200).body().path("installments");
    }

    private static List<Long> cents(JsonNode installments, String field) {
        return each(installments, field).stream().map(JsonNode::asLong).toList();
    }

    @Test
    void a12MonthLoanHas12MonthlyInstallmentsNumberedFrom1() {
        var installments = schedule(Map.of("termMonths", 12));
        assertThat(each(installments, "number")).extracting(JsonNode::asInt)
            .containsExactly(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12);
    }

    @Test
    void theScheduleRepaysExactlyTheAmountBorrowed() {
        var installments = schedule(Map.of("amountCents", 1_234_567, "termMonths", 7, "annualRateBps", 1_299));
        assertThat(sum(installments, "principalCents")).isEqualTo(1_234_567);
    }

    @Test
    void everyInstallmentButTheLastIsTheSameAmount() {
        var amounts = cents(schedule(Map.of()), "amountCents");
        assertThat(amounts).hasSize(12);
        assertThat(amounts.subList(0, 11)).containsOnly(amounts.getFirst());
    }

    @Test
    void eachInstallmentIsItsPrincipalPlusItsInterest() {
        for (JsonNode installment : schedule(Map.of())) {
            long parts = installment.path("principalCents").asLong() + installment.path("interestCents").asLong();
            assertThat(installment.path("amountCents").asLong()).isEqualTo(parts);
        }
    }

    @Test
    void a0LoanIsSplitIntoEqualInstallmentsWithNoInterest() {
        var installments = schedule(Map.of("amountCents", 120_000, "termMonths", 12, "annualRateBps", 0));
        assertThat(cents(installments, "amountCents")).hasSize(12).containsOnly(10_000L);
        assertThat(cents(installments, "interestCents")).containsOnly(0L);
    }

    @Test
    void interestFallsEachMonthAsTheBalanceGoesDown() {
        var interest = cents(schedule(Map.of()), "interestCents");
        assertThat(interest).doesNotHaveDuplicates().isSortedAccordingTo(Comparator.reverseOrder());
    }

    @Test
    void theTotalOwedIsTheSumOfTheInstallments() {
        long id = requestLoan(ANA);
        var installments = get("/loans/" + id + "/schedule", ANA).body().path("installments");
        var loan = get("/loans/" + id, ANA).body();
        assertThat(loan.path("totalOwedCents").asLong()).isEqualTo(sum(installments, "amountCents"));
    }
}
