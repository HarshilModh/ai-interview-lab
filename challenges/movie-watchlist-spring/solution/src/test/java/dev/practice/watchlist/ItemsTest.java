package dev.practice.watchlist;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class ItemsTest extends ApiTest {
    private long listId;

    @BeforeEach
    void createLists() {
        createList("Spare"); // so the list under test does not have id 1
        listId = createList("Weekend");
    }

    private String items() {
        return "/lists/" + listId + "/items";
    }

    private List<Long> movieIdsOnTheList() {
        return ids(get("/lists/" + listId).body().path("items"), "movieId");
    }

    @Test
    void addingAMovieReturns201AndTheNewItem() {
        var body = post(items(), Map.of("movieId", 5)).has(201).body();
        assertThat(body.path("listId").asLong()).isEqualTo(listId);
        assertThat(body.path("movieId").asLong()).isEqualTo(5);
        assertThat(body.path("watched").asBoolean()).isFalse();
    }

    @Test
    void addingAMovieToAListThatDoesNotExistReturns404() {
        post("/lists/999/items", Map.of("movieId", 5)).has(404);
    }

    @Test
    void addingAMovieThatDoesNotExistReturns404() {
        post(items(), Map.of("movieId", 9999)).has(404);
    }

    @Test
    void addingTheSameMovieTwiceReturns409AndKeepsOneCopy() {
        post(items(), Map.of("movieId", 5));
        post(items(), Map.of("movieId", 5)).has(409);
        assertThat(movieIdsOnTheList()).containsExactly(5L);
    }

    @Test
    void addingWithoutAMovieIdIsRejectedWith400() {
        post(items(), Map.of()).has(400);
    }

    @Test
    void theSameMovieCanBeOnTwoDifferentLists() {
        long other = createList("Other");
        addMovies(listId, 5);
        post("/lists/" + other + "/items", Map.of("movieId", 5)).has(201);
    }

    @Test
    void removingAMovieRespondsWith204() {
        addMovies(listId, 5);
        delete(items() + "/5").has(204);
    }

    @Test
    void aRemovedMovieNoLongerAppearsOnTheList() {
        addMovies(listId, 5, 7);
        delete(items() + "/5");
        assertThat(movieIdsOnTheList()).containsExactly(7L);
    }

    @Test
    void removingAMovieThatIsNotOnTheListReturns404() {
        delete(items() + "/5").has(404);
    }

    @Test
    void markingAMovieAsWatchedIsSaved() {
        addMovies(listId, 5);
        var marked = patch(items() + "/5", Map.of("watched", true)).has(200).body();
        assertThat(marked.path("watched").asBoolean()).isTrue();
        var list = get("/lists/" + listId).body();
        assertThat(list.path("items").path(0).path("watched").asBoolean()).isTrue();
    }

    @Test
    void markingWatchedOnAMovieThatIsNotOnTheListReturns404() {
        patch(items() + "/5", Map.of("watched", true)).has(404);
    }

    @Test
    void watchedMustBeABoolean() {
        addMovies(listId, 5);
        patch(items() + "/5", Map.of("watched", "yes")).has(400);
    }
}
