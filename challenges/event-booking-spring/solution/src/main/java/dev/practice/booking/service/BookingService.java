package dev.practice.booking.service;

import dev.practice.booking.error.ConflictException;
import dev.practice.booking.error.ForbiddenException;
import dev.practice.booking.error.NotFoundException;
import dev.practice.booking.model.Booking;
import dev.practice.booking.model.BookingStatus;
import dev.practice.booking.model.Event;
import dev.practice.booking.model.User;
import dev.practice.booking.repository.BookingRepository;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BookingService {
    private static final int MAX_SEATS_PER_PERSON = 6;
    private static final Duration CANCELLATION_NOTICE = Duration.ofHours(24);

    private final BookingRepository bookings;
    private final EventService events;
    private final Waitlist waitlist;
    private final Clock clock;

    BookingService(BookingRepository bookings, EventService events, Waitlist waitlist, Clock clock) {
        this.bookings = bookings;
        this.events = events;
        this.waitlist = waitlist;
        this.clock = clock;
    }

    @Transactional
    public Booking book(User user, long eventId, long seats) {
        Event event = events.getEvent(eventId);
        events.ensureOpen(event);
        if (seats > event.getCapacity()) {
            throw new ConflictException("the event does not have that many seats");
        }
        if (bookings.seatsHeldBy(user, event) + seats > MAX_SEATS_PER_PERSON) {
            throw new ConflictException("a person can have at most " + MAX_SEATS_PER_PERSON + " seats at an event");
        }

        // New bookings go behind anyone already waiting, even when they would fit.
        boolean fits = seats <= waitlist.freeSeats(event) && waitlist.isEmpty(event);
        return bookings.save(new Booking(
            event,
            user,
            (int) seats,
            fits ? BookingStatus.CONFIRMED : BookingStatus.WAITLISTED,
            Pricing.totalCents(event.getPriceCents(), (int) seats),
            clock.instant()));
    }

    /** A booking, for the person who made it or the event's organizer. */
    public Booking getBooking(User user, long bookingId) {
        Booking booking =
            bookings.findById(bookingId).orElseThrow(() -> new NotFoundException("booking not found"));
        if (!booking.isMadeBy(user) && !booking.getEvent().isOrganizedBy(user)) {
            throw new ForbiddenException("this booking belongs to someone else");
        }
        return booking;
    }

    public Page<Booking> listMine(User user, Map<String, String> query) {
        PageRequest page = PageRequest.parse(query);
        return new Page<>(
            bookings.findByUser(user, page.pageSize(), page.offset()), bookings.countByUser(user), page);
    }

    /** An event's active bookings, for its organizer. */
    public Page<Booking> listForEvent(User user, long eventId, Map<String, String> query) {
        Event event = events.getOwnEvent(user, eventId);
        PageRequest page = PageRequest.parse(query);
        return new Page<>(
            bookings.findByEvent(event, page.pageSize(), page.offset()), bookings.countByEvent(event), page);
    }

    @Transactional
    public Booking cancel(User user, long bookingId) {
        Booking booking = getBooking(user, bookingId);
        Event event = booking.getEvent();
        if (booking.getStatus() == BookingStatus.CANCELLED) {
            throw new ConflictException("the booking is already cancelled");
        }
        events.ensureOpen(event);

        // Organizers can cancel until the start, and leaving the waitlist costs nobody a seat.
        boolean needsNotice = booking.getStatus() == BookingStatus.CONFIRMED && !event.isOrganizedBy(user);
        Duration timeLeft = Duration.between(clock.instant(), event.getStartsAt());
        if (needsNotice && timeLeft.compareTo(CANCELLATION_NOTICE) < 0) {
            throw new ConflictException("confirmed seats can only be cancelled up to 24 hours before the start");
        }

        booking.setStatus(BookingStatus.CANCELLED);
        waitlist.promote(event);
        return booking;
    }
}
