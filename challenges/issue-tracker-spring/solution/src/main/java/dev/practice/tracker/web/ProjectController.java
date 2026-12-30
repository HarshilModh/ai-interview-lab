package dev.practice.tracker.web;

import dev.practice.tracker.model.Issue;
import dev.practice.tracker.model.ProjectOfUser;
import dev.practice.tracker.model.User;
import dev.practice.tracker.service.Ids;
import dev.practice.tracker.service.IssuePage;
import dev.practice.tracker.service.IssueService;
import dev.practice.tracker.service.PageRequest;
import dev.practice.tracker.service.ProjectService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/projects")
class ProjectController {
    private final ProjectService projects;
    private final IssueService issues;

    ProjectController(ProjectService projects, IssueService issues) {
        this.projects = projects;
        this.issues = issues;
    }

    @GetMapping
    Items<ProjectOfUser> list(@RequestAttribute User user) {
        return new Items<>(projects.listForUser(user.getId()));
    }

    @GetMapping("/{id}/issues")
    IssuePage listIssues(
        @RequestAttribute User user,
        @PathVariable String id,
        @RequestParam(required = false) String status,
        @RequestParam(required = false) String assignee,
        @RequestParam(required = false) String page,
        @RequestParam(required = false) String pageSize) {
        return issues.listIssues(user, Ids.parse(id, "id"), status, assignee, PageRequest.parse(page, pageSize));
    }

    @PostMapping("/{id}/issues")
    @ResponseStatus(HttpStatus.CREATED)
    Issue createIssue(@RequestAttribute User user, @PathVariable String id, @RequestBody JsonNode body) {
        return issues.createIssue(user, Ids.parse(id, "id"), body);
    }
}
