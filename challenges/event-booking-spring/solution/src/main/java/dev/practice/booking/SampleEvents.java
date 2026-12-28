package dev.practice.booking;

import dev.practice.booking.model.User;
import dev.practice.booking.repository.UserRepository;
import dev.practice.booking.service.BookingService;
import dev.practice.booking.service.EventService;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** Adds a few events to try the API with, always in the days after the service starts. */
@Component
class SampleEvents implements ApplicationRunner {
    private final UserRepository users;
    private final EventService events;
    private final BookingService bookings;
    private final Clock clock;

    SampleEvents(UserRepository users, EventService events, BookingService bookings, Clock clock) {
        this.users = users;
        this.events = events;
        this.bookings = bookings;
        this.clock = clock;
    }

    @Override
    public void run(ApplicationArguments args) {
        add();
    }

    void add() {
        User ada = users.findById(1L).orElseThrow();
        User ben = users.findById(2L).orElseThrow();
        User cleo = users.findById(3L).orElseThrow();
        Instant start = clock.instant().truncatedTo(ChronoUnit.HOURS);

        long workshop = events.createEvent(ada, "Pottery workshop", start.plus(Duration.ofDays(3)), 8, 2500)
            .event().getId();
        events.createEvent(ada, "Rooftop concert", start.plus(Duration.ofDays(10)), 120, 4000);
        events.createEvent(cleo, "Chess evening", start.plus(Duration.ofDays(5)), 20, 0);
        bookings.book(ben, workshop, 6);
        bookings.book(cleo, workshop, 3);
    }
}
