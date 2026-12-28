package dev.practice.booking.error;

import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** Every error has the form { "error": "..." }; invalid input also lists its fields. */
@RestControllerAdvice
class ErrorHandler {
    private static final Logger log = LoggerFactory.getLogger(ErrorHandler.class);

    record ErrorBody(String error) {}

    record InvalidBody(String error, Map<String, List<String>> fields) {}

    @ExceptionHandler
    ResponseEntity<InvalidBody> handle(ValidationException e) {
        return ResponseEntity.status(e.getStatus()).body(new InvalidBody(e.getMessage(), e.getFields()));
    }

    @ExceptionHandler
    ResponseEntity<ErrorBody> handle(ApiException e) {
        return answer(e.getStatus(), e.getMessage());
    }

    @ExceptionHandler
    ResponseEntity<ErrorBody> handle(HttpMessageNotReadableException e) {
        return answer(HttpStatus.BAD_REQUEST, "the request body is not valid JSON");
    }

    @ExceptionHandler({NoResourceFoundException.class, MethodArgumentTypeMismatchException.class})
    ResponseEntity<ErrorBody> handleUnknownRoute() {
        return answer(HttpStatus.NOT_FOUND, "not found");
    }

    @ExceptionHandler
    ResponseEntity<ErrorBody> handle(HttpRequestMethodNotSupportedException e) {
        return answer(HttpStatus.METHOD_NOT_ALLOWED, "Method \"" + e.getMethod() + "\" not allowed.");
    }

    @ExceptionHandler
    ResponseEntity<ErrorBody> handle(Exception e) {
        log.error("Unexpected error", e);
        return answer(HttpStatus.INTERNAL_SERVER_ERROR, "internal server error");
    }

    private static ResponseEntity<ErrorBody> answer(HttpStatus status, String message) {
        return ResponseEntity.status(status).body(new ErrorBody(message));
    }
}
