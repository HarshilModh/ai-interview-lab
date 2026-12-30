package dev.practice.booking.service;

final class Pricing {
    private static final int GROUP_SIZE = 4;
    private static final int GROUP_DISCOUNT_PERCENT = 10;

    private Pricing() {}

    /** Price of a booking. A group discount is taken off the whole booking and rounded half up to a cent. */
    static long totalCents(long priceCents, int seats) {
        long subtotal = priceCents * seats;
        if (seats < GROUP_SIZE) {
            return subtotal;
        }
        long discount = (subtotal * GROUP_DISCOUNT_PERCENT + 50) / 100;
        return subtotal - discount;
    }
}
