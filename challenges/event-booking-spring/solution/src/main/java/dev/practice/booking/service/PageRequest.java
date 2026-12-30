package dev.practice.booking.service;

import java.util.Map;

/** Which page of a list to show, counted from 1. */
public record PageRequest(long page, long pageSize) {
    private static final long DEFAULT_PAGE_SIZE = 20;
    private static final long MAX_PAGE_SIZE = 50;

    /** Reads the page and page_size of a request's query; either may be missing. */
    static PageRequest parse(Map<String, String> query) {
        Fields fields = new Fields(query);
        var page = new PageRequest(
            fields.wholeNumberOr(1, "page", 1, Long.MAX_VALUE),
            fields.wholeNumberOr(DEFAULT_PAGE_SIZE, "page_size", 1, MAX_PAGE_SIZE));
        fields.check();
        return page;
    }

    /** Number of rows to skip to reach the first row of the page. */
    public long offset() {
        return Math.max(0, (page - 1) * pageSize);
    }
}
