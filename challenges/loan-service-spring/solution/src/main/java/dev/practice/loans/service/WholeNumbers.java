package dev.practice.loans.service;

import dev.practice.loans.error.BadRequestException;
import tools.jackson.databind.JsonNode;

/** Reads the whole numbers in requests. */
final class WholeNumbers {
    private WholeNumbers() {}

    /** The value if it is a whole number from min to max; anything else is refused with the message. */
    static long require(JsonNode value, long min, long max, String message) {
        if (!value.isNumber() || value.doubleValue() != Math.rint(value.doubleValue())) {
            throw new BadRequestException(message);
        }
        double number = value.doubleValue();
        if (number < min || number > max) {
            throw new BadRequestException(message);
        }
        return (long) number;
    }
}
