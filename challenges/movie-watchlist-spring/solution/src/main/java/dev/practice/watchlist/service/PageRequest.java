package dev.practice.watchlist.service;

import dev.practice.watchlist.error.BadRequestException;

/** Which page of a list to show, counted from 1. */
public record PageRequest(long page, long pageSize) {
    private static final long DEFAULT_PAGE_SIZE = 10;
    private static final long MAX_PAGE_SIZE = 50;

    /** Reads the page and pageSize parameters of a request; either may be null. */
    public static PageRequest parse(String page, String pageSize) {
        return new PageRequest(
            positive(page, "page", 1),
            Math.min(positive(pageSize, "pageSize", DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE));
    }

    /** Number of rows to skip to reach the first row of the page. */
    public long offset() {
        return Math.max(0, (page - 1) * pageSize);
    }

    private static long positive(String raw, String name, long fallback) {
        if (raw == null) return fallback;
        long value;
        try {
            value = Long.parseLong(raw);
        } catch (NumberFormatException e) {
            value = -1;
        }
        if (value < 1) {
            throw new BadRequestException(name + " must be a positive integer");
        }
        return value;
    }
}
