package dev.practice.tracker.web;

import dev.practice.tracker.model.Comment;
import dev.practice.tracker.model.Issue;
import dev.practice.tracker.model.User;
import dev.practice.tracker.service.CommentService;
import dev.practice.tracker.service.Ids;
import dev.practice.tracker.service.IssueService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/issues/{id}")
class IssueController {
    private final IssueService issues;
    private final CommentService comments;

    IssueController(IssueService issues, CommentService comments) {
        this.issues = issues;
        this.comments = comments;
    }

    @GetMapping
    Issue get(@RequestAttribute User user, @PathVariable String id) {
        return issues.requireIssueForMember(user, Ids.parse(id, "id"));
    }

    @PatchMapping("/status")
    Issue changeStatus(@RequestAttribute User user, @PathVariable String id, @RequestBody JsonNode body) {
        return issues.changeStatus(user, Ids.parse(id, "id"), body.path("status").asString(""));
    }

    @PatchMapping("/assignee")
    Issue assign(@RequestAttribute User user, @PathVariable String id, @RequestBody JsonNode body) {
        return issues.assign(user, Ids.parse(id, "id"), body.path("assigneeId"));
    }

    @GetMapping("/comments")
    Items<Comment> listComments(@RequestAttribute User user, @PathVariable String id) {
        return new Items<>(comments.listComments(user, Ids.parse(id, "id")));
    }

    @PostMapping("/comments")
    @ResponseStatus(HttpStatus.CREATED)
    Comment addComment(@RequestAttribute User user, @PathVariable String id, @RequestBody JsonNode body) {
        return comments.addComment(user, Ids.parse(id, "id"), body.path("body"));
    }
}
