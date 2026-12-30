package dev.practice.loans;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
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

/** Sends requests to the running application. Every test starts with the seeded users, no loans and the clock at its start. */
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

    // Seeded users (see the README).
    static final long ANA = 1; // borrower
    static final long BO = 2; // borrower
    static final long LOU = 3; // lender

    static final Map<String, Object> TEN_THOUSAND =
        Map.of("amountCents", 1_000_000, "termMonths", 12, "annualRateBps", 750);

    @BeforeEach
    void startAgain() {
        jdbc.execute("DELETE FROM payments");
        jdbc.execute("DELETE FROM loans");
        clock.reset();
    }

    Answer get(String path, Long user) {
        return send(HttpMethod.GET, path, user, null);
    }

    Answer post(String path, Long user, Object body) {
        return send(HttpMethod.POST, path, user, body);
    }

    /** A request for a loan of 10,000 over a year, with some fields changed. */
    static Map<String, Object> tenThousandWith(Map<String, Object> changes) {
        Map<String, Object> body = new HashMap<>(TEN_THOUSAND);
        body.putAll(changes);
        return body;
    }

    long requestLoan(long user) {
        return requestLoan(user, Map.of());
    }

    long requestLoan(long user, Map<String, Object> changes) {
        return post("/loans", user, tenThousandWith(changes)).has(201).body().path("id").asLong();
    }

    long fundedLoan(long user) {
        return fundedLoan(user, Map.of());
    }

    long fundedLoan(long user, Map<String, Object> changes) {
        long id = requestLoan(user, changes);
        post("/loans/" + id + "/fund", LOU, null).has(200);
        return id;
    }

    static long sum(JsonNode array, String field) {
        return each(array, field).stream().mapToLong(JsonNode::asLong).sum();
    }

    /** A time in a response. */
    static Instant time(JsonNode value) {
        return Instant.parse(value.asString(""));
    }

    /** One field of every element of an array. */
    static List<JsonNode> each(JsonNode array, String field) {
        return StreamSupport.stream(array.spliterator(), false).map(e -> e.path(field)).toList();
    }

    static List<Long> ids(JsonNode array) {
        return each(array, "id").stream().map(JsonNode::asLong).toList();
    }

    private Answer send(HttpMethod method, String path, Long user, Object body) {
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
