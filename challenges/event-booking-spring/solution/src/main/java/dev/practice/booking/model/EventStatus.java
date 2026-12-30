package dev.practice.booking.model;

import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Locale;

public enum EventStatus {
    SCHEDULED, CANCELLED;

    /** The value as the API writes it, such as "scheduled". */
    @JsonValue
    public String text() {
        return name().toLowerCase(Locale.ROOT);
    }
}
