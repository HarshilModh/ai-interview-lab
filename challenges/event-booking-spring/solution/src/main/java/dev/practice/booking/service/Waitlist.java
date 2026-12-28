package dev.practice.booking.service;

import dev.practice.booking.model.Booking;
import dev.practice.booking.model.BookingStatus;
import dev.practice.booking.model.Event;
import dev.practice.booking.repository.BookingRepository;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class Waitlist {
    private final BookingRepository bookings;

    Waitlist(BookingRepository bookings) {
        this.bookings = bookings;
    }

    long freeSeats(Event event) {
        return event.getCapacity() - bookings.confirmedSeats(event);
    }

    boolean isEmpty(Event event) {
        return bookings.findWaitlist(event).isEmpty();
    }

    /**
     * Gives free seats to the bookings that have waited longest. The queue is
     * strict: when the first booking in it does not fit, nobody behind it is
     * confirmed, however small their booking is.
     */
    void promote(Event event) {
        long free = freeSeats(event);
        for (Booking booking : bookings.findWaitlist(event)) {
            if (booking.getSeats() > free) {
                break;
            }
            booking.setStatus(BookingStatus.CONFIRMED);
            free -= booking.getSeats();
        }
    }

    /** Place in the queue, starting at 1; null for a booking that is not waiting. */
    public Integer position(Booking booking) {
        if (booking.getStatus() != BookingStatus.WAITLISTED) {
            return null;
        }
        List<Long> queue = bookings.findWaitlist(booking.getEvent()).stream().map(Booking::getId).toList();
        return queue.indexOf(booking.getId()) + 1;
    }
}
