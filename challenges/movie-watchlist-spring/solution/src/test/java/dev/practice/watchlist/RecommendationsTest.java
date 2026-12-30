package dev.practice.watchlist;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Comparator;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import tools.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

class RecommendationsTest extends ApiTest {
    private long listId;

    @BeforeEach
    void createList() {
        listId = createList("Weekend");
    }

    private JsonNode recommendations(String query) {
        return get("/lists/" + listId + "/recommendations" + query).has(200).body().path("items");
    }

    @Test
    void neverRecommendsAMovieThatIsAlreadyOnTheList() {
        addMovies(listId, 2, 6); // two sci-fi movies
        assertThat(ids(recommendations("?limit=50"), "id")).isNotEmpty().doesNotContain(2L, 6L);
    }

    @Test
    void onlyRecommendsGenresThatAreOnTheList() {
        addMovies(listId, 2, 16); // sci-fi and thriller
        assertThat(each(recommendations("?limit=50"), "genre"))
            .allMatch(genre -> List.of("sci-fi", "thriller").contains(genre.asString()));
    }

    @Test
    void ordersRecommendationsByRatingBestFirst() {
        addMovies(listId, 1, 3, 12); // three dramas
        var ratings = each(recommendations("?limit=50"), "rating").stream().map(JsonNode::asDouble).toList();
        assertThat(ratings).hasSizeGreaterThan(1).isSortedAccordingTo(Comparator.reverseOrder());
    }

    @Test
    void returnsAtMostTheRequestedNumberOfRecommendations() {
        addMovies(listId, 2); // one sci-fi movie leaves five sci-fi candidates
        assertThat(recommendations("?limit=2")).hasSizeLessThanOrEqualTo(2);
        assertThat(recommendations("")).hasSizeLessThanOrEqualTo(5);
    }

    @Test
    void anEmptyListHasNoRecommendations() {
        JsonNode items = recommendations("");
        assertThat(items.isArray()).isTrue();
        assertThat(items).isEmpty();
    }

    @Test
    void recommendationsForAListThatDoesNotExistReturn404() {
        get("/lists/999/recommendations").has(404);
    }

    @Test
    void limitMustBeAPositiveInteger() {
        get("/lists/" + listId + "/recommendations?limit=0").has(400);
    }
}
