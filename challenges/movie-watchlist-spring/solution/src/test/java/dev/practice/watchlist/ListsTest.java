package dev.practice.watchlist;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class ListsTest extends ApiTest {
    @Test
    void creatingAListRespondsWith201Created() {
        post("/lists", Map.of("name", "Weekend")).has(201);
    }

    @Test
    void creatingAListReturnsItsIdAndName() {
        var body = post("/lists", Map.of("name", "  Weekend  ")).body();
        assertThat(body.path("id").isIntegralNumber()).isTrue();
        assertThat(body.path("name").asString()).isEqualTo("Weekend");
        assertThat(body.path("createdAt").isString()).isTrue();
    }

    @Test
    void creatingAListWithoutANameIsRejectedWith400() {
        var body = post("/lists", Map.of()).has(400).body();
        assertThat(body.path("error").asString()).contains("name");
    }

    @Test
    void fetchingAListReturnsItsItemsInTheOrderTheyWereAdded() {
        long listId = createList("Weekend");
        addMovies(listId, 8, 2);
        var body = get("/lists/" + listId).has(200).body();
        assertThat(ids(body.path("items"), "movieId")).containsExactly(8L, 2L);
    }

    @Test
    void fetchingAListThatDoesNotExistReturns404() {
        get("/lists/999").has(404);
    }

    @Test
    void aNonNumericListIdIsRejectedWith400() {
        get("/lists/abc").has(400);
    }
}
