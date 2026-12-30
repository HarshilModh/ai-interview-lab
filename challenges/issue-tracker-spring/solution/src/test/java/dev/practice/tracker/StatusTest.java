package dev.practice.tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class StatusTest extends ApiTest {
    private long issue;

    @BeforeEach
    void fileIssue() {
        issue = fileIssue(BEN, WEBSITE);
    }

    private Answer move(String status) {
        return patch("/issues/" + issue + "/status", CLEO, Map.of("status", status));
    }

    private String current() {
        return get("/issues/" + issue, BEN).has(200).body().path("status").asString();
    }

    @Test
    void aNewIssueIsOpen() {
        assertThat(current()).isEqualTo("open");
    }

    @Test
    void changingTheStatusReturnsTheIssueWithItsNewStatus() {
        var body = move("in_progress").has(200).body();
        assertThat(body.path("id").asLong()).isEqualTo(issue);
        assertThat(body.path("status").asString()).isEqualTo("in_progress");
    }

    @Test
    void anIssueMovesFromOpenToInProgressToClosed() {
        move("in_progress").has(200);
        move("closed").has(200);
        assertThat(current()).isEqualTo("closed");
    }

    @Test
    void anOpenIssueCanBeClosedDirectly() {
        move("closed").has(200);
        assertThat(current()).isEqualTo("closed");
    }

    @Test
    void aClosedIssueCanBeReopened() {
        move("closed");
        move("open").has(200);
        assertThat(current()).isEqualTo("open");
    }

    @Test
    void aClosedIssueMustBeReopenedBeforeWorkStartsAgain() {
        move("closed");
        move("in_progress").has(409);
        assertThat(current()).isEqualTo("closed");
    }

    @Test
    void settingAnUnknownStatusIsRejectedWith400() {
        move("done").has(400);
    }
}
