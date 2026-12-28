package dev.practice.loans;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class LoansTest extends ApiTest {
    private Answer request(Map<String, Object> changes) {
        return post("/loans", ANA, tenThousandWith(changes));
    }

    private List<Long> listed(String query, long user) {
        return ids(get("/loans" + query, user).has(200).body().path("items"));
    }

    @Test
    void aRequestWithoutAUserIsRejectedWith401() {
        get("/loans", null).has(401);
    }

    @Test
    void requestingALoanRespondsWith201AndTheLoan() {
        var loan = request(Map.of()).has(201).body();
        assertThat(loan.path("borrowerId").asLong()).isEqualTo(ANA);
        assertThat(loan.path("amountCents").asLong()).isEqualTo(1_000_000);
        assertThat(loan.path("termMonths").asInt()).isEqualTo(12);
        assertThat(loan.path("status").asString()).isEqualTo("requested");
        assertThat(loan.path("fundedAt").isNull()).isTrue();
        assertThat(loan.path("totalOwedCents").asLong()).isGreaterThan(1_000_000);
        assertThat(loan.path("balanceCents").asLong()).isEqualTo(loan.path("totalOwedCents").asLong());
    }

    @Test
    void aLoanFor0IsRejectedWith400() {
        request(Map.of("amountCents", 0)).has(400);
    }

    @Test
    void anAmountThatIsNotAWholeNumberOfCentsIsRejectedWith400() {
        request(Map.of("amountCents", 100.5)).has(400);
    }

    @Test
    void a60MonthLoanCanBeRequested() {
        request(Map.of("termMonths", 60)).has(201);
    }

    @Test
    void aTermLongerThan60MonthsIsRejectedWith400() {
        request(Map.of("termMonths", 61)).has(400);
    }

    @Test
    void aLenderCannotRequestALoan() {
        post("/loans", LOU, TEN_THOUSAND).has(403);
    }

    @Test
    void aLoanShowsItsYearlyRateAsAPercentage() {
        var loan = request(Map.of("annualRateBps", 750)).body();
        assertThat(loan.path("annualRatePercent").asDouble(0)).isEqualTo(7.5);
    }

    @Test
    void recordsWhenTheLoanWasRequested() {
        assertThat(time(request(Map.of()).body().path("requestedAt"))).isEqualTo(clock.instant());
    }

    @Test
    void myLoansAreListedNewestFirst() {
        long first = requestLoan(ANA);
        long second = requestLoan(ANA);
        long third = requestLoan(ANA);
        assertThat(listed("", ANA)).containsExactly(third, second, first);
    }

    @Test
    void aBorrowerOnlySeesTheirOwnLoans() {
        long mine = requestLoan(ANA);
        requestLoan(BO);
        assertThat(listed("", ANA)).containsExactly(mine);
    }

    @Test
    void aLenderSeesEveryBorrowersLoans() {
        long a = requestLoan(ANA);
        long b = requestLoan(BO);
        assertThat(listed("", LOU)).containsExactlyInAnyOrder(a, b);
    }

    @Test
    void filtersMyLoansByStatus() {
        long waiting = requestLoan(ANA);
        fundedLoan(ANA);
        assertThat(listed("?status=requested", ANA)).containsExactly(waiting);
    }

    @Test
    void filteringBySeveralStatusesShowsOnlyMyLoans() {
        long requested = requestLoan(ANA);
        long funded = fundedLoan(ANA);
        fundedLoan(BO);
        assertThat(listed("?status=requested,funded", ANA)).containsExactlyInAnyOrder(requested, funded);
    }

    @Test
    void anUnknownStatusFilterIsRejectedWith400() {
        get("/loans?status=late", ANA).has(400);
    }

    @Test
    void anotherBorrowerCannotViewMyLoan() {
        get("/loans/" + requestLoan(ANA), BO).has(403);
    }

    @Test
    void aLoanThatDoesNotExistReturns404() {
        get("/loans/999999", ANA).has(404);
    }

    @Test
    void aNonNumericLoanIdIsRejectedWith400() {
        get("/loans/abc", ANA).has(400);
    }
}
