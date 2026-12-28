package dev.practice.booking.service;

import dev.practice.booking.error.ConflictException;
import dev.practice.booking.error.ForbiddenException;
import dev.practice.booking.error.NotFoundException;
import dev.practice.booking.model.Event;
import dev.practice.booking.model.EventDetails;
import dev.practice.booking.model.EventStatus;
import dev.practice.booking.model.User;
import dev.practice.booking.repository.BookingRepository;
import dev.practice.booking.repository.EventRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EventService {
    private final EventRepository events;
    private final BookingRepository bookings;
    private final Waitlist waitlist;
    private final Clock clock;

    EventService(EventRepository events, BookingRepository bookings, Waitlist waitlist, Clock clock) {
        this.events = events;
        this.bookings = bookings;
        this.waitlist = waitlist;
        this.clock = clock;
    }

    public EventDetails getDetails(long eventId) {
        return events.findDetails(eventId).orElseThrow(() -> new NotFoundException("event not found"));
    }

    public Page<EventDetails> listUpcoming(boolean availableOnly, Map<String, String> query) {
        PageRequest page = PageRequest.parse(query);
        Instant now = clock.instant();
        if (availableOnly) {
            return new Page<>(
                events.findAvailable(now, page.pageSize(), page.offset()), events.countAvailable(now), page);
        }
        return new Page<>(events.findUpcoming(now, page.pageSize(), page.offset()), events.countUpcoming(now), page);
    }

    @Transactional
    public EventDetails createEvent(User organizer, String title, Instant startsAt, int capacity, long priceCents) {
        Event event = events.save(new Event(organizer, title, startsAt, capacity, priceCents, clock.instant()));
        return getDetails(event.getId());
    }

    /** The event, for its organizer only. */
    public Event getOwnEvent(User user, long eventId) {
        Event event = getEvent(eventId);
        if (!event.isOrganizedBy(user)) {
            throw new ForbiddenException("only the organizer can do this");
        }
        return event;
    }

    @Transactional
    public EventDetails changeCapacity(User user, long eventId, int capacity) {
        Event event = getOwnEvent(user, eventId);
        ensureOpen(event);
        if (capacity < bookings.confirmedSeats(event)) {
            throw new ConflictException("more seats than that are already confirmed");
        }
        event.setCapacity(capacity);
        waitlist.promote(event);
        return getDetails(eventId);
    }

    @Transactional
    public EventDetails cancelEvent(User user, long eventId) {
        Event event = getOwnEvent(user, eventId);
        ensureOpen(event);
        event.setStatus(EventStatus.CANCELLED);
        bookings.cancelAll(event);
        return getDetails(eventId);
    }

    Event getEvent(long eventId) {
        return events.findById(eventId).orElseThrow(() -> new NotFoundException("event not found"));
    }

    /** Nothing about an event can change once it is cancelled or has started. */
    void ensureOpen(Event event) {
        if (event.getStatus() == EventStatus.CANCELLED) {
            throw new ConflictException("the event is cancelled");
        }
        if (!event.getStartsAt().isAfter(clock.instant())) {
            throw new ConflictException("the event has already started");
        }
    }
}
