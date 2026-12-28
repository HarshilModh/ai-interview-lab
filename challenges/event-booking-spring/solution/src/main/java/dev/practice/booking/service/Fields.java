package dev.practice.booking.service;

import dev.practice.booking.error.ValidationException;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.temporal.ChronoField;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/**
 * Reads the fields of a request body or query. It collects what is wrong with
 * each field, so that one answer can list everything: read the fields first,
 * then call check, and use the values only after that.
 */
public final class Fields {
    /** ISO 8601, such as 2030-05-01T18:00:00Z. Without an offset the time is in UTC. */
    private static final DateTimeFormatter TIME = new DateTimeFormatterBuilder()
        .append(DateTimeFormatter.ISO_LOCAL_DATE_TIME)
        .optionalStart().appendOffsetId().optionalEnd()
        .parseDefaulting(ChronoField.OFFSET_SECONDS, 0)
        .toFormatter(Locale.ROOT);

    private final JsonNode input;
    private final Map<String, List<String>> problems = new LinkedHashMap<>();

    public Fields(JsonNode body) {
        this.input = body;
    }

    public Fields(Map<String, String> query) {
        ObjectNode fields = JsonNodeFactory.instance.objectNode();
        query.forEach(fields::put);
        this.input = fields;
    }

    public String text(String name, int maxLength) {
        JsonNode value = input.path(name);
        if (isAbsent(name, value)) return "";
        if (!value.isString()) return refuse(name, "Not a valid string.", "");
        String text = value.stringValue().strip();
        if (text.isEmpty()) return refuse(name, "This field may not be blank.", "");
        if (text.length() > maxLength) {
            return refuse(name, "Ensure this field has no more than " + maxLength + " characters.", "");
        }
        return text;
    }

    public long wholeNumber(String name, long min, long max) {
        JsonNode value = input.path(name);
        if (isAbsent(name, value)) return 0;
        Long number = toWholeNumber(value);
        if (number == null) return refuse(name, "A valid integer is required.", 0L);
        if (number < min) return refuse(name, "Ensure this value is greater than or equal to " + min + ".", 0L);
        if (number > max) return refuse(name, "Ensure this value is less than or equal to " + max + ".", 0L);
        return number;
    }

    /** The same, with a value for a field that is missing or empty. */
    long wholeNumberOr(long fallback, String name, long min, long max) {
        return input.path(name).asString("").isEmpty() ? fallback : wholeNumber(name, min, max);
    }

    public Instant futureTime(String name, Instant now) {
        JsonNode value = input.path(name);
        if (isAbsent(name, value)) return now;
        Instant time;
        try {
            time = TIME.parse(value.isString() ? value.stringValue() : "", OffsetDateTime::from).toInstant();
        } catch (DateTimeException e) {
            String format = "YYYY-MM-DDThh:mm[:ss[.uuuuuu]][+HH:MM|-HH:MM|Z]";
            return refuse(
                name, "Datetime has wrong format. Use one of these formats instead: " + format + ".", now);
        }
        return time.isAfter(now) ? time : refuse(name, "must be in the future", now);
    }

    /** True or false, and false when the field is missing. */
    public boolean flag(String name) {
        return switch (input.path(name).asString("false").toLowerCase(Locale.ROOT)) {
            case "true", "1" -> true;
            case "false", "0" -> false;
            default -> refuse(name, "Must be a valid boolean.", false);
        };
    }

    /** Refuses the request if anything was wrong with the fields read so far. */
    public void check() {
        if (!problems.isEmpty()) throw new ValidationException(problems);
    }

    private boolean isAbsent(String name, JsonNode value) {
        if (value.isMissingNode()) refuse(name, "This field is required.", null);
        if (value.isNull()) refuse(name, "This field may not be null.", null);
        return value.isMissingNode() || value.isNull();
    }

    private static Long toWholeNumber(JsonNode value) {
        if (value.isNumber()) {
            double number = value.doubleValue();
            return number == Math.rint(number) ? Long.valueOf((long) number) : null;
        }
        try {
            return value.isString() ? Long.valueOf(value.stringValue().strip()) : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private <T> T refuse(String name, String message, T value) {
        problems.put(name, List.of(message));
        return value;
    }
}
