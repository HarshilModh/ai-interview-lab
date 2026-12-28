package dev.practice.booking.model;

/** An event with the seats that are left and the number of bookings on its waitlist. */
public record EventDetails(Event event, long seatsLeft, long waiting) {}
