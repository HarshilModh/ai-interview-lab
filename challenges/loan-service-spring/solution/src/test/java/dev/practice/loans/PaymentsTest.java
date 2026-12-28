package dev.practice.loans;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class PaymentsTest extends ApiTest {
    private JsonNode loan(long id) {
        return get("/loans/" + id, ANA).has(200).body();
    }

    private long balance(long id) {
        return loan(id).path("balanceCents").asLong();
    }

    private Answer pay(long id, long amountCents, long user) {
        return post("/loans/" + id + "/payments", user, Map.of("amountCents", amountCents));
    }

    @Test
    void aPaymentReturnsTheLoanWithItsNewBalance() {
        long id = fundedLoan(ANA);
        long before = balance(id);
        var paid = pay(id, 50_000, ANA).has(200).body();
        assertThat(paid.path("balanceCents").asLong()).isEqualTo(before - 50_000);
    }

    @Test
    void payingEveryInstallmentRepaysTheLoan() {
        long id = fundedLoan(ANA);
        for (JsonNode installment : get("/loans/" + id + "/schedule", ANA).body().path("installments")) {
            clock.advance(Duration.ofDays(30));
            pay(id, installment.path("amountCents").asLong(), ANA).has(200);
        }
        var after = loan(id);
        assertThat(after.path("status").asString()).isEqualTo("repaid");
        assertThat(after.path("balanceCents").asLong()).isZero();
        assertThat(time(after.path("repaidAt"))).isEqualTo(clock.instant());
    }

    @Test
    void payingMoreThanIsOwedIsRejectedWith400() {
        long id = fundedLoan(ANA);
        pay(id, balance(id) + 1, ANA).has(400);
    }

    @Test
    void aNegativePaymentIsRejectedWith400() {
        long id = fundedLoan(ANA);
        long before = balance(id);
        pay(id, -5_000, ANA).has(400);
        assertThat(balance(id)).isEqualTo(before);
    }

    @Test
    void payingALoanThatIsNotFundedYetIsRefusedWith409() {
        pay(requestLoan(ANA), 10_000, ANA).has(409);
    }

    @Test
    void aRepaidLoanAcceptsNoMorePayments() {
        long id = fundedLoan(ANA, Map.of("amountCents", 60_000, "termMonths", 1, "annualRateBps", 0));
        pay(id, 60_000, ANA).has(200);
        pay(id, 1, ANA).has(409);
    }

    @Test
    void onlyTheBorrowerCanPayTheirLoan() {
        pay(fundedLoan(ANA), 10_000, BO).has(403);
    }

    @Test
    void paymentsAreListedInTheOrderTheyWereMade() {
        long id = fundedLoan(ANA);
        pay(id, 30_000, ANA);
        pay(id, 20_000, ANA);
        var payments = get("/loans/" + id + "/payments", ANA).has(200).body().path("items");
        assertThat(each(payments, "amountCents")).extracting(JsonNode::asLong).containsExactly(30_000L, 20_000L);
    }
}
