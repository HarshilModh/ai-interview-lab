package dev.practice.watchlist.error;

import org.springframework.http.HttpStatus;

/** An error the API answers with its own status and message. */
public abstract class ApiException extends RuntimeException {
    private final HttpStatus status;

    protected ApiException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public HttpStatus getStatus() {
        return status;
    }
}
