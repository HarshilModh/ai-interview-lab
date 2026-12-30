package dev.practice.watchlist.web;

import dev.practice.watchlist.error.BadRequestException;

final class Ids {
    private Ids() {}

    /** The id a request holds as text; null when the request has none. */
    static long parse(String raw, String name) {
        long id;
        try {
            id = Long.parseLong(raw);
        } catch (NumberFormatException e) {
            id = 0;
        }
        if (id < 1) {
            throw new BadRequestException(name + " must be a positive integer");
        }
        return id;
    }
}
