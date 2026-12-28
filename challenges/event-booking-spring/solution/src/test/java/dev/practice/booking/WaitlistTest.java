package dev.practice.booking;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class WaitlistTest extends ApiTest {
    @Nested
    class Joining {
        @Test
        void aBookingThatDoesNotFitWaits() {
            long event = event(Map.of("capacity", 5));
            book(BEN, event, 4);
            assertThat(status(book(CLEO, event, 2))).isEqualTo("waitlisted");
        }

        @Test
        void aBookingThatFitsStillWaitsBehindOthers() {
            long event = event(Map.of("capacity", 5));
            book(BEN, event, 4);
            book(CLEO, event, 2);
            assertThat(status(book(DEV, event, 1))).isEqualTo("waitlisted");
        }

        @Test
        void positionCountsFromOne() {
            long event = event(Map.of("capacity", 1));
            book(BEN, event, 1);
            List<Integer> positions = new ArrayList<>();
            for (long user : List.of(CLEO, DEV, ELI)) {
                long booking = book(user, event, 1);
                positions.add(get("/bookings/" + booking, ADA).body().path("waitlist_position").asInt());
            }
            assertThat(positions).containsExactly(1, 2, 3);
        }
    }

    @Nested
    class FillingFreeSeats {
        @Test
        void theLongestWaitingGoesFirst() {
            long event = event(Map.of("capacity", 2));
            long taken = book(BEN, event, 2);
            long first = book(CLEO, event, 2);
            long second = book(DEV, event, 2);
            cancel(taken, BEN).has(200);
            assertThat(status(first)).isEqualTo("confirmed");
            assertThat(status(second)).isEqualTo("waitlisted");
        }

        @Test
        void severalBookingsCanBeConfirmedAtOnce() {
            long event = event(Map.of("capacity", 4));
            long taken = book(BEN, event, 4);
            List<Long> waiting = List.of(book(CLEO, event, 1), book(DEV, event, 1), book(ELI, event, 1));
            cancel(taken, BEN).has(200);
            assertThat(waiting).allSatisfy(booking -> assertThat(status(booking)).isEqualTo("confirmed"));
            assertThat(get("/events/" + event, ADA).body().path("seats_left").asInt()).isEqualTo(1);
        }

        @Test
        void aSmallBookingDoesNotOvertakeALargeOne() {
            long event = event(Map.of("capacity", 4));
            book(BEN, event, 2);
            long taken = book(CLEO, event, 2);
            long large = book(DEV, event, 3);
            long small = book(ELI, event, 1);
            cancel(taken, CLEO).has(200);
            assertThat(status(large)).isEqualTo("waitlisted");
            assertThat(status(small)).isEqualTo("waitlisted");
        }

        @Test
        void aLargeBookingLeavingTheQueueLetsTheNextIn() {
            long event = event(Map.of("capacity", 4));
            book(BEN, event, 3);
            long large = book(DEV, event, 3);
            long small = book(ELI, event, 1);
            cancel(large, DEV).has(200);
            assertThat(status(small)).isEqualTo("confirmed");
        }

        @Test
        void addedSeatsGoToTheWaitlist() {
            long event = event(Map.of("capacity", 2));
            book(BEN, event, 2);
            long waiting = book(CLEO, event, 2);
            JsonNode changed = patch("/events/" + event + "/capacity", ADA, Map.of("capacity", 5)).has(200).body();
            assertThat(status(waiting)).isEqualTo("confirmed");
            assertThat(changed.path("seats_left").asInt()).isEqualTo(1);
            assertThat(changed.path("waiting").asInt(-1)).isZero();
        }
    }
}
