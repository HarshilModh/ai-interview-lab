package dev.practice.board;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class ModerationTest extends ApiTest {
    private long post;

    @BeforeEach
    void writePost() {
        post = writePost(MIA, "Lost cat near the park, grey with a white tail");
    }

    private void hideByReports() {
        for (long user : List.of(NOOR, OLI, QUINN)) report(user, post, "spam").has(201);
    }

    private Answer open(long user) {
        return get("/posts/" + post, user);
    }

    @Test
    void reportingAPostRespondsWith201() {
        var report = report(NOOR, post, "Selling something").has(201).body();
        assertThat(report.path("postId").asLong()).isEqualTo(post);
        assertThat(report.path("reporterId").asLong()).isEqualTo(NOOR);
        assertThat(report.path("reason").asString()).isEqualTo("Selling something");
    }

    @Test
    void aReportNeedsAReason() {
        report(NOOR, post, " ").has(400);
    }

    @Test
    void nobodyCanReportTheirOwnPost() {
        report(MIA, post, "spam").has(400);
    }

    @Test
    void reportingAPostThatDoesNotExistReturns404() {
        report(NOOR, 999_999, "spam").has(404);
    }

    @Test
    void aPostReportedByThreeDifferentPeopleCanNoLongerBeOpenedByMembers() {
        hideByReports();
        open(NOOR).has(404);
    }

    @Test
    void twoReportsAreNotEnoughToHideAPost() {
        report(NOOR, post, "spam");
        report(OLI, post, "spam");
        open(QUINN).has(200);
    }

    @Test
    void theSamePersonReportingAPostTwiceDoesNotCountTwice() {
        report(NOOR, post, "spam");
        report(NOOR, post, "still spam");
        report(OLI, post, "spam");
        open(QUINN).has(200);
    }

    @Test
    void hiddenPostsAreLeftOffTheBoardForMembers() {
        long other = writePost(NOOR, "Garden tools to lend");
        hideByReports();
        assertThat(ids(get("/posts", QUINN).body().path("items"))).containsExactly(other);
    }

    @Test
    void moderatorsStillSeeHiddenPostsMarkedAsHidden() {
        hideByReports();
        var items = get("/posts", PAT).has(200).body().path("items");
        assertThat(ids(items)).containsExactly(post);
        assertThat(items.path(0).path("hidden").asBoolean()).isTrue();
    }

    @Test
    void aMemberCannotUnhideAPost() {
        hideByReports();
        post("/posts/" + post + "/unhide", NOOR, null).has(403);
        open(NOOR).has(404);
    }

    @Test
    void aModeratorCanUnhideAPostWhichPutsItBackOnTheBoard() {
        hideByReports();
        var unhidden = post("/posts/" + post + "/unhide", PAT, null).has(200).body();
        assertThat(unhidden.path("hidden").asBoolean(true)).isFalse();
        open(NOOR).has(200);
    }
}
