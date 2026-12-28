package dev.practice.tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Collections;
import java.util.Map;
import org.junit.jupiter.api.Test;

class IssuesTest extends ApiTest {
    private static final String ISSUES = "/projects/" + WEBSITE + "/issues";

    @Test
    void filingAnIssueRespondsWith201AndTheNewIssue() {
        var body = post(ISSUES, BEN, Map.of("title", "Footer overlaps text", "priority", "high")).has(201).body();
        assertThat(body.path("projectId").asLong()).isEqualTo(WEBSITE);
        assertThat(body.path("title").asString()).isEqualTo("Footer overlaps text");
        assertThat(body.path("status").asString()).isEqualTo("open");
        assertThat(body.path("priority").asString()).isEqualTo("high");
        assertThat(body.path("createdBy").asLong()).isEqualTo(BEN);
        assertThat(body.path("commentCount").asInt(-1)).isZero();
    }

    @Test
    void anIssueIsFiledWithMediumPriorityAndNoAssigneeByDefault() {
        var body = post(ISSUES, BEN, Map.of("title", "Typo on pricing page")).body();
        assertThat(body.path("priority").asString("")).isEqualTo("medium");
        assertThat(body.path("assigneeId").isNull()).isTrue();
    }

    @Test
    void theTitleIsSavedWithoutSurroundingSpaces() {
        var body = post(ISSUES, BEN, Map.of("title", "  Slow search  ")).body();
        assertThat(body.path("title").asString("")).isEqualTo("Slow search");
    }

    @Test
    void filingAnIssueWithABlankTitleIsRejectedWith400() {
        post(ISSUES, BEN, Map.of("title", "   ")).has(400);
    }

    @Test
    void anUnknownPriorityIsRejectedWith400() {
        post(ISSUES, BEN, Map.of("title", "Broken link", "priority", "urgent")).has(400);
    }

    @Test
    void anIssueCanOnlyBeAssignedToAMemberOfItsProject() {
        post(ISSUES, BEN, Map.of("title", "Broken link", "assigneeId", DEV)).has(400);
    }

    @Test
    void someoneOutsideTheProjectCannotFileIssuesInIt() {
        post(ISSUES, DEV, Map.of("title", "Broken link")).has(403);
    }

    @Test
    void someoneOutsideTheProjectCannotListItsIssues() {
        get(ISSUES, ELI).has(403);
    }

    @Test
    void aProjectThatDoesNotExistReturns404() {
        get("/projects/99/issues", BEN).has(404);
    }

    @Test
    void listsAProjectsIssuesOldestFirstWithTheTotal() {
        long first = fileIssue(BEN, WEBSITE, Map.of("title", "First"));
        long second = fileIssue(CLEO, WEBSITE, Map.of("title", "Second"));
        fileIssue(CLEO, MOBILE, Map.of("title", "Elsewhere"));
        var body = get(ISSUES, BEN).has(200).body();
        assertThat(ids(body.path("items"))).containsExactly(first, second);
        assertThat(body.path("total").asInt()).isEqualTo(2);
    }

    @Test
    void filtersAProjectsIssuesByStatus() {
        fileIssue(BEN, WEBSITE, Map.of("title", "Still open"));
        long started = fileIssue(BEN, WEBSITE, Map.of("title", "Being worked on"));
        patch("/issues/" + started + "/status", BEN, Map.of("status", "in_progress"));
        var body = get(ISSUES + "?status=in_progress", BEN).body();
        assertThat(ids(body.path("items"))).containsExactly(started);
        assertThat(body.path("total").asInt()).isEqualTo(1);
    }

    @Test
    void filteringByAssigneeShowsOnlyThatPersonsIssuesInThisProject() {
        long wanted = fileIssue(BEN, WEBSITE, Map.of("title", "For Cleo", "assigneeId", CLEO));
        fileIssue(BEN, WEBSITE, Map.of("title", "For Ben", "assigneeId", BEN));
        fileIssue(CLEO, MOBILE, Map.of("title", "Cleo on mobile", "assigneeId", CLEO));
        var body = get(ISSUES + "?assignee=" + CLEO, BEN).body();
        assertThat(ids(body.path("items"))).containsExactly(wanted);
    }

    @Test
    void anUnknownStatusFilterIsRejectedWith400() {
        get(ISSUES + "?status=done", BEN).has(400);
    }

    @Test
    void pageSizeLimitsHowManyIssuesAPageReturns() {
        for (int i = 1; i <= 7; i++) fileIssue(BEN, WEBSITE, Map.of("title", "Issue " + i));
        var body = get(ISSUES + "?pageSize=5", BEN).body();
        assertThat(body.path("items")).hasSize(5);
        assertThat(body.path("total").asInt()).isEqualTo(7);
        assertThat(body.path("page").asInt()).isEqualTo(1);
        assertThat(body.path("pageSize").asInt()).isEqualTo(5);
    }

    @Test
    void pageMustBeAPositiveInteger() {
        get(ISSUES + "?page=0", BEN).has(400);
    }

    @Test
    void fetchingAnIssueReturnsItToAProjectMember() {
        long id = fileIssue(BEN, WEBSITE, Map.of("title", "Logo is blurry"));
        var body = get("/issues/" + id, CLEO).has(200).body();
        assertThat(body.path("id").asLong()).isEqualTo(id);
        assertThat(body.path("title").asString()).isEqualTo("Logo is blurry");
    }

    @Test
    void someoneOutsideTheProjectCannotSeeOneOfItsIssues() {
        long id = fileIssue(BEN, WEBSITE);
        get("/issues/" + id, DEV).has(403);
    }

    @Test
    void anIssueThatDoesNotExistReturns404() {
        get("/issues/999999", BEN).has(404);
    }

    @Test
    void aNonNumericIssueIdIsRejectedWith400() {
        get("/issues/abc", BEN).has(400);
    }

    @Test
    void anIssueCanBeAssignedAndUnassigned() {
        String assignee = "/issues/" + fileIssue(BEN, WEBSITE) + "/assignee";
        var assigned = patch(assignee, BEN, Map.of("assigneeId", CLEO)).has(200).body();
        assertThat(assigned.path("assigneeId").asLong()).isEqualTo(CLEO);
        var cleared = patch(assignee, BEN, Collections.singletonMap("assigneeId", null)).has(200).body();
        assertThat(cleared.path("assigneeId").isNull()).isTrue();
    }
}
