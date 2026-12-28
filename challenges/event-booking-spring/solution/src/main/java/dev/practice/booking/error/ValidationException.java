package dev.practice.booking.error;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** Invalid input, with what is wrong with each field. */
public class ValidationException extends ApiException {
    private final Map<String, List<String>> fields;

    public ValidationException(Map<String, List<String>> fields) {
        super(HttpStatus.BAD_REQUEST, "the request is not valid");
        this.fields = fields;
    }

    public Map<String, List<String>> getFields() {
        return fields;
    }
}
