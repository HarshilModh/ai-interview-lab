package dev.practice.booking;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Arrays;
import java.util.Map;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class BookingsTest extends ApiTest {
    @Nested
    class BookingSeats {
        @Test
        void returnsTheNewBooking() {
            long event = event(Map.of("price_cents", 1500));
            JsonNode booking = tryToBook(BEN, event, 2).has(201).body();
            assertThat(booking.path("event_id").asLong()).isEqualTo(event);
            assertThat(booking.path("event_title").asString()).isEqualTo("Pottery workshop");
            assertThat(booking.path("user").path("id").asLong()).isEqualTo(BEN);
            assertThat(booking.path("user").path("name").asString()).isEqualTo("Ben");
            assertThat(booking.path("seats").asInt()).isEqualTo(2);
            assertThat(booking.path("status").asString()).isEqualTo("confirmed");
            assertThat(booking.path("total_cents").asLong()).isEqualTo(3000);
            assertThat(booking.path("waitlist_position").isNull()).isTrue();
            assertThat(booking.path("created_at").asString()).isEqualTo("2026-03-02T09:00:00Z");
        }

        @Test
        void canTakeTheLastSeats() {
            long event = event(Map.of("capacity", 5));
            book(BEN, event, 3);
            assertThat(status(book(CLEO, event, 2))).isEqualTo("confirmed");
        }

        @Test
        void rejectsAnInvalidNumberOfSeats() {
            long event = event();
            for (Object seats : Arrays.asList(0, -1, "many", null)) {
                tryToBook(BEN, event, seats).has(400);
            }
        }

        @Test
        void rejectsMoreSeatsThanTheEventHas() {
            tryToBook(BEN, event(Map.of("capacity", 2)), 3).has(409);
        }

        @Test
        void unknownEventIs404() {
            tryToBook(BEN, 999_999, 1).has(404);
        }

        @Test
        void refusedOnceTheEventHasStarted() {
            long event = event(Map.of("starts_at", in(1)));
            clock.advance(Duration.ofDays(1));
            tryToBook(BEN, event, 1).has(409);
        }

        @Test
        void refusedForACancelledEvent() {
            long event = event();
            post("/events/" + event + "/cancel", ADA, null).has(200);
            tryToBook(BEN, event, 1).has(409);
        }
    }

    @Nested
    class SeatsPerPerson {
        @Test
        void atMostSixOverAllBookings() {
            long event = event(Map.of("capacity", 20));
            book(BEN, event, 4);
            tryToBook(BEN, event, 3).has(409);
            tryToBook(BEN, event, 2).has(201);
        }

        @Test
        void waitingSeatsCount() {
            long event = event(Map.of("capacity", 6));
            book(CLEO, event, 5);
            book(BEN, event, 4);
            tryToBook(BEN, event, 3).has(409);
        }

        @Test
        void cancelledSeatsDoNotCount() {
            long event = event(Map.of("capacity", 20));
            cancel(book(BEN, event, 6), BEN).has(200);
            tryToBook(BEN, event, 6).has(201);
        }

        @Test
        void eachEventHasItsOwnLimit() {
            book(BEN, event(), 6);
            tryToBook(BEN, event(), 6).has(201);
        }
    }

    @Nested
    class Prices {
        private long total(int priceCents, int seats) {
            long event = event(Map.of("price_cents", priceCents));
            return tryToBook(BEN, event, seats).has(201).body().path("total_cents").asLong();
        }

        @Test
        void threeSeatsPayTheFullPrice() {
            assertThat(total(1000, 3)).isEqualTo(3000);
        }

        @Test
        void fourSeatsGetTenPercentOff() {
            assertThat(total(1000, 4)).isEqualTo(3600);
        }

        @Test
        void theDiscountIsRoundedHalfUpOnTheWholeBooking() {
            assertThat(total(1249, 5)).isEqualTo(5620);
        }

        @Test
        void aFreeEventCostsNothing() {
            assertThat(total(0, 5)).isZero();
        }
    }

    @Nested
    class OneBooking {
        @Test
        void seenByItsOwnerAndTheOrganizer() {
            long booking = book(BEN, event(), 1);
            get("/bookings/" + booking, BEN).has(200);
            get("/bookings/" + booking, ADA).has(200);
        }

        @Test
        void hiddenFromEveryoneElse() {
            long booking = book(BEN, event(), 1);
            get("/bookings/" + booking, CLEO).has(403);
        }

        @Test
        void unknownBookingIs404() {
            get("/bookings/999999", BEN).has(404);
        }
    }

    @Nested
    class MyBookings {
        @Test
        void newestFirstWithCancelledOnes() {
            long event = event();
            long first = book(BEN, event, 1);
            long second = book(BEN, event, 1);
            long third = book(BEN, event, 1);
            cancel(second, BEN).has(200);
            JsonNode items = get("/bookings", BEN).has(200).body().path("items");
            assertThat(ids(items)).containsExactly(third, second, first);
            assertThat(each(items, "status")).extracting(JsonNode::asString)
                .containsExactly("confirmed", "cancelled", "confirmed");
        }

        @Test
        void onlyYourOwn() {
            long event = event();
            book(CLEO, event, 1);
            long mine = book(DEV, event, 1);
            assertThat(ids(get("/bookings", DEV).has(200).body().path("items"))).containsExactly(mine);
        }
    }
}
