package dev.practice.board;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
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
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.MissingNode;

/** Sends requests to the running application. Every test starts with the seeded users, an empty board and the clock at its start. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(FakeClock.class)
@Sql(statements = {
    "DELETE FROM reports", "DELETE FROM posts", "DELETE FROM outbox", "DELETE FROM reset_tokens", "DELETE FROM users"
})
@Sql("/data.sql")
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
    static final long MIA = 1;
    static final long NOOR = 2;
    static final long OLI = 3;
    static final long PAT = 4; // moderator
    static final long QUINN = 5;

    @BeforeEach
    void resetClock() {
        clock.reset();
    }

    Answer get(String path, Long user) {
        return send(HttpMethod.GET, path, user, null);
    }

    Answer post(String path, Long user, Object body) {
        return send(HttpMethod.POST, path, user, body);
    }

    /** A request of someone who is not signed in. */
    Answer post(String path, Object body) {
        return send(HttpMethod.POST, path, null, body);
    }

    /** The texts of the emails the service has sent to this address, oldest first. */
    List<String> emailsTo(String address) {
        return jdbc.queryForList("SELECT body FROM outbox WHERE to_email = ? ORDER BY id", String.class, address);
    }

    /** Asks for a reset link and returns the token from the email it sent. */
    String resetToken(String email) {
        post("/password-resets", Map.of("email", email)).has(202);
        List<String> emails = emailsTo(email);
        assertThat(emails).as("emails to %s", email).isNotEmpty();
        Matcher token = Pattern.compile("token=([0-9a-f]+)").matcher(emails.getLast());
        assertThat(token.find()).as("a link in the email: %s", emails.getLast()).isTrue();
        return token.group(1);
    }

    long writePost(long user, String body) {
        return post("/posts", user, Map.of("body", body)).has(201).body().path("id").asLong();
    }

    Answer report(long user, long postId, String reason) {
        return post("/posts/" + postId + "/reports", user, Map.of("reason", reason));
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
