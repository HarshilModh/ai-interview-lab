package dev.practice.tracker;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class ProjectsTest extends ApiTest {
    @Test
    void aRequestWithoutAUserIsRejectedWith401() {
        get("/projects", null).has(401);
    }

    @Test
    void aRequestFromAnUnknownUserIsRejectedWith401() {
        get("/projects", 99L).has(401);
    }

    @Test
    void listsOnlyTheProjectsYouBelongToWithYourRole() {
        var items = get("/projects", CLEO).has(200).body().path("items");
        assertThat(ids(items)).containsExactly(WEBSITE, MOBILE);
        assertThat(each(items, "role")).extracting(JsonNode::asString).containsExactly("member", "owner");
    }

    @Test
    void someoneInNoProjectGetsAnEmptyList() {
        var items = get("/projects", ELI).has(200).body().path("items");
        assertThat(items.isArray()).isTrue();
        assertThat(items).isEmpty();
    }

    @Test
    void theOwnerIsShownAsTheOwner() {
        var items = get("/projects", ADA).body().path("items");
        assertThat(items).hasSize(1);
        assertThat(items.path(0).path("name").asString()).isEqualTo("Website");
        assertThat(items.path(0).path("ownerId").asLong()).isEqualTo(ADA);
        assertThat(items.path(0).path("role").asString()).isEqualTo("owner");
    }
}
