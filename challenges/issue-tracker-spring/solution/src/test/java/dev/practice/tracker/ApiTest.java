package dev.practice.tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.MissingNode;

/** Sends requests to the running application. Every test starts with the seeded users and projects, and no issues. */
@SpringBootTest
@AutoConfigureMockMvc
abstract class ApiTest {
    @Autowired private MockMvc mvc;
    @Autowired private JsonMapper json;
    @Autowired private JdbcTemplate jdbc;

    /** The answer to a request. */
    record Answer(int status, JsonNode body) {
        /** Checks the status, and shows the whole answer when it is another one. */
        Answer has(int expected) {
            assertThat(status).as("status of the answer %s", body).isEqualTo(expected);
            return this;
        }
    }

    // Seeded users and projects (see the README).
    static final long ADA = 1; // owner of project 1
    static final long BEN = 2; // member of project 1
    static final long CLEO = 3; // member of project 1, owner of project 2
    static final long DEV = 4; // member of project 2
    static final long ELI = 5; // in no project

    static final long WEBSITE = 1;
    static final long MOBILE = 2;

    @BeforeEach
    void removeIssues() {
        jdbc.execute("DELETE FROM comments");
        jdbc.execute("DELETE FROM issues");
    }

    Answer get(String path, Long user) {
        return send(HttpMethod.GET, path, user, null);
    }

    Answer post(String path, Long user, Object body) {
        return send(HttpMethod.POST, path, user, body);
    }

    Answer patch(String path, Long user, Object body) {
        return send(HttpMethod.PATCH, path, user, body);
    }

    Answer delete(String path, Long user) {
        return send(HttpMethod.DELETE, path, user, null);
    }

    long fileIssue(long user, long projectId) {
        return fileIssue(user, projectId, Map.of());
    }

    long fileIssue(long user, long projectId, Map<String, Object> fields) {
        Map<String, Object> body = new HashMap<>(Map.of("title", "Login button does nothing"));
        body.putAll(fields);
        return post("/projects/" + projectId + "/issues", user, body).has(201).body().path("id").asLong();
    }

    long comment(long user, long issueId, String body) {
        return post("/issues/" + issueId + "/comments", user, Map.of("body", body)).has(201).body().path("id").asLong();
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
