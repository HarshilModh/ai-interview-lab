package dev.practice.watchlist;

import static org.assertj.core.api.Assertions.assertThat;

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

/** Sends requests to the running application. Every test starts with no lists and the full catalogue. */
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

    @BeforeEach
    void removeLists() {
        jdbc.execute("DELETE FROM list_items");
        jdbc.execute("DELETE FROM lists");
        jdbc.execute("ALTER TABLE lists ALTER COLUMN id RESTART WITH 1");
    }

    Answer get(String path) {
        return send(HttpMethod.GET, path, null);
    }

    Answer post(String path, Object body) {
        return send(HttpMethod.POST, path, body);
    }

    Answer patch(String path, Object body) {
        return send(HttpMethod.PATCH, path, body);
    }

    Answer delete(String path) {
        return send(HttpMethod.DELETE, path, null);
    }

    long createList(String name) {
        return post("/lists", Map.of("name", name)).body().path("id").asLong(0);
    }

    void addMovies(long listId, long... movieIds) {
        for (long movieId : movieIds) post("/lists/" + listId + "/items", Map.of("movieId", movieId));
    }

    /** One field of every element of an array. */
    static List<JsonNode> each(JsonNode array, String field) {
        return StreamSupport.stream(array.spliterator(), false).map(e -> e.path(field)).toList();
    }

    static List<Long> ids(JsonNode array, String field) {
        return each(array, field).stream().map(JsonNode::asLong).toList();
    }

    private Answer send(HttpMethod method, String path, Object body) {
        try {
            var request = MockMvcRequestBuilders.request(method, path);
            if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
            MockHttpServletResponse response = mvc.perform(request).andReturn().getResponse();
            String text = response.getContentAsString();
            return new Answer(response.getStatus(), text.isEmpty() ? MissingNode.getInstance() : json.readTree(text));
        } catch (Exception e) {
            throw new AssertionError(method + " " + path + " could not be sent", e);
        }
    }
}
