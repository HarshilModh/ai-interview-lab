package dev.practice.booking;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class EventsTest extends ApiTest {
    @Nested
    class Publishing {
        private Map<String, Object> chessEveningWith(String field, Object value) {
            Map<String, Object> body = new HashMap<>(Map.of(
                "title", "Chess evening", "starts_at", "2026-03-09T18:00:00Z", "capacity", 20, "price_cents", 500));
            body.put(field, value);
            return body;
        }

        @Test
        void returnsTheNewEvent() {
            JsonNode event = post("/events", BEN, chessEveningWith("capacity", 20)).has(201).body();
            assertThat(event.path("title").asString()).isEqualTo("Chess evening");
            assertThat(event.path("organizer").path("id").asLong()).isEqualTo(BEN);
            assertThat(event.path("organizer").path("name").asString()).isEqualTo("Ben");
            assertThat(event.path("starts_at").asString()).isEqualTo("2026-03-09T18:00:00Z");
            assertThat(event.path("capacity").asInt()).isEqualTo(20);
            assertThat(event.path("price_cents").asInt()).isEqualTo(500);
            assertThat(event.path("status").asString()).isEqualTo("scheduled");
            assertThat(event.path("seats_left").asInt()).isEqualTo(20);
            assertThat(event.path("waiting").asInt(-1)).isZero();
        }

        @Test
        void rejectsAnInvalidField() {
            Map<String, Object> invalid = Map.of("title", "  ", "capacity", 0, "price_cents", -1, "starts_at", "soon");
            invalid.forEach((field, value) -> {
                JsonNode answer = post("/events", ADA, chessEveningWith(field, value)).has(400).body();
                assertThat(answer.path("fields").propertyNames()).containsExactly(field);
            });
        }

        @Test
        void rejectsAStartInThePast() {
            post("/events", ADA, chessEveningWith("starts_at", "2026-03-02T08:00:00Z")).has(400);
        }
    }

    @Nested
    class Listing {
        private List<String> titles(String path) {
            JsonNode items = get(path, ADA).has(200).body().path("items");
            return each(items, "title").stream().map(JsonNode::asString).toList();
        }

        @Test
        void soonestFirst() {
            event(Map.of("title", "Later", "starts_at", in(9)));
            event(Map.of("title", "Sooner", "starts_at", in(2)));
            event(Map.of("title", "Between", "starts_at", in(5)));
            assertThat(titles("/events")).containsExactly("Sooner", "Between", "Later");
        }

        @Test
        void leavesOutEventsThatHaveStarted() {
            event(Map.of("title", "Yesterday", "starts_at", in(1)));
            event(Map.of("title", "Next week", "starts_at", in(7)));
            clock.advance(Duration.ofDays(2));
            assertThat(titles("/events")).containsExactly("Next week");
        }

        @Test
        void leavesOutCancelledEvents() {
            long cancelled = event(Map.of("title", "Called off"));
            event(Map.of("title", "Still on"));
            post("/events/" + cancelled + "/cancel", ADA, null).has(200);
            assertThat(titles("/events")).containsExactly("Still on");
        }

        @Test
        void availableLeavesOutFullEvents() {
            long full = event(Map.of("title", "Full", "capacity", 2));
            event(Map.of("title", "Has room", "capacity", 2));
            book(BEN, full, 2);
            assertThat(titles("/events?available=true")).containsExactly("Has room");
            assertThat(get("/events", ADA).body().path("total").asInt()).isEqualTo(2);
        }

        @Test
        void secondPageContinuesAfterTheFirst() {
            for (int day = 1; day <= 5; day++) {
                event(Map.of("title", "Day " + day, "starts_at", in(day)));
            }
            assertThat(titles("/events?page=2&page_size=2")).containsExactly("Day 3", "Day 4");
            JsonNode page = get("/events?page=2&page_size=2", ADA).body();
            assertThat(page.path("page").asInt()).isEqualTo(2);
            assertThat(page.path("page_size").asInt()).isEqualTo(2);
        }

        @Test
        void totalCountsEveryPage() {
            for (int day = 1; day <= 3; day++) {
                event(Map.of("starts_at", in(day)));
            }
            assertThat(get("/events?page_size=2", ADA).body().path("total").asInt()).isEqualTo(3);
        }

        @Test
        void rejectsAnInvalidPage() {
            for (String query : List.of("page=0", "page_size=0", "page_size=51", "page=two")) {
                get("/events?" + query, ADA).has(400);
            }
        }
    }

    @Nested
    class OneEvent {
        @Test
        void countsConfirmedSeatsAndWaitingBookings() {
            long event = event(Map.of("capacity", 5));
            book(BEN, event, 3);
            book(CLEO, event, 4);
            JsonNode body = get("/events/" + event, ADA).has(200).body();
            assertThat(body.path("seats_left").asInt()).isEqualTo(2);
            assertThat(body.path("waiting").asInt()).isEqualTo(1);
        }

        @Test
        void unknownEventIs404() {
            JsonNode body = get("/events/999999", ADA).has(404).body();
            assertThat(body.path("error").asString()).isEqualTo("event not found");
        }
    }

    @Nested
    class Capacity {
        private Answer changeCapacity(long event, long user, int capacity) {
            return patch("/events/" + event + "/capacity", user, Map.of("capacity", capacity));
        }

        @Test
        void organizerAddsSeats() {
            JsonNode event = changeCapacity(event(Map.of("capacity", 5)), ADA, 8).has(200).body();
            assertThat(event.path("capacity").asInt()).isEqualTo(8);
            assertThat(event.path("seats_left").asInt()).isEqualTo(8);
        }

        @Test
        void onlyTheOrganizerCanChangeIt() {
            changeCapacity(event(Map.of("capacity", 5)), BEN, 50).has(403);
        }

        @Test
        void cannotGoBelowTheConfirmedSeats() {
            long event = event(Map.of("capacity", 5));
            book(BEN, event, 4);
            changeCapacity(event, ADA, 3).has(409);
            changeCapacity(event, ADA, 4).has(200);
        }
    }

    @Nested
    class CancellingAnEvent {
        private Answer cancelEvent(long event, long user) {
            return post("/events/" + event + "/cancel", user, null);
        }

        @Test
        void cancelsItsBookings() {
            long event = event(Map.of("capacity", 3));
            long confirmed = book(BEN, event, 3);
            long waiting = book(CLEO, event, 1);
            assertThat(cancelEvent(event, ADA).has(200).body().path("status").asString()).isEqualTo("cancelled");
            assertThat(status(confirmed)).isEqualTo("cancelled");
            assertThat(status(waiting)).isEqualTo("cancelled");
        }

        @Test
        void onlyTheOrganizerCanCancelIt() {
            cancelEvent(event(), BEN).has(403);
        }

        @Test
        void cannotBeCancelledTwice() {
            long event = event();
            cancelEvent(event, ADA).has(200);
            cancelEvent(event, ADA).has(409);
        }
    }

    @Nested
    class Attendees {
        @Test
        void organizerSeesActiveBookingsInOrder() {
            long event = event(Map.of("capacity", 4));
            long first = book(BEN, event, 3);
            long second = book(CLEO, event, 2);
            long gone = book(BEN, event, 1);
            cancel(gone, BEN).has(200);
            JsonNode items = get("/events/" + event + "/bookings", ADA).has(200).body().path("items");
            assertThat(ids(items)).containsExactly(first, second);
        }

        @Test
        void othersCannotSeeThem() {
            get("/events/" + event() + "/bookings", BEN).has(403);
        }
    }

    @Nested
    class WhoIsAsking {
        @Test
        void aMissingOrUnknownUserGets401() {
            for (Object user : Arrays.asList(null, "99", "ada")) {
                assertThat(get("/events", user).has(401).body().path("error").asString("")).isNotEmpty();
            }
        }

        @Test
        void anUnknownPathIsAJson404() {
            JsonNode body = get("/nothing-here", ADA).has(404).body();
            assertThat(body.path("error").asString()).isEqualTo("not found");
        }
    }
}
