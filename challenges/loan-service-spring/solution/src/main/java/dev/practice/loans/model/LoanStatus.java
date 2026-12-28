package dev.practice.loans.model;

import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

/** A loan is requested, then funded by a lender, then repaid. */
public enum LoanStatus {
    REQUESTED, FUNDED, REPAID;

    /** The value as the API writes it, such as "requested". */
    @JsonValue
    public String text() {
        return name().toLowerCase(Locale.ROOT);
    }

    /** The value a request names, if there is one. */
    public static Optional<LoanStatus> parse(String text) {
        return Arrays.stream(values()).filter(value -> value.text().equals(text)).findFirst();
    }
}
