package dev.practice.booking.web;

import dev.practice.booking.model.Booking;
import dev.practice.booking.model.BookingStatus;
import dev.practice.booking.model.User;
import java.time.Instant;

/** A booking as the API shows it. */
record BookingView(
    Long id,
    Long eventId,
    String eventTitle,
    User user,
    int seats,
    BookingStatus status,
    long totalCents,
    Integer waitlistPosition,
    Instant createdAt) {

    static BookingView of(Booking booking, Integer waitlistPosition) {
        return new BookingView(
            booking.getId(),
            booking.getEvent().getId(),
            booking.getEvent().getTitle(),
            booking.getUser(),
            booking.getSeats(),
            booking.getStatus(),
            booking.getTotalCents(),
            waitlistPosition,
            booking.getCreatedAt());
    }
}
