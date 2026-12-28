package dev.practice.booking;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

class CancellationsTest extends ApiTest {
    @Nested
    class CancellingABooking {
        @Test
        void freesItsSeats() {
            long event = event(Map.of("capacity", 5));
            long booking = book(BEN, event, 5);
            assertThat(cancel(booking, BEN).has(200).body().path("status").asString()).isEqualTo("cancelled");
            assertThat(get("/events/" + event, ADA).body().path("seats_left").asInt()).isEqualTo(5);
        }

        @Test
        void cannotBeDoneTwice() {
            long booking = book(BEN, event(), 1);
            cancel(booking, BEN).has(200);
            cancel(booking, BEN).has(409);
        }

        @Test
        void nobodyElseCanDoIt() {
            long booking = book(BEN, event(), 1);
            cancel(booking, CLEO).has(403);
            assertThat(status(booking)).isEqualTo("confirmed");
        }
    }

    /** Confirmed seats need a day of notice. Booking moves the clock on by a minute. */
    @Nested
    class Notice {
        @Test
        void inTimeExactlyADayBefore() {
            long booking = book(BEN, event(Map.of("starts_at", in(2))), 1);
            clock.advance(Duration.ofHours(23).plusMinutes(59));
            cancel(booking, BEN).has(200);
        }

        @Test
        void tooLateWithinADayOfTheStart() {
            long booking = book(BEN, event(Map.of("starts_at", in(1))), 1);
            cancel(booking, BEN).has(409);
            assertThat(status(booking)).isEqualTo("confirmed");
        }

        @Test
        void theOrganizerNeedsNone() {
            long booking = book(BEN, event(Map.of("starts_at", in(1))), 1);
            cancel(booking, ADA).has(200);
        }

        @Test
        void aWaitingBookingNeedsNone() {
            long event = event(Map.of("starts_at", in(1), "capacity", 2));
            book(CLEO, event, 2);
            long waiting = book(BEN, event, 1);
            cancel(waiting, BEN).has(200);
        }

        @Test
        void nobodyCanCancelAfterTheStart() {
            long booking = book(BEN, event(Map.of("starts_at", in(1))), 1);
            clock.advance(Duration.ofDays(1));
            cancel(booking, ADA).has(409);
        }
    }
}
