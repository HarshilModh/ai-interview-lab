package dev.practice.tracker.model;

import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

/** How urgent an issue is. */
public enum Priority {
    LOW, MEDIUM, HIGH;

    /** The value as the API writes it, such as "medium". */
    @JsonValue
    public String text() {
        return name().toLowerCase(Locale.ROOT);
    }

    /** The value a request names, if there is one. */
    public static Optional<Priority> parse(String text) {
        return Arrays.stream(values()).filter(value -> value.text().equals(text)).findFirst();
    }
}
