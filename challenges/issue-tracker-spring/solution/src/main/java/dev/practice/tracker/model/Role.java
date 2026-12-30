package dev.practice.tracker.model;

import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Locale;

/** What a user is in a project. */
public enum Role {
    OWNER, MEMBER;

    /** The value as the API writes it, such as "member". */
    @JsonValue
    public String text() {
        return name().toLowerCase(Locale.ROOT);
    }
}
