package dev.practice.watchlist.error;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** Turns every error into a response of the form { "error": "..." }. */
@RestControllerAdvice
class ErrorHandler {
    private static final Logger log = LoggerFactory.getLogger(ErrorHandler.class);

    record ErrorBody(String error) {}

    @ExceptionHandler
    ResponseEntity<ErrorBody> handle(ApiException e) {
        return answer(e.getStatus(), e.getMessage());
    }

    @ExceptionHandler
    ResponseEntity<ErrorBody> handle(HttpMessageNotReadableException e) {
        return answer(HttpStatus.BAD_REQUEST, "Request body is not valid JSON");
    }

    @ExceptionHandler({NoResourceFoundException.class, HttpRequestMethodNotSupportedException.class})
    ResponseEntity<ErrorBody> handleUnknownRoute() {
        return answer(HttpStatus.NOT_FOUND, "Not found");
    }

    @ExceptionHandler
    ResponseEntity<ErrorBody> handle(Exception e) {
        log.error("Unexpected error", e);
        return answer(HttpStatus.INTERNAL_SERVER_ERROR, "Internal server error");
    }

    private static ResponseEntity<ErrorBody> answer(HttpStatus status, String message) {
        return ResponseEntity.status(status).body(new ErrorBody(message));
    }
}
