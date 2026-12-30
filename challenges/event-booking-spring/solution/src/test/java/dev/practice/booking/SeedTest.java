package dev.practice.booking;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

class SeedTest extends ApiTest {
    @Autowired private SampleEvents sampleEvents;

    @Test
    void theServiceStartsWithUpcomingEventsAndAWaitlist() {
        sampleEvents.add();
        JsonNode events = get("/events", ADA).has(200).body().path("items");
        assertThat(each(events, "title")).extracting(JsonNode::asString)
            .containsExactlyInAnyOrder("Pottery workshop", "Chess evening", "Rooftop concert");
        assertThat(newestBooking(BEN).path("status").asString()).isEqualTo("confirmed");
        assertThat(newestBooking(CLEO).path("status").asString()).isEqualTo("waitlisted");
    }

    private JsonNode newestBooking(long user) {
        return get("/bookings", user).has(200).body().path("items").path(0);
    }
}
