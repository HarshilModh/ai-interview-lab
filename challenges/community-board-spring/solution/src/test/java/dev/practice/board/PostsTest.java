package dev.practice.board;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class PostsTest extends ApiTest {
    @Test
    void writingAPostRespondsWith201AndThePost() {
        var post = post("/posts", MIA, Map.of("body", "  Book swap on Saturday ")).has(201).body();
        assertThat(post.path("authorId").asLong()).isEqualTo(MIA);
        assertThat(post.path("body").asString()).isEqualTo("Book swap on Saturday");
        assertThat(post.path("hidden").asBoolean(true)).isFalse();
    }

    @Test
    void aBlankPostIsRejectedWith400() {
        post("/posts", MIA, Map.of("body", "   ")).has(400);
    }

    @Test
    void theBoardShowsTheNewestPostsFirst() {
        long first = writePost(MIA, "first");
        long second = writePost(NOOR, "second");
        long third = writePost(MIA, "third");
        assertThat(ids(get("/posts", NOOR).has(200).body().path("items"))).containsExactly(third, second, first);
    }

    @Test
    void aPostCanBeOpenedById() {
        long id = writePost(MIA, "Found keys");
        assertThat(get("/posts/" + id, NOOR).has(200).body().path("body").asString()).isEqualTo("Found keys");
    }

    @Test
    void aPostThatDoesNotExistReturns404() {
        get("/posts/999999", MIA).has(404);
    }
}
