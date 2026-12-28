package dev.practice.tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class CommentsTest extends ApiTest {
    private long issue;

    @BeforeEach
    void fileIssue() {
        issue = fileIssue(BEN, WEBSITE);
    }

    private String comments() {
        return "/issues/" + issue + "/comments";
    }

    private JsonNode listed() {
        return get(comments(), BEN).has(200).body().path("items");
    }

    @Test
    void commentingRespondsWith201AndTheComment() {
        var body = post(comments(), CLEO, Map.of("body", "  Happens on mobile too ")).has(201).body();
        assertThat(body.path("issueId").asLong()).isEqualTo(issue);
        assertThat(body.path("authorId").asLong()).isEqualTo(CLEO);
        assertThat(body.path("body").asString()).isEqualTo("Happens on mobile too");
    }

    @Test
    void aBlankCommentIsRejectedWith400() {
        post(comments(), CLEO, Map.of("body", "  ")).has(400);
    }

    @Test
    void commentsAreListedInTheOrderTheyWereWritten() {
        comment(CLEO, issue, "first");
        comment(BEN, issue, "second");
        comment(ADA, issue, "third");
        assertThat(each(listed(), "body")).extracting(JsonNode::asString).containsExactly("first", "second", "third");
    }

    @Test
    void anIssuesCommentCountGoesUpWhenSomeoneComments() {
        comment(CLEO, issue, "I can reproduce this");
        comment(ADA, issue, "Me too");
        assertThat(get("/issues/" + issue, BEN).body().path("commentCount").asInt()).isEqualTo(2);
    }

    @Test
    void someoneOutsideTheProjectCannotReadItsComments() {
        get(comments(), DEV).has(403);
    }

    @Test
    void someoneOutsideTheProjectCannotCommentOnItsIssues() {
        post(comments(), DEV, Map.of("body", "Drive-by")).has(403);
    }

    @Test
    void commentingOnAnIssueThatDoesNotExistReturns404() {
        post("/issues/999999/comments", CLEO, Map.of("body", "Hello")).has(404);
    }

    @Test
    void theAuthorCanDeleteTheirOwnComment() {
        long id = comment(BEN, issue, "I can reproduce this");
        delete("/comments/" + id, BEN).has(204);
        assertThat(ids(listed())).isEmpty();
    }

    @Test
    void theProjectOwnerCanDeleteAnyonesComment() {
        long id = comment(CLEO, issue, "I can reproduce this");
        delete("/comments/" + id, ADA).has(204);
    }

    @Test
    void aMemberCannotDeleteSomeoneElsesComment() {
        long id = comment(CLEO, issue, "I can reproduce this");
        delete("/comments/" + id, BEN).has(403);
        assertThat(ids(listed())).containsExactly(id);
    }

    @Test
    void deletingACommentThatDoesNotExistReturns404() {
        delete("/comments/999999", ADA).has(404);
    }
}
