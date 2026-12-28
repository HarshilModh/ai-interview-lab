package dev.practice.booking;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.MissingNode;

/** Sends requests to the running application. Every test starts with the seeded users, no events and the clock at its start. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(FakeClock.class)
abstract class ApiTest {
    @Autowired private MockMvc mvc;
    @Autowired private JsonMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired FakeClock clock;

    /** The answer to a request. */
    record Answer(int status, JsonNode body) {
        /** Checks the status, and shows the whole answer when it is another one. */
        Answer has(int expected) {
            assertThat(status).as("status of the answer %s", body).isEqualTo(expected);
            return this;
        }
    }

    // Seeded users (see the README). In these tests Ada organizes and the others book.
    static final long ADA = 1;
    static final long BEN = 2;
    static final long CLEO = 3;
    static final long DEV = 4;
    static final long ELI = 5;

    @BeforeEach
    void startAgain() {
        jdbc.execute("DELETE FROM bookings");
        jdbc.execute("DELETE FROM events");
        clock.reset();
    }

    Answer get(String path, Object user) {
        return send(HttpMethod.GET, path, user, null);
    }

    Answer post(String path, Object user, Object body) {
        return send(HttpMethod.POST, path, user, body);
    }

    Answer patch(String path, Object user, Object body) {
        return send(HttpMethod.PATCH, path, user, body);
    }

    // Steps that must succeed before a test gets to its point.

    long event() {
        return event(Map.of());
    }

    /** Publishes an event of Ada, a week from now unless the fields say otherwise, and returns its id. */
    long event(Map<String, Object> fields) {
        Map<String, Object> body = new HashMap<>(
            Map.of("title", "Pottery workshop", "starts_at", in(7), "capacity", 10, "price_cents", 1000));
        body.putAll(fields);
        return post("/events", ADA, body).has(201).body().path("id").asLong();
    }

    /** The time that many days from now. */
    String in(int days) {
        return clock.instant().plus(Duration.ofDays(days)).toString();
    }

    Answer tryToBook(long user, long event, Object seats) {
        Map<String, Object> body = new HashMap<>();
        body.put("seats", seats);
        return post("/events/" + event + "/bookings", user, body);
    }

    /** Books seats and returns the booking's id. Each booking is made a minute after the one before. */
    long book(long user, long event, int seats) {
        clock.advance(Duration.ofMinutes(1));
        return tryToBook(user, event, seats).has(201).body().path("id").asLong();
    }

    Answer cancel(long booking, long user) {
        return post("/bookings/" + booking + "/cancel", user, null);
    }

    String status(long booking) {
        return get("/bookings/" + booking, ADA).has(200).body().path("status").asString();
    }

    /** One field of every element of an array. */
    static List<JsonNode> each(JsonNode array, String field) {
        return StreamSupport.stream(array.spliterator(), false).map(e -> e.path(field)).toList();
    }

    static List<Long> ids(JsonNode array) {
        return each(array, "id").stream().map(JsonNode::asLong).toList();
    }

    private Answer send(HttpMethod method, String path, Object user, Object body) {
        try {
            var request = MockMvcRequestBuilders.request(method, path);
            if (user != null) request.header("X-User-Id", user);
            if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
            MockHttpServletResponse response = mvc.perform(request).andReturn().getResponse();
            String text = response.getContentAsString();
            return new Answer(response.getStatus(), text.isEmpty() ? MissingNode.getInstance() : json.readTree(text));
        } catch (Exception e) {
            throw new AssertionError(method + " " + path + " could not be sent", e);
        }
    }
}
