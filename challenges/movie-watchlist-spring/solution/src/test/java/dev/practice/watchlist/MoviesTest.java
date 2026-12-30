package dev.practice.watchlist;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.stream.LongStream;
import org.junit.jupiter.api.Test;

class MoviesTest extends ApiTest {
    private static final int MOVIES_IN_THE_CATALOGUE = 30;

    @Test
    void theFirstPageHoldsTheFirstTenMoviesByDefault() {
        var body = get("/movies").has(200).body();
        assertThat(ids(body.path("items"), "id")).containsExactlyElementsOf(LongStream.rangeClosed(1, 10).boxed().toList());
        assertThat(body.path("page").asInt()).isEqualTo(1);
        assertThat(body.path("pageSize").asInt()).isEqualTo(10);
    }

    @Test
    void theSecondPageContinuesWhereTheFirstPageEnded() {
        var first = get("/movies?page=1&pageSize=5").body();
        var second = get("/movies?page=2&pageSize=5").body();
        assertThat(ids(first.path("items"), "id")).containsExactly(1L, 2L, 3L, 4L, 5L);
        assertThat(ids(second.path("items"), "id")).containsExactly(6L, 7L, 8L, 9L, 10L);
    }

    @Test
    void reportsTheTotalNumberOfMovies() {
        var body = get("/movies?pageSize=3").body();
        assertThat(body.path("total").asInt()).isEqualTo(MOVIES_IN_THE_CATALOGUE);
        assertThat(body.path("items")).hasSize(3);
    }

    @Test
    void aPagePastTheEndIsEmpty() {
        var body = get("/movies?page=100").has(200).body();
        assertThat(body.path("items").isArray()).isTrue();
        assertThat(body.path("items")).isEmpty();
    }

    @Test
    void filtersByGenre() {
        var body = get("/movies?genre=thriller&pageSize=50").body();
        var genres = each(body.path("items"), "genre");
        assertThat(genres).isNotEmpty().allMatch(genre -> genre.asString().equals("thriller"));
        assertThat(body.path("total").asInt()).isEqualTo(genres.size());
    }

    @Test
    void pageMustBeAPositiveInteger() {
        get("/movies?page=0").has(400);
    }

    @Test
    void capsThePageSizeAt50() {
        assertThat(get("/movies?pageSize=500").body().path("pageSize").asInt()).isEqualTo(50);
    }

    @Test
    void fetchesOneMovieById() {
        var body = get("/movies/8").has(200).body();
        assertThat(body.path("id").asInt()).isEqualTo(8);
        assertThat(body.path("title").asString()).isEqualTo("The Cartographer");
        assertThat(body.path("genre").asString()).isEqualTo("drama");
    }

    @Test
    void aMovieThatDoesNotExistReturns404() {
        get("/movies/9999").has(404);
    }
}
