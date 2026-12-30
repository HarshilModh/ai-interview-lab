package dev.practice.tracker.model;

import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

/** Where an issue is in the workflow. */
public enum Status {
    OPEN, IN_PROGRESS, CLOSED;

    /** The value as the API writes it, such as "in_progress". */
    @JsonValue
    public String text() {
        return name().toLowerCase(Locale.ROOT);
    }

    /** The value a request names, if there is one. */
    public static Optional<Status> parse(String text) {
        return Arrays.stream(values()).filter(value -> value.text().equals(text)).findFirst();
    }
}
