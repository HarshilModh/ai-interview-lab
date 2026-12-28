package dev.practice.loans;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class FundingTest extends ApiTest {
    private long loan;

    @BeforeEach
    void requestLoan() {
        loan = requestLoan(ANA);
    }

    private Answer fund(long user) {
        return post("/loans/" + loan + "/fund", user, null);
    }

    @Test
    void aLenderFundsARequestedLoan() {
        assertThat(fund(LOU).has(200).body().path("status").asString()).isEqualTo("funded");
    }

    @Test
    void fundingRecordsWhenTheLoanWasFunded() {
        clock.advance(Duration.ofDays(3));
        fund(LOU);
        assertThat(time(get("/loans/" + loan, ANA).body().path("fundedAt"))).isEqualTo(clock.instant());
    }

    @Test
    void aBorrowerCannotFundALoan() {
        fund(BO).has(403);
    }

    @Test
    void aLoanCannotBeFundedTwice() {
        fund(LOU);
        fund(LOU).has(409);
    }

    @Test
    void fundingALoanThatDoesNotExistReturns404() {
        post("/loans/999999/fund", LOU, null).has(404);
    }
}
