package dev.practice.booking.service;

import java.util.List;

/** One page of a list. The total counts the items on all pages together. */
public record Page<T>(List<T> items, long total, PageRequest request) {}
