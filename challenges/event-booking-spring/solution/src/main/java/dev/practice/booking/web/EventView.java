package dev.practice.booking.web;

import dev.practice.booking.model.Event;
import dev.practice.booking.model.EventDetails;
import dev.practice.booking.model.EventStatus;
import dev.practice.booking.model.User;
import java.time.Instant;

/** An event as the API shows it. */
record EventView(
    Long id,
    String title,
    User organizer,
    Instant startsAt,
    int capacity,
    long priceCents,
    EventStatus status,
    long seatsLeft,
    long waiting) {

    static EventView of(EventDetails details) {
        Event event = details.event();
        return new EventView(
            event.getId(),
            event.getTitle(),
            event.getOrganizer(),
            event.getStartsAt(),
            event.getCapacity(),
            event.getPriceCents(),
            event.getStatus(),
            details.seatsLeft(),
            details.waiting());
    }
}
